"""The players.csv format (README section 10) and its validator.

Run: uv run python -m arena_data.ingest.players input/players.csv
"""

import csv
import sys
from dataclasses import dataclass
from pathlib import Path

COLUMNS = [
    "player_id",
    "player_name",
    "country",
    "is_overseas",
    "is_capped",
    "role",
    "bowling_style",
    "batting_hand",
    "current_ipl_team",
    "in_2027_pool",
    "auction_set",
    "set_code",
    "base_price_lakh",
]
ROLES = {"BAT", "WK", "AR", "PACE", "SPIN"}
BOWLING_STYLES = {"PACE", "SPIN", ""}
IPL_TEAMS = {"CSK", "MI", "RCB", "KKR", "DC", "PBKS", "RR", "SRH", "GT", "LSG"}
MIN_BASE_PRICE_LAKH = 30


@dataclass(frozen=True)
class RowError:
    line: int
    column: str
    message: str

    def __str__(self) -> str:
        return f"line {self.line}, {self.column}: {self.message}"


def _positive_int(value: str) -> int | None:
    return int(value) if value.isdigit() and int(value) > 0 else None


def validate_rows(header: list[str], rows: list[dict[str, str]]) -> list[RowError]:
    """Checks every row and returns every problem found. Line 1 is the header."""
    if header != COLUMNS:
        return [RowError(1, "header", f"expected {COLUMNS}, got {header}")]
    errors: list[RowError] = []
    seen_ids: dict[str, int] = {}
    seen_names: dict[str, int] = {}

    for line, row in enumerate(rows, start=2):
        def bad(column: str, message: str) -> None:
            errors.append(RowError(line, column, message))

        pid = row["player_id"]
        if _positive_int(pid) is None:
            bad("player_id", f"must be a positive whole number, got {pid!r}")
        elif pid in seen_ids:
            bad("player_id", f"duplicate of line {seen_ids[pid]}")
        else:
            seen_ids[pid] = line

        name = row["player_name"].strip()
        if not name or name != row["player_name"]:
            bad("player_name", "must be filled, with no leading or trailing spaces")
        elif name.casefold() in seen_names:
            bad("player_name", f"duplicate of line {seen_names[name.casefold()]}")
        else:
            seen_names[name.casefold()] = line

        country = row["country"]
        if not country.strip():
            bad("country", "must be filled")
        for column in ("is_overseas", "is_capped", "in_2027_pool"):
            if row[column] not in {"Y", "N"}:
                bad(column, f"must be Y or N, got {row[column]!r}")
        if row["is_overseas"] in {"Y", "N"} and (row["is_overseas"] == "Y") != (country != "India"):
            bad("is_overseas", f"does not match country {country!r}")

        role, style = row["role"], row["bowling_style"]
        if role not in ROLES:
            bad("role", f"must be one of {sorted(ROLES)}, got {role!r}")
        if style not in BOWLING_STYLES:
            bad("bowling_style", f"must be PACE, SPIN or blank, got {style!r}")
        if role in {"PACE", "SPIN"} and style != role:
            bad("bowling_style", f"a {role} bowler must have bowling_style {role}")
        if role == "AR" and not style:
            bad("bowling_style", "an all-rounder must have a bowling style")

        if row["batting_hand"] not in {"L", "R"}:
            bad("batting_hand", f"must be L or R, got {row['batting_hand']!r}")
        team = row["current_ipl_team"]
        if team and team not in IPL_TEAMS:
            bad("current_ipl_team", f"unknown team {team!r}")
        if _positive_int(row["auction_set"]) is None:
            bad("auction_set", f"must be a positive whole number, got {row['auction_set']!r}")
        if not row["set_code"].strip():
            bad("set_code", "must be filled")
        price = row["base_price_lakh"]
        if not price.isdigit() or int(price) < MIN_BASE_PRICE_LAKH:
            bad("base_price_lakh", f"must be a whole number of at least {MIN_BASE_PRICE_LAKH}, got {price!r}")
    return errors


def load_players(path: Path) -> tuple[list[dict[str, str]], list[RowError]]:
    """Reads players.csv and validates it. Nothing is filled in or corrected."""
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        header = list(reader.fieldnames or [])
        rows = [dict(r) for r in reader]
    return rows, validate_rows(header, rows)


def main(argv: list[str]) -> int:
    path = Path(argv[1]) if len(argv) > 1 else Path("input/players.csv")
    rows, errors = load_players(path)
    print(f"{path}: {len(rows)} rows, {len(errors)} problem(s)")
    for error in errors:
        print(f"  {error}")
    if not errors:
        count = lambda col, val: sum(r[col] == val for r in rows)  # noqa: E731
        print(f"  overseas {count('is_overseas', 'Y')}, capped {count('is_capped', 'Y')}")
        for role in sorted(ROLES):
            print(f"  {role}: {count('role', role)}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
