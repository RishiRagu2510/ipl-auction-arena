"""Converts the updated auction list (18 December 2026; a plain export of selected fields, one
header row) into players.csv, with the owner's decisions of that day (docs/adr/0030-updated-auction-list.md):

- A player listed twice keeps his first listing (the later copy is dropped and reported).
- Player IDs are this list's serial numbers (List Sr. No.).
- A player missing a batting hand, or a bowler or all-rounder missing pace/spin, is left out until
  the details are known (reported; the admin Import can add him later). Nothing is guessed.
- Owner-approved corrections come from input/list_corrections.csv. Each names the value it
  replaces; if the list no longer has that value, the conversion stops (no silent change).

Run: uv run python -m arena_data.ingest.selected_list raw/<list>.csv input/list_corrections.csv \
       input/players.csv ../docs/data/players-2027-report.md
"""

import csv
import sys
from dataclasses import dataclass, field
from pathlib import Path

from arena_data.ingest.auction_list import HANDS, SPECIALISMS, STATUSES, bowling_kind, write_players
from arena_data.ingest.players import COLUMNS, RowError, validate_rows

HEADER = [
    "List Sr. No.",
    "Set No.",
    "2027 Set",
    "First Name",
    "Surname",
    "Country",
    "Specialism",
    "Batting Style",
    "Bowling Style",
    "C/U/A",
    "Reserve Price (Rs Lakh)",
]


class ListError(ValueError):
    """The list or a correction cannot be used as it is."""


@dataclass(frozen=True)
class Entry:
    line: int
    list_sr: int
    cells: dict[str, str]

    @property
    def name(self) -> str:
        return f"{self.cells['First Name']} {self.cells['Surname']}"


@dataclass(frozen=True)
class Duplicate:
    name: str
    kept_sr: int
    kept_set: str
    dropped_sr: int
    dropped_set: str


@dataclass(frozen=True)
class LeftOut:
    list_sr: int
    name: str
    reason: str


@dataclass(frozen=True)
class Correction:
    list_sr: int
    name: str
    field: str
    before: str
    after: str
    reason: str


@dataclass
class Result:
    players: list[dict[str, str]]
    duplicates: list[Duplicate] = field(default_factory=list)
    left_out: list[LeftOut] = field(default_factory=list)
    corrections: list[Correction] = field(default_factory=list)
    errors: list[RowError] = field(default_factory=list)


def _key(name: str) -> str:
    return " ".join(name.lower().replace("-", " ").split())


def read_selected(path: Path) -> list[Entry]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        rows = list(csv.reader(f))
    if not rows or [c.strip() for c in rows[0]] != HEADER:
        raise ListError(f"{path.name}: the header must be {','.join(HEADER)}")
    entries: list[Entry] = []
    for line, raw in enumerate(rows[1:], start=2):
        if not any(c.strip() for c in raw):
            continue
        if len(raw) != len(HEADER):
            raise ListError(f"line {line}: expected {len(HEADER)} columns, found {len(raw)}")
        cells = {h: c.strip() for h, c in zip(HEADER, raw, strict=True)}
        entries.append(Entry(line, int(cells["List Sr. No."]), cells))
    return entries


def read_corrections(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as f:
        return [dict(r) for r in csv.DictReader(f)]


def _apply_corrections(entries: list[Entry], wanted: list[dict[str, str]]) -> tuple[list[Entry], list[Correction]]:
    done: list[Correction] = []
    out = list(entries)
    for c in wanted:
        if c["field"] not in HEADER:
            raise ListError(f"correction for {c['first_name']} {c['surname']}: unknown field {c['field']}")
        hits = [
            i
            for i, e in enumerate(out)
            if e.cells["First Name"] == c["first_name"] and e.cells["Surname"] == c["surname"]
        ]
        matching = [i for i in hits if out[i].cells[c["field"]] == c["from"]]
        if not matching:
            raise ListError(
                f"correction for {c['first_name']} {c['surname']}: the list no longer says "
                f"{c['field']} = {c['from']!r}; check the correction before converting"
            )
        for i in matching:
            e = out[i]
            out[i] = Entry(e.line, e.list_sr, {**e.cells, c["field"]: c["to"]})
            done.append(Correction(e.list_sr, e.name, c["field"], c["from"], c["to"], c["reason"]))
    return out, done


def _missing(e: Entry) -> str | None:
    spec = e.cells["Specialism"]
    if spec == "BOWLER" and not e.cells["Bowling Style"]:
        return "bowler with no bowling style"
    if spec == "ALL-ROUNDER" and not e.cells["Bowling Style"]:
        return "all-rounder with no bowling style"
    if e.cells["Batting Style"] not in HANDS:
        return "no batting hand"
    return None


def _to_player(e: Entry) -> dict[str, str]:
    c = e.cells
    kind = bowling_kind(c["Bowling Style"])
    if c["Specialism"] not in SPECIALISMS:
        raise ListError(f"line {e.line}: unknown specialism {c['Specialism']!r}")
    if c["C/U/A"] not in STATUSES:
        raise ListError(f"line {e.line}: unknown C/U/A {c['C/U/A']!r}")
    return {
        "player_id": str(e.list_sr),
        "player_name": e.name,
        "country": c["Country"],
        "is_overseas": "N" if c["Country"] == "India" else "Y",
        "is_capped": STATUSES[c["C/U/A"]],
        "role": SPECIALISMS[c["Specialism"]] or kind,
        "bowling_style": kind,
        "batting_hand": HANDS[c["Batting Style"]],
        "current_ipl_team": "",
        "in_2027_pool": "Y",
        "auction_set": c["Set No."],
        "set_code": c["2027 Set"],
        "base_price_lakh": c["Reserve Price (Rs Lakh)"],
    }


def convert_selected(source: Path, corrections: Path) -> Result:
    entries, done = _apply_corrections(read_selected(source), read_corrections(corrections))
    result = Result(players=[], corrections=done)
    first: dict[str, Entry] = {}
    for e in sorted(entries, key=lambda x: x.list_sr):
        k = _key(e.name)
        if k in first:
            kept = first[k]
            result.duplicates.append(
                Duplicate(e.name, kept.list_sr, kept.cells["2027 Set"], e.list_sr, e.cells["2027 Set"])
            )
            continue
        first[k] = e
        reason = _missing(e)
        if reason:
            result.left_out.append(LeftOut(e.list_sr, e.name, reason))
            continue
        result.players.append(_to_player(e))
    result.players.sort(key=lambda p: (int(p["auction_set"]), int(p["player_id"])))
    result.errors = validate_rows(COLUMNS, result.players)
    return result


def write_report(result: Result, source: Path, target: Path) -> None:
    lines = [
        "# Players for 2027: what the converter did with the updated auction list",
        "",
        f"Generated by `arena_data.ingest.selected_list` from `data/raw/{source.name}` (kept out of git).",
        "Owner decisions of 18 December 2026 are in docs/adr/0030-updated-auction-list.md.",
        "",
        f"- Entries in the list: {len(result.players) + len(result.duplicates) + len(result.left_out)}",
        f"- Players loaded into `data/input/players.csv`: **{len(result.players)}**",
        f"- Second listings dropped (the player keeps his first listing): {len(result.duplicates)}",
        f"- Players left out until a missing detail is known: {len(result.left_out)}",
        f"- Owner-approved corrections: {len(result.corrections)}",
        "",
        "## Corrections",
        "",
        "| # | Player | Field | List says | Used | Why |",
        "|---|---|---|---|---|---|",
        *[f"| {c.list_sr} | {c.name} | {c.field} | {c.before} | {c.after} | {c.reason} |" for c in result.corrections],
        "",
        "## Left out (add them with the admin Import once the detail is known)",
        "",
        "| # | Player | Missing |",
        "|---|---|---|",
        *[f"| {m.list_sr} | {m.name} | {m.reason} |" for m in result.left_out],
        "",
        "## Listed twice: the first listing is kept",
        "",
        "| Player | Kept | Dropped |",
        "|---|---|---|",
        *[f"| {d.name} | #{d.kept_sr} ({d.kept_set}) | #{d.dropped_sr} ({d.dropped_set}) |" for d in result.duplicates],
        "",
    ]
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str]) -> int:
    if len(argv) != 5:
        print("usage: python -m arena_data.ingest.selected_list <list.csv> <corrections.csv> <players.csv> <report.md>")
        return 2
    source = Path(argv[1])
    result = convert_selected(source, Path(argv[2]))
    if result.errors:
        print(f"{len(result.errors)} problem(s); players.csv not written:")
        for error in result.errors:
            print(f"  {error}")
        return 1
    write_players(result.players, Path(argv[3]))
    write_report(result, source, Path(argv[4]))
    print(
        f"wrote {len(result.players)} players to {argv[3]} "
        f"({len(result.duplicates)} second listings dropped, {len(result.left_out)} left out, "
        f"{len(result.corrections)} corrected); report: {argv[4]}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
