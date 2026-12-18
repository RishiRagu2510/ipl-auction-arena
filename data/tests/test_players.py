import csv

import pytest
from conftest import PLAYERS

from arena_data.ingest.players import COLUMNS, load_players, validate_rows


def real_rows() -> list[dict[str, str]]:
    with PLAYERS.open(newline="", encoding="utf-8") as f:
        return [dict(r) for r in csv.DictReader(f)]


def test_committed_players_csv_is_valid() -> None:
    rows, errors = load_players(PLAYERS)
    assert errors == []
    assert len(rows) == 463  # the updated list (18 Dec 2026): 515 entries, 38 repeats, 14 incomplete


def test_committed_players_csv_totals() -> None:
    rows = real_rows()
    count = lambda col, val: sum(r[col] == val for r in rows)  # noqa: E731
    assert count("is_overseas", "Y") == 132  # Sunil Narine included (owner-approved correction)
    assert count("is_capped", "Y") == 188  # 186 Capped plus 2 Associate
    assert {r["auction_set"] for r in rows} == {str(n) for n in range(1, 41)}
    assert all(r["in_2027_pool"] == "Y" and r["current_ipl_team"] == "" for r in rows)


def test_season_one_squads_are_possible() -> None:
    # 10 franchises need at least 18 players each, at most 8 of them overseas.
    rows = real_rows()
    assert len(rows) >= 10 * 18
    assert sum(r["is_overseas"] == "N" for r in rows) >= 10 * (18 - 8)


# Each case changes one field of a real row and expects that field to be rejected.
@pytest.mark.parametrize(
    ("column", "value"),
    [
        ("player_id", "0"),
        ("is_overseas", "Y"),  # the first row is an Indian player
        ("is_capped", "yes"),
        ("role", "BOWLER"),
        ("bowling_style", "MEDIUM"),
        ("batting_hand", "RHB"),
        ("current_ipl_team", "XYZ"),
        ("auction_set", ""),
        ("set_code", ""),
        ("base_price_lakh", "25"),
        ("base_price_lakh", "7.5"),
    ],
)
def test_a_bad_field_is_reported_with_its_line(column: str, value: str) -> None:
    rows = real_rows()
    first = next(r for r in rows if r["country"] == "India")
    index = rows.index(first)
    rows[index] = {**first, column: value}
    errors = validate_rows(COLUMNS, rows)
    assert [(e.line, e.column) for e in errors] == [(index + 2, column)]


def test_duplicate_player_is_reported() -> None:
    rows = real_rows()
    rows.append(dict(rows[0]))
    columns = {e.column for e in validate_rows(COLUMNS, rows)}
    assert columns == {"player_id", "player_name"}


def test_specialist_bowler_needs_matching_style() -> None:
    rows = real_rows()
    index = next(i for i, r in enumerate(rows) if r["role"] == "SPIN")
    rows[index] = {**rows[index], "bowling_style": "PACE"}
    assert [e.column for e in validate_rows(COLUMNS, rows)] == ["bowling_style"]


def test_wrong_header_is_reported() -> None:
    errors = validate_rows(COLUMNS[:-1], real_rows())
    assert [(e.line, e.column) for e in errors] == [(1, "header")]
