import functools
import json
from collections import defaultdict
from pathlib import Path

import pytest

from arena_data.ingest.cricsheet import CricsheetError, load_folder, load_match

# IPL 2024 league table as published by ESPNcricinfo: runs/overs for and against.
PUBLISHED_2024 = {
    "Kolkata Knight Riders": ("2389/225.0", "2135/232.2"),
    "Sunrisers Hyderabad": ("2605/247.0", "2599/256.3"),
    "Rajasthan Royals": ("2334/252.1", "2310/257.1"),
    "Royal Challengers Bengaluru": ("2758/269.0", "2646/270.1"),
    "Chennai Super Kings": ("2524/274.4", "2415/274.3"),
    "Delhi Capitals": ("2573/267.0", "2762/275.5"),
    "Lucknow Super Giants": ("2483/277.5", "2521/262.3"),
    "Gujarat Titans": ("2040/238.2", "2101/218.2"),
    "Punjab Kings": ("2487/274.3", "2612/277.3"),
    "Mumbai Indians": ("2568/268.5", "2660/269.3"),
}


@functools.cache
def _load(folder: Path):
    return load_folder(folder)


@pytest.fixture
def matches(cricsheet: Path):
    loaded, problems = _load(cricsheet)
    assert problems == []
    return loaded


def test_every_match_loads_without_problems(matches) -> None:
    assert len(matches) == 1243
    assert sorted({m.season for m in matches}) == list(range(2008, 2027))


def test_split_season_names_map_to_the_year_played(matches) -> None:
    # Cricsheet calls these seasons "2007/08", "2009/10" and "2020/21".
    by_season = defaultdict(int)
    for m in matches:
        by_season[m.season] += 1
    assert (by_season[2008], by_season[2010], by_season[2020]) == (58, 60, 60)


def test_2024_league_totals_match_the_published_table(matches) -> None:
    """Every team's runs and overs for and against, with all-out innings counted as 20 overs."""
    agg = defaultdict(lambda: [0, 0, 0, 0])
    for m in matches:
        if m.season != 2024 or m.stage != "League" or m.result == "no result":
            continue
        first, second = [i for i in m.innings if not i.super_over]
        for us, them in ((first, second), (second, first)):
            row = agg[us.team]
            row[0] += us.runs
            row[1] += 120 if us.wickets == 10 else us.legal_balls
            row[2] += them.runs
            row[3] += 120 if them.wickets == 10 else them.legal_balls
    overs = lambda balls: f"{balls // 6}.{balls % 6}"  # noqa: E731
    mine = {t: (f"{r[0]}/{overs(r[1])}", f"{r[2]}/{overs(r[3])}") for t, r in agg.items()}
    assert mine == PUBLISHED_2024


def test_2016_final(matches) -> None:
    final = next(m for m in matches if m.season == 2016 and m.stage == "Final")
    first, second = final.innings
    assert (first.team, first.runs, first.wickets) == ("Sunrisers Hyderabad", 208, 7)
    assert (second.team, second.runs, second.wickets) == ("Royal Challengers Bangalore", 200, 7)
    assert (final.result, final.winner) == ("win", "Sunrisers Hyderabad")


def test_super_overs_are_marked(matches) -> None:
    super_overs = [i for m in matches for i in m.innings if i.super_over]
    assert len(super_overs) == 34
    assert all(i.legal_balls <= 6 and i.wickets <= 2 for i in super_overs)


def _copy_with(cricsheet: Path, tmp_path: Path, change) -> Path:
    source = sorted(cricsheet.glob("*.json"))[0]
    data = json.loads(source.read_text(encoding="utf-8"))
    change(data)
    target = tmp_path / source.name
    target.write_text(json.dumps(data), encoding="utf-8")
    return target


def test_a_delivery_whose_runs_do_not_add_up_is_reported(cricsheet: Path, tmp_path: Path) -> None:
    def break_runs(d):
        d["innings"][0]["overs"][0]["deliveries"][0]["runs"]["total"] += 1

    _, problems = load_match(_copy_with(cricsheet, tmp_path, break_runs))
    assert len(problems) == 1 and "runs do not add up" in problems[0]


def test_a_seventh_fair_ball_is_reported(cricsheet: Path, tmp_path: Path) -> None:
    def add_ball(d):
        over = d["innings"][0]["overs"][0]["deliveries"]
        over.append(dict(next(x for x in over if "extras" not in x)))

    _, problems = load_match(_copy_with(cricsheet, tmp_path, add_ball))
    assert any("fair balls" in p for p in problems)


def test_an_unknown_format_version_is_refused(cricsheet: Path, tmp_path: Path) -> None:
    def bump(d):
        d["meta"]["data_version"] = "2.0.0"

    with pytest.raises(CricsheetError):
        load_match(_copy_with(cricsheet, tmp_path, bump))
