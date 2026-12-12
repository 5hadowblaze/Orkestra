"""Activity snapshots and lifecycle, with no external services."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from fastapi.testclient import TestClient

from orkestra import activity


@pytest.fixture
def desk(monkeypatch):
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    from backend import check, teach, work, runtime
    from backend.server import web
    flow = dict(learned=None, confirmed=False, question=None, answer=None)
    board = dict(run=0, running=False, entries=[])
    for module in (check, teach, work, runtime):
        monkeypatch.setattr(module, "flow", flow)
        monkeypatch.setattr(module, "board", board)
    monkeypatch.setattr(activity, "_teach", activity.Feed())
    monkeypatch.setattr(activity, "_check", activity.Feed())
    monkeypatch.setattr(activity, "_pending", None)
    monkeypatch.setattr(runtime, "desk", lambda *args: [])
    with TestClient(web) as client:
        yield client


def test_feed_is_bounded_and_rejects_private_labels(desk):
    with activity.start("reader", "search", "Firecrawl", attempt=2):
        response = desk.get("/api/activity")
        live = response.json()["entries"][0]
        assert response.headers["cache-control"] == "no-store"
        assert live["status"] == "running" and live["attempt"] == 2
    done = desk.get("/api/activity").json()["entries"][0]
    assert done["status"] == "succeeded" and done["id"] == live["id"]
    assert done["duration_ms"] >= 0
    for _ in range(150):
        activity.start("private", "private", "private", attempt="private").finish("private")
    response = desk.get("/api/activity")
    assert "private" not in response.text
    assert len(response.json()["entries"]) == 128


def test_late_replies_cannot_change_another_walkthrough(desk):
    first = desk.post("/api/saved-recording").json()["learned"]["walkthrough_id"]
    pending = Event()
    done = Event()

    def retrieve():
        with activity.bind(activity.walkthrough()):
            with activity.start("reader", "search", "Firecrawl"):
                pending.set()
                assert done.wait(5)
            activity.start("reader", "scrape", "Firecrawl").finish()

    with ThreadPoolExecutor(1) as pool:
        task = pool.submit(retrieve)
        try:
            assert pending.wait(5)
            assert desk.get("/api/activity").json()["walkthrough_id"] == first
            second = desk.post("/api/saved-recording").json()["learned"]["walkthrough_id"]
        finally:
            done.set()
        task.result()
    assert second != first
    assert desk.get("/api/activity").json() == {"run": 0, "walkthrough_id": second, "entries": []}


def test_check_retains_teach_only_and_drops_old_retries(desk):
    token = desk.post("/api/saved-recording").json()["learned"]["walkthrough_id"]
    with activity.bind(activity.walkthrough()):
        activity.start("reader", "search", "Firecrawl").finish()
    old = activity.begin_run(token, 1)
    first = activity.start("reader", "handbook", "Direct", fallback=True)
    activity.begin_run(token, 2)
    first.finish()
    with activity.bind(old):
        activity.start("reader", "model", "Gemini", attempt=2).finish()
    activity.start("worker", "decide", "Gemini").finish("failed")
    snapshot = desk.get("/api/activity").json()
    assert snapshot["run"] == 2
    assert [e["action"] for e in snapshot["entries"]] == ["search", "decide"]


def test_failed_walkthrough_preserves_activity(desk, monkeypatch):
    from backend import teach
    monkeypatch.setattr(teach, "_key", lambda: "fixture")
    desk.post("/api/saved-recording")
    before = desk.get("/api/activity").json()
    result = desk.post("/api/recording", json={"frames": ["invalid"]})
    assert not result.json()["ok"]
    assert desk.get("/api/activity").json() == before
