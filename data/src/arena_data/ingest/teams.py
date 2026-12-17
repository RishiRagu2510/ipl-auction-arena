"""teams.csv: the 10 franchises (README section 10, docs/adr/0005).

Built from the owner's official team list (data/raw, kept out of git) and
input/team_colours.csv (colours from teamcolorcodes.com, approved by the owner on 17 Dec 2026).
Franchise ids follow the order of the owner's list.

Run: uv run python -m arena_data.ingest.teams raw/ipl_2027_teams.csv input/team_colours.csv input/teams.csv
"""

import csv
import re
import sys
from pathlib import Path

from arena_data.ingest.players import IPL_TEAMS, RowError

COLUMNS = ["franchise_id", "team_name", "short_code", "primary_colour", "secondary_colour"]
HEX = re.compile(r"^#[0-9A-F]{6}$")
TEAM_COUNT = 10


class TeamListError(ValueError):
    """Raised when the owner's team list cannot be read."""


def read_team_list(path: Path) -> list[tuple[str, str]]:
    """(code, name) pairs below the 'Team Code,Team Name' header, in file order."""
    with path.open(newline="", encoding="utf-8-sig") as f:
        rows = [[c.strip() for c in r] for r in csv.reader(f)]
    try:
        start = next(i for i, r in enumerate(rows) if r[:2] == ["Team Code", "Team Name"]) + 1
    except StopIteration:
        raise TeamListError("no 'Team Code,Team Name' header") from None
    teams = [(r[0], r[1]) for r in rows[start:] if any(r)]
    bad = [r for r in teams if not r[0] or not r[1]]
    if bad:
        raise TeamListError(f"rows without a code or a name: {bad}")
    return teams


def read_colours(path: Path) -> dict[str, tuple[str, str]]:
    with path.open(newline="", encoding="utf-8") as f:
        return {r["short_code"]: (r["primary_colour"], r["secondary_colour"]) for r in csv.DictReader(f)}


def build_teams(teams: list[tuple[str, str]], colours: dict[str, tuple[str, str]]) -> list[dict[str, str]]:
    """One row per team; a team with no approved colours gets blank colours, never a guess."""
    return [
        {
            "franchise_id": str(i),
            "team_name": name,
            "short_code": code,
            "primary_colour": colours.get(code, ("", ""))[0],
            "secondary_colour": colours.get(code, ("", ""))[1],
        }
        for i, (code, name) in enumerate(teams, start=1)
    ]


def validate_teams(header: list[str], rows: list[dict[str, str]]) -> list[RowError]:
    if header != COLUMNS:
        return [RowError(1, "header", f"expected {COLUMNS}, got {header}")]
    errors: list[RowError] = []
    if len(rows) != TEAM_COUNT:
        errors.append(RowError(1, "rows", f"expected {TEAM_COUNT} teams, got {len(rows)}"))
    seen: dict[tuple[str, str], int] = {}
    for line, row in enumerate(rows, start=2):
        def bad(column: str, message: str) -> None:
            errors.append(RowError(line, column, message))

        if row["franchise_id"] != str(line - 1):
            bad("franchise_id", f"must be {line - 1} (ids run 1 to {TEAM_COUNT} in order), got {row['franchise_id']!r}")
        if row["short_code"] not in IPL_TEAMS:
            bad("short_code", f"unknown team code {row['short_code']!r}")
        if not row["team_name"].strip():
            bad("team_name", "must be filled")
        for column in ("short_code", "team_name"):
            key = (column, row[column].casefold())
            if key in seen:
                bad(column, f"duplicate of line {seen[key]}")
            seen[key] = line
        for column in ("primary_colour", "secondary_colour"):
            if row[column] and not HEX.match(row[column]):
                bad(column, f"must be a hex colour such as #1A2B3C, got {row[column]!r}")
        if bool(row["primary_colour"]) != bool(row["secondary_colour"]):
            bad("secondary_colour", "give both colours or neither")
    return errors


def load_teams(path: Path) -> tuple[list[dict[str, str]], list[RowError]]:
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        header = list(reader.fieldnames or [])
        rows = [dict(r) for r in reader]
    return rows, validate_teams(header, rows)


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        print("usage: python -m arena_data.ingest.teams <team list.csv> <team_colours.csv> <teams.csv>")
        return 2
    rows = build_teams(read_team_list(Path(argv[1])), read_colours(Path(argv[2])))
    errors = validate_teams(COLUMNS, rows)
    if errors:
        print(f"{len(errors)} problem(s); teams.csv not written:")
        for error in errors:
            print(f"  {error}")
        return 1
    target = Path(argv[3])
    with target.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    print(f"wrote {len(rows)} teams to {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
