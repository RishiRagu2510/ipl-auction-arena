"""League-wide base rates for the simulator (README "Ratings after each season"; docs/adr/0007).

From the Cricsheet IPL files, for the seasons the owner chose (2023 to 2026, the Impact Player
era) and the phases powerplay (overs 1-6), middle (7-15) and death (16-20), this counts what
happened on every delivery of every main innings (Super Overs excluded). Everything is a whole
number count; the simulator turns counts into rates. Nothing is per player.

Also writes role evidence: batting by batting position group and bowling by how many overs a
bowler bowled in the match, as group totals only. The role starting ratings are proposed from
it after the simulator's rating model exists (P0-07), for the owner to approve.

Run: uv run python -m arena_data.base_rates.build raw/cricsheet_ipl out/base-rates.json out/role-evidence.json
"""

import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

from arena_data.ingest.cricsheet import Innings, Match, load_folder

SCHEMA_VERSION = 2  # 2: adds legal_ball_outcomes and noball_bat_runs (disjoint, for the simulator)
SEASONS = (2023, 2024, 2025, 2026)  # owner decision, 17 Dec 2026
PHASES = (("powerplay", 1, 6), ("middle", 7, 15), ("death", 16, 20))  # overs, 1-based; owner decision
# Dismissals credited to the bowler (Laws of Cricket); run outs and retirements are not.
BOWLER_WICKETS = {"bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"}
NOT_DISMISSALS = {"retired hurt"}  # the batter may come back; not out
POSITION_GROUPS = (("1-3", 1, 3), ("4-5", 4, 5), ("6-7", 6, 7), ("8-11", 8, 11))
OVERS_GROUPS = (("1 over", 1, 1), ("2 overs", 2, 2), ("3 overs", 3, 3), ("4 overs", 4, 4))
SOURCE = {
    "name": "Cricsheet",
    "url": "https://cricsheet.org/downloads/ipl_male_json.zip",
    "licence": "Open Data Commons Attribution License (ODC-By) 1.0",
}


def phase_of(over_zero_based: int) -> str:
    for name, first, last in PHASES:
        if first <= over_zero_based + 1 <= last:
            return name
    raise ValueError(f"over {over_zero_based + 1} is outside 20 overs")


def _empty_phase() -> dict:
    return {
        "deliveries": 0,
        "legal_balls": 0,
        "runs_total": 0,
        "bat_runs_on_legal_balls": {str(r): 0 for r in range(7)},
        "boundary_fours": 0,
        "boundary_sixes": 0,
        "wides": 0,
        "wide_runs": 0,
        "noballs": 0,
        "noball_runs": 0,
        "bat_runs_off_noballs": 0,
        "byes_balls": 0,
        "byes_runs": 0,
        "legbyes_balls": 0,
        "legbyes_runs": 0,
        "penalty_runs": 0,
        "wickets_on_legal_balls": {},
        "wickets_on_extras": {},
        # Disjoint outcomes of a fair ball, for the simulator: "wicket" (a dismissal; runs on that
        # ball are not kept), "byes_n", "legbyes_n", else "bat_n" (runs off the bat).
        "legal_ball_outcomes": {},
        "noball_bat_runs": {str(r): 0 for r in range(7)},
    }


def main_innings(m: Match) -> list[Innings]:
    return [i for i in m.innings if not i.super_over]


def count_phases(matches: list[Match]) -> dict[str, dict]:
    out = {name: _empty_phase() for name, _, _ in PHASES}
    for m in matches:
        for inn in main_innings(m):
            for d in inn.deliveries:
                p = out[phase_of(d.over)]
                p["deliveries"] += 1
                p["runs_total"] += d.runs_total
                p["penalty_runs"] += d.penalty
                if d.wides:
                    p["wides"] += 1
                    p["wide_runs"] += d.wides
                elif d.noballs:
                    p["noballs"] += 1
                    p["noball_runs"] += d.noballs
                    p["bat_runs_off_noballs"] += d.runs_batter
                    p["noball_bat_runs"][str(d.runs_batter)] += 1
                else:
                    p["legal_balls"] += 1
                    p["bat_runs_on_legal_balls"][str(d.runs_batter)] += 1
                    if d.byes:
                        p["byes_balls"] += 1
                    if d.legbyes:
                        p["legbyes_balls"] += 1
                    dismissed = any(k not in NOT_DISMISSALS for k in d.wicket_kinds)
                    key = (
                        "wicket"
                        if dismissed
                        else f"byes_{d.byes}"
                        if d.byes
                        else f"legbyes_{d.legbyes}"
                        if d.legbyes
                        else f"bat_{d.runs_batter}"
                    )
                    p["legal_ball_outcomes"][key] = p["legal_ball_outcomes"].get(key, 0) + 1
                if d.boundary:
                    p["boundary_fours" if d.runs_batter == 4 else "boundary_sixes"] += 1
                p["byes_runs"] += d.byes
                p["legbyes_runs"] += d.legbyes
                bucket = p["wickets_on_legal_balls"] if d.legal else p["wickets_on_extras"]
                for kind in d.wicket_kinds:
                    bucket[kind] = bucket.get(kind, 0) + 1
    for p in out.values():
        for key in ("wickets_on_legal_balls", "wickets_on_extras", "legal_ball_outcomes"):
            p[key] = dict(sorted(p[key].items()))
    return out


def innings_totals(matches: list[Match]) -> dict[str, dict]:
    """First and second innings totals of completed, full-length matches (no rain, no result)."""
    out = {}
    for idx, name in ((0, "first_innings"), (1, "second_innings")):
        runs = [main_innings(m)[idx] for m in matches if m.result != "no result" and not m.method]
        out[name] = {
            "innings": len(runs),
            "runs": sum(i.runs for i in runs),
            "legal_balls": sum(i.legal_balls for i in runs),
            "all_out": sum(i.wickets == 10 for i in runs),
            "wickets": sum(i.wickets for i in runs),
            "runs_histogram_by_20": dict(sorted(Counter(str(i.runs // 20 * 20) for i in runs).items(), key=lambda kv: int(kv[0]))),
        }
    return out


def role_evidence(matches: list[Match]) -> dict:
    bat = {g: {"innings": 0, "balls_faced": 0, "runs": 0, "dismissals": 0} for g, _, _ in POSITION_GROUPS}
    bowl = {g: {"spells": 0, "legal_balls": 0, "runs_conceded": 0, "wickets": 0} for g, _, _ in OVERS_GROUPS}
    group = lambda groups, n: next((g for g, lo, hi in groups if lo <= n <= hi), None)  # noqa: E731
    for m in matches:
        for inn in main_innings(m):
            stats = defaultdict(lambda: [0, 0, 0])  # balls faced, runs, dismissals
            spells = defaultdict(lambda: [0, 0, 0, set()])  # legal balls, runs conceded, wickets, overs
            for d in inn.deliveries:
                if not d.wides:
                    stats[d.batter][0] += 1
                stats[d.batter][1] += d.runs_batter
                for kind, out in zip(d.wicket_kinds, d.players_out, strict=True):
                    if kind not in NOT_DISMISSALS:
                        stats[out][2] += 1
                    if kind in BOWLER_WICKETS:
                        spells[d.bowler][2] += 1
                s = spells[d.bowler]
                s[0] += d.legal
                s[1] += d.runs_batter + d.wides + d.noballs  # byes and leg byes are not charged to the bowler
                s[3].add(d.over)
            for pos, name in enumerate(inn.batting_order, start=1):
                g = group(POSITION_GROUPS, pos)
                if g is None:
                    continue
                b, r, out = stats[name]
                row = bat[g]
                row["innings"] += 1
                row["balls_faced"] += b
                row["runs"] += r
                row["dismissals"] += out
            for balls, runs, wickets, overs in spells.values():
                g = group(OVERS_GROUPS, len(overs))
                if g is None:
                    continue
                row = bowl[g]
                row["spells"] += 1
                row["legal_balls"] += balls
                row["runs_conceded"] += runs
                row["wickets"] += wickets
    return {"batting_by_position": bat, "bowling_by_overs_bowled": bowl}


def build(folder: Path, zip_path: Path | None = None) -> tuple[dict, dict]:
    matches, problems = load_folder(folder)
    if problems:
        raise ValueError(f"{len(problems)} problem(s) in the Cricsheet files; fix the data first")
    used = [m for m in matches if m.season in SEASONS]
    versions = sorted({"1.3.0"})
    source = {**SOURCE, "data_version": versions[0], "seasons": list(SEASONS), "matches": len(used)}
    if zip_path and zip_path.exists():
        source["zip_sha256"] = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    phases = [{"name": n, "first_over": a, "last_over": b} for n, a, b in PHASES]
    rates = {
        "schema_version": SCHEMA_VERSION,
        "source": source,
        "phases": phases,
        "counts_by_phase": count_phases(used),
        "innings_totals": innings_totals(used),
    }
    evidence = {"schema_version": SCHEMA_VERSION, "source": source, **role_evidence(used)}
    return rates, evidence


def report(rates: dict, evidence: dict) -> str:
    lines = [f"Seasons {rates['source']['seasons']}, {rates['source']['matches']} matches (Super Overs excluded)"]
    for name, p in rates["counts_by_phase"].items():
        lb = p["legal_balls"]
        pct = lambda n: f"{100 * n / lb:5.2f}%"  # noqa: E731
        w = sum(p["wickets_on_legal_balls"].values())
        bat = p["bat_runs_on_legal_balls"]
        rpo = 6 * p["runs_total"] / lb
        lines.append(
            f"  {name:9} {lb:6} fair balls  dot(bat 0) {pct(bat['0'])}  1s {pct(bat['1'])}  4s {pct(bat['4'])}"
            f"  6s {pct(bat['6'])}  wicket {pct(w)}  wides {p['wides']}  no balls {p['noballs']}  runs/over {rpo:.2f}"
        )
    for name, t in rates["innings_totals"].items():
        lines.append(
            f"  {name}: {t['innings']} innings, average {t['runs'] / t['innings']:.1f} runs, {t['all_out']} all out"
        )
    lines.append("Role evidence, batting by position: innings, runs per 100 balls, balls per dismissal")
    for g, r in evidence["batting_by_position"].items():
        sr = 100 * r["runs"] / r["balls_faced"] if r["balls_faced"] else 0
        bpd = r["balls_faced"] / r["dismissals"] if r["dismissals"] else 0
        lines.append(f"  {g:5} {r['innings']:5}  {sr:6.1f}  {bpd:5.1f}")
    lines.append("Role evidence, bowling by overs bowled in the match: spells, runs per over, balls per wicket")
    for g, r in evidence["bowling_by_overs_bowled"].items():
        rpo = 6 * r["runs_conceded"] / r["legal_balls"] if r["legal_balls"] else 0
        bpw = r["legal_balls"] / r["wickets"] if r["wickets"] else 0
        lines.append(f"  {g:7} {r['spells']:5}  {rpo:5.2f}  {bpw:5.1f}")
    return "\n".join(lines)


def write_json(obj: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2, sort_keys=False) + "\n", encoding="utf-8")


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        print("usage: python -m arena_data.base_rates.build <cricsheet folder> <base-rates.json> <role-evidence.json>")
        return 2
    folder = Path(argv[1])
    rates, evidence = build(folder, folder.parent / "ipl_male_json.zip")
    write_json(rates, Path(argv[2]))
    write_json(evidence, Path(argv[3]))
    print(report(rates, evidence))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
