import json

import pytest
from conftest import DATA

from arena_data.base_rates.build import PHASES, SEASONS, build, phase_of

RATES = DATA / "out" / "base-rates.json"
EVIDENCE = DATA / "out" / "role-evidence.json"


def committed(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_phases_and_seasons_are_the_owners_choice() -> None:
    assert PHASES == (("powerplay", 1, 6), ("middle", 7, 15), ("death", 16, 20))
    assert SEASONS == (2023, 2024, 2025, 2026)
    assert [phase_of(o) for o in (0, 5, 6, 14, 15, 19)] == ["powerplay", "powerplay", "middle", "middle", "death", "death"]
    with pytest.raises(ValueError):
        phase_of(20)


def test_committed_base_rates_hold_whole_numbers_that_add_up() -> None:
    rates = committed(RATES)
    assert rates["schema_version"] == 2
    assert rates["source"]["seasons"] == [2023, 2024, 2025, 2026]
    assert rates["source"]["matches"] == 293
    for name, p in rates["counts_by_phase"].items():
        hist = p["bat_runs_on_legal_balls"]
        assert sum(hist.values()) == p["legal_balls"], name
        bat_runs = sum(int(k) * v for k, v in hist.items()) + p["bat_runs_off_noballs"]
        extras = p["wide_runs"] + p["noball_runs"] + p["byes_runs"] + p["legbyes_runs"] + p["penalty_runs"]
        assert bat_runs + extras == p["runs_total"], name
        assert p["deliveries"] == p["legal_balls"] + p["wides"] + p["noballs"], name
        assert sum(p["legal_ball_outcomes"].values()) == p["legal_balls"], name
        assert sum(p["noball_bat_runs"].values()) == p["noballs"], name
        dismissals = sum(n for k, n in p["wickets_on_legal_balls"].items() if k != "retired hurt")
        assert p["legal_ball_outcomes"]["wicket"] <= dismissals, name  # two run outs off one ball are possible


def test_committed_files_match_a_fresh_build(cricsheet) -> None:
    rates, evidence = build(cricsheet, cricsheet.parent / "ipl_male_json.zip")
    assert rates == committed(RATES)
    assert evidence == committed(EVIDENCE)


def test_role_evidence_is_group_totals_only() -> None:
    evidence = committed(EVIDENCE)
    assert set(evidence["batting_by_position"]) == {"1-3", "4-5", "6-7", "8-11"}
    assert set(evidence["bowling_by_overs_bowled"]) == {"1 over", "2 overs", "3 overs", "4 overs"}
    text = json.dumps(evidence)
    assert "batter" not in text and "bowler" not in text  # no player names or per-player rows
