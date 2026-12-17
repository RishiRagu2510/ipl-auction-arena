import csv
from pathlib import Path

import pytest
from conftest import DATA

from arena_data.ingest.teams import COLUMNS, build_teams, load_teams, read_colours, read_team_list, validate_teams

TEAMS = DATA / "input" / "teams.csv"
COLOURS = DATA / "input" / "team_colours.csv"
RAW_TEAMS = DATA / "raw" / "ipl_2027_teams.csv"


def real_rows() -> list[dict[str, str]]:
    with TEAMS.open(newline="", encoding="utf-8") as f:
        return [dict(r) for r in csv.DictReader(f)]


def test_committed_teams_csv_is_valid() -> None:
    rows, errors = load_teams(TEAMS)
    assert errors == []
    assert [(r["franchise_id"], r["short_code"]) for r in rows] == [
        ("1", "CSK"), ("2", "DC"), ("3", "GT"), ("4", "KKR"), ("5", "LSG"),
        ("6", "MI"), ("7", "PBKS"), ("8", "RR"), ("9", "RCB"), ("10", "SRH"),
    ]


def test_every_team_has_approved_colours_with_a_source() -> None:
    colours = read_colours(COLOURS)
    assert set(colours) == {r["short_code"] for r in real_rows()}
    with COLOURS.open(newline="", encoding="utf-8") as f:
        assert all(r["source_url"].startswith("https://teamcolorcodes.com/") for r in csv.DictReader(f))


@pytest.mark.parametrize(
    ("column", "value"),
    [("franchise_id", "11"), ("short_code", "KXIP"), ("team_name", " "), ("primary_colour", "orange")],
)
def test_a_bad_field_is_reported(column: str, value: str) -> None:
    rows = real_rows()
    rows[3] = {**rows[3], column: value}
    assert [(e.line, e.column) for e in validate_teams(COLUMNS, rows)] == [(5, column)]


def test_duplicates_and_missing_teams_are_reported() -> None:
    rows = real_rows()
    rows[9] = {**rows[0], "franchise_id": "10"}
    assert {e.column for e in validate_teams(COLUMNS, rows)} == {"short_code", "team_name"}
    assert [e.column for e in validate_teams(COLUMNS, real_rows()[:9])] == ["rows"]


def test_a_team_without_colours_gets_blanks_not_a_guess() -> None:
    rows = build_teams([("CSK", "Chennai Super Kings")], {})
    assert rows == [{"franchise_id": "1", "team_name": "Chennai Super Kings", "short_code": "CSK", "primary_colour": "", "secondary_colour": ""}]


def test_committed_teams_csv_matches_a_fresh_build() -> None:
    if not RAW_TEAMS.exists():
        pytest.skip("owner's team list not in data/raw (kept out of git)")
    assert build_teams(read_team_list(RAW_TEAMS), read_colours(COLOURS)) == real_rows()


def test_team_list_header_is_required(tmp_path: Path) -> None:
    if not RAW_TEAMS.exists():
        pytest.skip("owner's team list not in data/raw (kept out of git)")
    broken = tmp_path / "teams.csv"
    broken.write_text(RAW_TEAMS.read_text(encoding="utf-8-sig").replace("Team Code,Team Name", "Code,Name"))
    with pytest.raises(ValueError):
        read_team_list(broken)
