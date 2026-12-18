from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[1]
PLAYERS = DATA / "input" / "players.csv"
ORIGINAL_LIST = DATA / "raw" / "TATA_IPL_2027_Auction_List_16th_December.csv"
SELECTED_LIST = DATA / "raw" / "TATA_IPL_2027_Auction_List_Selected_Fields.csv"
CORRECTIONS = DATA / "input" / "list_corrections.csv"


@pytest.fixture
def auction_list() -> Path:
    """The owner's original auction list (16 December 2026, PDF export). Kept out of git, so CI skips these tests."""
    if not ORIGINAL_LIST.exists():
        pytest.skip("original auction list not in data/raw (kept out of git)")
    return ORIGINAL_LIST


@pytest.fixture
def selected_list() -> Path:
    """The owner's updated auction list (18 December 2026, selected fields; 515 entries). Kept out of git."""
    if not SELECTED_LIST.exists():
        pytest.skip("updated auction list not in data/raw (kept out of git)")
    return SELECTED_LIST

CRICSHEET = DATA / "raw" / "cricsheet_ipl"


@pytest.fixture
def cricsheet() -> Path:
    """The owner's Cricsheet download (kept out of git), so CI skips these tests."""
    if not CRICSHEET.is_dir():
        pytest.skip("Cricsheet files not in data/raw (kept out of git)")
    return CRICSHEET
