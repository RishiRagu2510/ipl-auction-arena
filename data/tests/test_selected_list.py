"""The updated auction list (18 December 2026, selected fields) into players.csv, with the owner's
decisions of that day: a player listed twice keeps his first listing; player IDs are the new
list's serial numbers; players missing a batting hand or pace/spin are left out until known;
owner-approved corrections (Sunil Narine's country) come from input/list_corrections.csv."""

import csv
from pathlib import Path

import pytest
from conftest import CORRECTIONS, PLAYERS

from arena_data.ingest.selected_list import ListError, convert_selected, read_selected


def by_name(players: list[dict[str, str]], name: str) -> dict[str, str]:
    return next(p for p in players if p["player_name"] == name)


def test_reads_all_515_entries(selected_list) -> None:
    rows = read_selected(selected_list)
    assert len(rows) == 515
    assert [r.list_sr for r in rows] == list(range(1, 516))


def test_a_player_listed_twice_keeps_his_first_listing(selected_list) -> None:
    result = convert_selected(selected_list, CORRECTIONS)
    assert len(result.duplicates) == 38
    rahul = by_name(result.players, "Rahul Kumar")
    assert (rahul["player_id"], rahul["set_code"]) == ("28", "BA1")  # not #363 in UBA3
    assert by_name(result.players, "Ashwin Hebbar")["player_id"] == "297"  # #303 dropped
    assert sum(p["player_name"] == "Dan Lawrence" for p in result.players) == 1
    assert ("Dan Lawrence", 282, 74) in [(d.name, d.dropped_sr, d.kept_sr) for d in result.duplicates]


def test_ids_are_the_new_serial_numbers(selected_list) -> None:
    players = convert_selected(selected_list, CORRECTIONS).players
    assert by_name(players, "Mayank Agarwal")["player_id"] == "1"
    assert by_name(players, "Karun Nair")["player_id"] == "3"
    assert by_name(players, "Tawhid Hridoy")["player_id"] == "515"


def test_players_missing_a_batting_hand_or_pace_spin_are_left_out(selected_list) -> None:
    result = convert_selected(selected_list, CORRECTIONS)
    left = {(m.name, m.reason) for m in result.left_out}
    assert len(left) == 14
    assert ("T Natarajan", "no batting hand") in left
    assert ("Sushant Mishra", "bowler with no bowling style") in left
    assert ("Sarthak Ranjan", "all-rounder with no bowling style") in left
    names = {p["player_name"] for p in result.players}
    assert not names & {m.name for m in result.left_out}


def test_owner_approved_correction_sunil_narine(selected_list) -> None:
    result = convert_selected(selected_list, CORRECTIONS)
    narine = by_name(result.players, "Sunil Narine")
    assert (narine["country"], narine["is_overseas"]) == ("West Indies", "Y")
    assert [(c.name, c.field, c.before, c.after) for c in result.corrections] == [
        ("Sunil Narine", "Country", "India", "West Indies")
    ]


def test_a_correction_that_no_longer_matches_is_refused(selected_list, tmp_path: Path) -> None:
    stale = tmp_path / "corrections.csv"
    stale.write_text(
        "first_name,surname,field,from,to,reason,approved\n"
        "Sunil,Narine,Country,Pakistan,West Indies,test,owner\n",
        encoding="utf-8",
    )
    with pytest.raises(ListError, match="Narine"):
        convert_selected(selected_list, stale)


def test_associate_counts_as_capped_overseas(selected_list) -> None:
    gous = by_name(convert_selected(selected_list, CORRECTIONS).players, "Andries Gous")
    assert (gous["player_id"], gous["role"], gous["is_capped"], gous["is_overseas"]) == ("317", "WK", "Y", "Y")


def test_a_wrong_header_is_refused(tmp_path: Path) -> None:
    bad = tmp_path / "list.csv"
    bad.write_text("Sr,Name\n1,Someone\n", encoding="utf-8")
    with pytest.raises(ListError, match="header"):
        read_selected(bad)


def test_committed_players_csv_matches_a_fresh_conversion(selected_list) -> None:
    result = convert_selected(selected_list, CORRECTIONS)
    assert result.errors == []
    assert len(result.players) == 515 - 38 - 14
    with PLAYERS.open(newline="", encoding="utf-8") as f:
        assert list(csv.DictReader(f)) == result.players
