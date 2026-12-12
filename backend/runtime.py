"""Process-wide state for one hackathon demo instance and its payment desk."""
import json
import os
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent.parent
FRONTEND = ROOT / "frontend"
PREVIEW = os.getenv("ORKESTRA_PREVIEW") == "1"
DESK_URL = "http://127.0.0.1:8766" if PREVIEW else os.getenv("DESK_URL", "http://127.0.0.1:8766").rstrip("/")
board = {"run": 0, "entries": [], "running": False}     # the orchestra's shared board
flow = {"learned": None, "confirmed": False, "db": "starting", "note": "", "question": None, "answer": None}


def desk(path: str, body: dict | None = None):
    """Call the company's payment system."""
    req = urllib.request.Request(DESK_URL + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"}, method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def _key() -> str | None:
    if PREVIEW:
        return None
    k = os.getenv("FEATHERLESS_API_KEY") or os.getenv("ORKESTRA_MODEL_KEY")
    if k and k != "missing":
        return k
    from orkestra.model import _key_from_file
    return _key_from_file()
