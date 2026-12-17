from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[1]
PLAYERS = DATA / "input" / "players.csv"
RAW_LISTS = sorted((DATA / "raw").glob("TATA_IPL_2027_Auction_List*.csv"))


@pytest.fixture
def auction_list() -> Path:
    """The owner's original auction list. It is kept out of git, so CI skips these tests."""
    if not RAW_LISTS:
        pytest.skip("original auction list not in data/raw (kept out of git)")
    return RAW_LISTS[-1]

CRICSHEET = DATA / "raw" / "cricsheet_ipl"


@pytest.fixture
def cricsheet() -> Path:
    """The owner's Cricsheet download (kept out of git), so CI skips these tests."""
    if not CRICSHEET.is_dir():
        pytest.skip("Cricsheet files not in data/raw (kept out of git)")
    return CRICSHEET
