"""Converts the official IPL auction list (CSV export of the BCCI's PDF) into players.csv.

The export repeats its header on every page and shifts columns between pages and between
Indian rows (which have a state association) and overseas rows (which do not). Each player row
is therefore read by anchoring on values whose shape is fixed: the set code (BA1, UFA2...),
the date of birth, the specialism and the Capped / Uncapped / Associate status.

Only the columns the game needs are kept (docs/adr/0003). Date of birth, age, state
association, international caps and IPL match counts are read only to find the columns and
are never written out.

Run: uv run python -m arena_data.ingest.auction_list raw/<auction list>.csv input/players.csv
"""

import csv
import re
import sys
from dataclasses import dataclass
from pathlib import Path

from arena_data.ingest.players import COLUMNS, RowError, validate_rows

SET_CODE = re.compile(r"^U?(BA|AL|WK|FA|SP)\d+$")
DATE = re.compile(r"^\d{2}/\d{2}/\d{4}$")
SPECIALISMS = {"BATTER": "BAT", "WICKETKEEPER": "WK", "ALL-ROUNDER": "AR", "BOWLER": None}
STATUSES = {"Capped": "Y", "Associate": "Y", "Uncapped": "N"}  # Associate counts as capped (owner, 17 Dec 2026)
HANDS = {"RHB": "R", "LHB": "L"}


class AuctionListError(ValueError):
    """Raised when a player row cannot be read; lists every bad row."""


@dataclass(frozen=True)
class AuctionRow:
    line: int
    list_sr: int
    set_no: int
    set_code: str
    first_name: str
    surname: str
    country: str
    specialism: str
    batting: str
    bowling: str
    status: str
    base_price_lakh: int


def bowling_kind(style: str) -> str:
    """PACE or SPIN for a bowling style as written in the auction list; blank if none."""
    if not style:
        return ""
    if "Fast" in style or "Medium" in style:
        return "PACE"
    if any(word in style for word in ("Spin", "Orthodox", "Unorthodox")):
        return "SPIN"
    raise ValueError(f"unknown bowling style {style!r}")


def _read_row(line: int, cells: list[str]) -> AuctionRow | None:
    code_at = next((i for i, c in enumerate(cells) if SET_CODE.match(c)), None)
    if code_at is None:
        return None  # a page header, a blank line or a page number
    numbers = [c for c in cells[:code_at] if c]
    date_at = next(i for i, c in enumerate(cells) if DATE.match(c))
    spec_at = date_at + 2
    if cells[spec_at] not in SPECIALISMS:
        raise ValueError(f"expected a specialism two cells after the date, got {cells[spec_at]!r}")
    status_at = max(i for i, c in enumerate(cells) if c in STATUSES)
    bowling = cells[spec_at + 2]
    return AuctionRow(
        line=line,
        list_sr=int(numbers[0]),
        set_no=int(numbers[1]),
        set_code=cells[code_at],
        first_name=cells[code_at + 1],
        surname=cells[code_at + 2],
        country=cells[code_at + 3],
        specialism=cells[spec_at],
        batting=cells[spec_at + 1],
        bowling="" if bowling.isdigit() else bowling,
        status=cells[status_at],
        base_price_lakh=int(cells[status_at + 1]),
    )


def read_auction_list(path: Path) -> list[AuctionRow]:
    """Reads every player row, or raises AuctionListError naming every row it could not read."""
    rows: list[AuctionRow] = []
    problems: list[str] = []
    with path.open(newline="", encoding="utf-8-sig") as f:
        for line, raw in enumerate(csv.reader(f), start=1):
            cells = [c.strip() for c in raw]
            try:
                row = _read_row(line, cells)
            except (ValueError, IndexError, StopIteration) as e:
                problems.append(f"line {line}: {e!r}")
                continue
            if row is not None:
                rows.append(row)
    if problems:
        raise AuctionListError("could not read:\n" + "\n".join(problems))
    return rows


def to_player(row: AuctionRow) -> dict[str, str]:
    """Maps one auction-list row to a players.csv row (docs/adr/0003)."""
    kind = bowling_kind(row.bowling)
    role = SPECIALISMS[row.specialism] or kind
    if not role:
        raise ValueError(f"line {row.line}: bowler with no bowling style")
    return {
        "player_id": str(row.list_sr),
        "player_name": f"{row.first_name} {row.surname}",
        "country": row.country,
        "is_overseas": "N" if row.country == "India" else "Y",
        "is_capped": STATUSES[row.status],
        "role": role,
        "bowling_style": kind,
        "batting_hand": HANDS[row.batting],
        "current_ipl_team": "",  # players in the auction list are not in a current squad
        "in_2027_pool": "Y",
        "auction_set": str(row.set_no),
        "set_code": row.set_code,
        "base_price_lakh": str(row.base_price_lakh),
    }


def convert(source: Path) -> tuple[list[dict[str, str]], list[RowError]]:
    """Converts the auction list and validates the result. Sorted by set, then list number."""
    players = [to_player(r) for r in read_auction_list(source)]
    players.sort(key=lambda p: (int(p["auction_set"]), int(p["player_id"])))
    return players, validate_rows(COLUMNS, players)


def write_players(players: list[dict[str, str]], target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(players)


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print("usage: python -m arena_data.ingest.auction_list <auction list.csv> <players.csv>")
        return 2
    players, errors = convert(Path(argv[1]))
    if errors:
        print(f"{len(errors)} problem(s); players.csv not written:")
        for error in errors:
            print(f"  {error}")
        return 1
    write_players(players, Path(argv[2]))
    print(f"wrote {len(players)} players to {argv[2]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
