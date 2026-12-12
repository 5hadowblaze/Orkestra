"""Teach lifecycle checks. No providers, graph or payment server."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest

# JPEG boundary markers around a stub payload. The Watcher is mocked.
FRAME = "data:image/jpeg;base64,/9hh/9k="


@pytest.fixture
def teach_api(monkeypatch, tmp_path):
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    from backend import check, teach
    flow = dict(learned=None, confirmed=False, question=None, answer=None)
    board = dict(run=0, running=False, entries=[])
    for module in (teach, check):
        monkeypatch.setattr(module, "flow", flow)
        monkeypatch.setattr(module, "board", board)
    monkeypatch.setattr(teach, "_key", lambda: "test-only")
    monkeypatch.setattr(teach.tempfile, "tempdir", str(tmp_path))
    return teach


def test_upload_transcription_and_existing_narration(teach_api, monkeypatch, tmp_path):
    from orkestra import watcher
    monkeypatch.setattr(teach_api, "_fal", lambda audio: "Demo transcript")
    monkeypatch.setattr(watcher, "watch", lambda *a, **kw: {"steps": ["Open the claim"]})
    body = {"frames": [FRAME], "audio": "stub"}
    result = teach_api.api_recording(body)["learned"]
    assert result["transcribed_by"] == "fal" and result["narration"] == "Demo transcript"
    result = teach_api.api_recording(dict(body, narration="Already provided"))["learned"]
    assert result["transcribed_by"] == "supplied transcript"
    assert "fal" not in result["source"]
    assert not list(tmp_path.iterdir())


def test_unusable_upload_preserves_walkthrough_and_cleans_frames(teach_api, monkeypatch, tmp_path):
    from orkestra import watcher
    original = teach_api.api_saved_recording()["learned"]
    monkeypatch.setattr(watcher, "watch", lambda *a, **kw: pytest.fail("unexpected provider call"))
    for frames in (None, "bad", [FRAME, FRAME[:-2]], [FRAME, "data:image/jpeg;base64,AAAA"]):
        assert not teach_api.api_recording({"frames": frames})["ok"]
    for steps in (None, [" "], [None], "bad"):
        monkeypatch.setattr(watcher, "watch", lambda *a, **kw: {"steps": steps})
        assert not teach_api.api_recording({"frames": [FRAME]})["ok"]
        assert not teach_api.api_confirm_steps({"steps": steps})["ok"]

    def failed_watch(*args, **kwargs):
        raise RuntimeError("provider details")

    monkeypatch.setattr(watcher, "watch", failed_watch)
    response = teach_api.api_recording({"frames": [FRAME]})
    assert not response["ok"] and "provider details" not in response["error"]
    assert not list(tmp_path.iterdir())
    assert teach_api.flow["learned"] == original and not teach_api.flow["confirmed"]


def test_old_upload_and_old_confirmation_cannot_replace_newer_sample(teach_api, monkeypatch):
    from orkestra import watcher
    first = teach_api.api_saved_recording()["learned"]
    entered, release = Event(), Event()

    def watch(*args, **kwargs):
        entered.set()
        assert release.wait(3)
        return {"steps": ["Slow result"]}

    monkeypatch.setattr(watcher, "watch", watch)
    with ThreadPoolExecutor() as pool:
        pending = pool.submit(teach_api.api_recording, {"frames": [FRAME]})
        assert entered.wait(3)
        try:
            latest = teach_api.api_saved_recording()["learned"]
        finally:
            release.set()
        assert not pending.result()["ok"]
    assert not teach_api.api_confirm_steps({"learned": first, "steps": ["Stale"]})["ok"]
    assert teach_api.flow["learned"] == latest and not teach_api.flow["confirmed"]


def test_check_freezes_approved_steps_and_reteach_clears_decision(teach_api, monkeypatch):
    from backend import check, preview, runtime
    from orkestra import watcher
    monkeypatch.setattr(watcher, "watch", lambda *a, **kw: {"job": "...", "steps": ["Draft"]})
    learned = teach_api.api_recording({"frames": [FRAME]})["learned"]
    steps = ["Check approval", "Return unapproved claims"]
    assert teach_api.api_confirm_steps({"learned": learned, "steps": steps})["ok"]
    monkeypatch.setattr(runtime, "desk", lambda *a: {"ok": True})
    entered, release = Event(), Event()
    simulate = preview.simulate

    def paused(procedure, board):
        entered.set()
        assert release.wait(3)
        return simulate(procedure, board)

    monkeypatch.setattr(preview, "simulate", paused)
    assert check.api_run()["ok"]
    assert entered.wait(3)
    try:
        assert not teach_api.api_saved_recording()["ok"]
        assert not teach_api.api_recording({"frames": [FRAME]})["ok"]
        assert not teach_api.api_confirm_steps({"steps": ["Changed"]})["ok"]
    finally:
        release.set()
    for _ in range(300):
        if not check.board["running"]:
            break
        Event().wait(0.01)
    assert not check.board["running"]
    assert check.flow["question"]["job"] == "The job"
    assert check.board["entries"][0]["steps"] == check.flow["learned"]["steps"] == steps
    check.flow["answer"] = {"decision": "yes"}
    assert teach_api.api_saved_recording()["ok"]
    assert check.flow["answer"] is check.flow["question"] is None
    assert not check.api_run()["ok"]


def test_live_recording_sound_goes_to_fal_and_the_browser_text_is_only_the_spare(teach_api, monkeypatch):
    from orkestra import watcher
    monkeypatch.setattr(watcher, "watch", lambda *a, **kw: {"steps": ["Open the claim"]})
    live = {"frames": [FRAME], "narration": "", "audio": "stub", "heard": "what the browser heard"}
    monkeypatch.setattr(teach_api, "_fal", lambda audio: "What fal heard")
    result = teach_api.api_recording(dict(live))["learned"]
    assert result["transcribed_by"] == "fal" and result["narration"] == "What fal heard"
    monkeypatch.setattr(teach_api, "transcribe", lambda audio: ("", None))
    result = teach_api.api_recording(dict(live))["learned"]
    assert result["transcribed_by"] == "the browser" and result["narration"] == "what the browser heard"
    result = teach_api.api_recording({"frames": [FRAME], "audio": "stub"})["learned"]
    assert result["transcribed_by"] is None and result["narration"] == ""
