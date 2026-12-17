import csv

import pytest
from conftest import PLAYERS

from arena_data.ingest.auction_list import bowling_kind, convert, read_auction_list, to_player

# Every bowling style written in the 16 December 2026 auction list.
STYLES = {
    "RIGHT ARM Fast": "PACE",
    "RIGHT ARM Fast Medium": "PACE",
    "RIGHT ARM Medium Fast": "PACE",
    "LEFT ARM Fast": "PACE",
    "LEFT ARM Fast Medium": "PACE",
    "LEFT ARM Medium Fast": "PACE",
    "RIGHT ARM Off Spin": "SPIN",
    "RIGHT ARM Leg Spin": "SPIN",
    "LEFT ARM Slow Orthodox": "SPIN",
    "LEFT ARM Unorthodox": "SPIN",
    "": "",
}


@pytest.mark.parametrize(("style", "kind"), STYLES.items())
def test_bowling_kind(style: str, kind: str) -> None:
    assert bowling_kind(style) == kind


def test_unknown_bowling_style_is_refused() -> None:
    with pytest.raises(ValueError):
        bowling_kind("RIGHT ARM Something")


def test_reads_every_player_row(auction_list) -> None:
    rows = read_auction_list(auction_list)
    assert len(rows) == 295
    assert len({r.list_sr for r in rows}) == 295
    assert {r.set_no for r in rows} == set(range(1, 41))
    assert {r.bowling for r in rows} <= set(STYLES)


def by_sr(auction_list, sr: int) -> dict[str, str]:
    return to_player(next(r for r in read_auction_list(auction_list) if r.list_sr == sr))


def test_indian_batter_with_part_time_spin(auction_list) -> None:
    # Mayank Agarwal: list number in the first column, state association present.
    p = by_sr(auction_list, 283)
    assert (p["player_name"], p["role"], p["bowling_style"], p["batting_hand"]) == ("Mayank Agarwal", "BAT", "SPIN", "R")
    assert (p["auction_set"], p["set_code"], p["base_price_lakh"], p["is_capped"], p["is_overseas"]) == ("1", "BA1", "75", "Y", "N")


def test_list_number_in_second_column(auction_list) -> None:
    assert by_sr(auction_list, 4)["player_name"] == "Karun Nair"


def test_associate_player_counts_as_capped_overseas(auction_list) -> None:
    p = by_sr(auction_list, 104)  # Andries Gous, USA
    assert (p["player_name"], p["role"], p["is_capped"], p["is_overseas"], p["base_price_lakh"]) == ("Andries Gous", "WK", "Y", "Y", "50")


def test_row_without_trailing_cell(auction_list) -> None:
    p = by_sr(auction_list, 24)  # Jaydev Unadkat
    assert (p["player_name"], p["role"], p["bowling_style"]) == ("Jaydev Unadkat", "PACE", "PACE")


def test_page_with_fewer_cap_columns(auction_list) -> None:
    p = by_sr(auction_list, 216)  # Blair Tickner, page 5
    assert (p["player_name"], p["role"], p["auction_set"], p["base_price_lakh"], p["is_overseas"]) == ("Blair Tickner", "PACE", "30", "100", "Y")


def test_uncapped_overseas_player(auction_list) -> None:
    p = by_sr(auction_list, 148)  # Paul Walter, England
    assert (p["is_capped"], p["is_overseas"]) == ("N", "Y")


def test_committed_players_csv_matches_a_fresh_conversion(auction_list) -> None:
    players, errors = convert(auction_list)
    assert errors == []
    with PLAYERS.open(newline="", encoding="utf-8") as f:
        assert list(csv.DictReader(f)) == players
