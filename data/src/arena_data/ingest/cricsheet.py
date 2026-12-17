"""Loader and validator for Cricsheet IPL ball-by-ball files (JSON format 1.3.0).

The files are the owner's download of https://cricsheet.org/downloads/ipl_male_json.zip,
licensed ODC-By (credit Cricsheet on the credits page). They live in git-ignored data/raw/.
They are used only for league-wide base rates, never for a player's rating or statistics
(README section 2, "Ratings after each season").

Run: uv run python -m arena_data.ingest.cricsheet raw/cricsheet_ipl
"""

import json
import sys
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

SUPPORTED_VERSIONS = {"1.3.0"}
BALLS_PER_OVER = 6
OVERS = 20


@dataclass(frozen=True)
class Delivery:
    over: int  # 0-based, as in the file
    batter: str
    bowler: str
    runs_batter: int
    runs_extras: int
    runs_total: int
    wides: int
    noballs: int
    byes: int
    legbyes: int
    penalty: int
    boundary: bool  # a 4 or 6 off the bat that reached the boundary
    wicket_kinds: tuple[str, ...]
    players_out: tuple[str, ...]
    non_striker: str = ""

    @property
    def legal(self) -> bool:
        """A fair ball: not a wide and not a no ball."""
        return self.wides == 0 and self.noballs == 0


@dataclass(frozen=True)
class Innings:
    team: str
    super_over: bool
    deliveries: tuple[Delivery, ...]
    batting_order: tuple[str, ...]  # in the order players first came to the crease

    @property
    def runs(self) -> int:
        return sum(d.runs_total for d in self.deliveries)

    @property
    def legal_balls(self) -> int:
        return sum(d.legal for d in self.deliveries)

    @property
    def wickets(self) -> int:
        return sum(len(d.wicket_kinds) for d in self.deliveries)


@dataclass(frozen=True)
class Match:
    match_id: str
    season: int  # the year the season was played (from the first match date)
    date: str
    stage: str  # "League" or the playoff stage
    teams: tuple[str, str]
    result: str  # "win", "tie" or "no result"
    winner: str  # blank unless result is "win" or a tie decided by a Super Over
    method: str  # "D/L" for rain-affected results, else blank
    innings: tuple[Innings, ...] = field(default=())


class CricsheetError(ValueError):
    """A file that breaks the format or the laws of the game."""


def _delivery(over: int, d: dict) -> Delivery:
    runs, extras = d["runs"], d.get("extras", {})
    return Delivery(
        over=over,
        batter=d["batter"],
        bowler=d["bowler"],
        runs_batter=runs["batter"],
        runs_extras=runs["extras"],
        runs_total=runs["total"],
        wides=extras.get("wides", 0),
        noballs=extras.get("noballs", 0),
        byes=extras.get("byes", 0),
        legbyes=extras.get("legbyes", 0),
        penalty=extras.get("penalty", 0),
        boundary=runs["batter"] in (4, 6) and not runs.get("non_boundary", False),
        wicket_kinds=tuple(w["kind"] for w in d.get("wickets", [])),
        players_out=tuple(w["player_out"] for w in d.get("wickets", [])),
        non_striker=d["non_striker"],
    )


def _check_innings(inn: Innings, miscounted: dict, problems: list[str]) -> None:
    per_over = Counter(d.over for d in inn.deliveries if d.legal)
    for over, balls in per_over.items():
        allowed = miscounted.get(str(over), {}).get("balls", BALLS_PER_OVER)
        if balls > max(allowed, BALLS_PER_OVER) or over >= (1 if inn.super_over else OVERS):
            problems.append(f"{inn.team}: over {over + 1} has {balls} fair balls")
    for d in inn.deliveries:
        if d.runs_total != d.runs_batter + d.runs_extras:
            problems.append(f"{inn.team}: over {d.over + 1}: runs do not add up")
        if d.runs_extras != d.wides + d.noballs + d.byes + d.legbyes + d.penalty:
            problems.append(f"{inn.team}: over {d.over + 1}: extras do not add up")
        if d.wides and d.runs_batter:
            problems.append(f"{inn.team}: over {d.over + 1}: runs off the bat on a wide")
    if inn.wickets > 10 or (inn.super_over and inn.wickets > 2):
        problems.append(f"{inn.team}: {inn.wickets} wickets")


def load_match(path: Path) -> tuple[Match, list[str]]:
    """Reads one match file. Returns the match and every problem found; nothing is corrected."""
    data = json.loads(path.read_text(encoding="utf-8"))
    problems: list[str] = []
    version = data.get("meta", {}).get("data_version")
    if version not in SUPPORTED_VERSIONS:
        raise CricsheetError(f"{path.name}: unsupported data_version {version!r}")
    info = data["info"]
    for key, expected in (("match_type", "T20"), ("gender", "male"), ("overs", OVERS), ("balls_per_over", BALLS_PER_OVER)):
        if info.get(key) != expected:
            problems.append(f"{key} is {info.get(key)!r}, expected {expected!r}")
    outcome = info.get("outcome", {})
    result = "win" if "winner" in outcome else outcome.get("result", "")
    if result not in {"win", "tie", "no result"}:
        problems.append(f"unknown outcome {outcome!r}")
    innings = []
    for raw in data.get("innings", []):
        deliveries = tuple(_delivery(o["over"], d) for o in raw.get("overs", []) for d in o["deliveries"])
        order: list[str] = []
        for d in raw.get("overs", []):
            for dl in d["deliveries"]:
                for name in (dl["batter"], dl["non_striker"]):
                    if name not in order:
                        order.append(name)
        inn = Innings(team=raw["team"], super_over=bool(raw.get("super_over")), deliveries=deliveries, batting_order=tuple(order))
        _check_innings(inn, raw.get("miscounted_overs", {}), problems)
        innings.append(inn)
    teams = tuple(info["teams"])
    match = Match(
        match_id=path.stem,
        season=int(info["dates"][0][:4]),
        date=info["dates"][0],
        stage=info.get("event", {}).get("stage") or "League",
        teams=(teams[0], teams[1]),
        result=result,
        winner=outcome.get("winner") or outcome.get("eliminator", ""),
        method=outcome.get("method", ""),
        innings=tuple(innings),
    )
    return match, [f"{path.name}: {p}" for p in problems]


def load_folder(folder: Path) -> tuple[list[Match], list[str]]:
    matches, problems = [], []
    for path in sorted(folder.glob("*.json")):
        match, found = load_match(path)
        matches.append(match)
        problems.extend(found)
    return matches, problems


def main(argv: list[str]) -> int:
    folder = Path(argv[1]) if len(argv) > 1 else Path("raw/cricsheet_ipl")
    matches, problems = load_folder(folder)
    print(f"{folder}: {len(matches)} matches, {len(problems)} problem(s)")
    for season, n in sorted(Counter(m.season for m in matches).items()):
        print(f"  {season}: {n}")
    for p in problems:
        print(f"  {p}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
