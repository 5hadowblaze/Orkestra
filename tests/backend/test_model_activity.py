"""Offline checks at the activity boundary. Never send call contents to the ledger."""
import json
from concurrent.futures import ThreadPoolExecutor

import pytest

from orkestra import activity, claim_worker, model


@pytest.fixture
def events(monkeypatch):
    scope = activity.Feed()
    monkeypatch.setattr(model, "settings", lambda: {})
    monkeypatch.setattr(model, "connection", lambda *args: (model.GEMINI_URL, "fixture"))
    monkeypatch.setattr(model.time, "sleep", lambda seconds: None)
    with activity.bind(scope):
        yield scope


def rows(scope):
    return [[entry[key] for key in ("agent", "action", "provider", "attempt", "fallback", "status")]
            for entry in scope.rows]


def replies(monkeypatch, *results):
    results = iter(results)

    def complete(self, *args, **kwargs):
        result = next(results)
        if isinstance(result, Exception):
            raise result
        content = result if isinstance(result, str) else json.dumps(result)
        return {"choices": [{"message": {"content": content}}]}

    monkeypatch.setattr(model.LiveModel, "complete", complete)


@pytest.mark.parametrize("role", ["detective", "attacker", "fixer", "conductor", "questioner", "reader", "browser"])
def test_model_tracks_each_attempt_once_even_behind_ensemble(events, monkeypatch, role):
    replies(monkeypatch, "invalid", {"ok": True})
    assert model.Ensemble().ask(role, "private", {"seat": 0}) == {"ok": True}
    role = f"{role} 1" if role in ("detective", "attacker") else role
    assert rows(events) == [[role, "model", "Gemini", 1, False, "failed"],
                      [role, "model", "Gemini", 2, False, "succeeded"]]


def test_script_and_custom_labels_never_echo_inputs(events, monkeypatch):
    replies(monkeypatch, {"ok": True})
    client = model.LiveModel(model="private")
    client.base_url = "private"
    client.ask("private", "private", {})
    model.ScriptedModel().ask("questioner", "", {"draft": "private"})
    assert rows(events) == [["other", "model", "Custom", 1, False, "succeeded"],
                      ["questioner", "model", "Scripted", 1, True, "fallback"]]


def test_worker_failure_and_ambiguous_reply_both_require_review(events, monkeypatch):
    replies(monkeypatch, TimeoutError("private"), ValueError("private"), {}, {"action": "send_back"})
    assert claim_worker.decide({}, {}, None)["action"] == "send_back"
    for _ in range(3):
        result = claim_worker.decide({}, {}, "fixture")
        assert result["action"] == "send_back"
        assert "private" not in result["reason"]
    assert rows(events) == [
        ["worker", "model", "Local", 1, False, "skipped"],
        ["worker", "model", "Gemini", 1, False, "failed"],
        ["worker", "model", "Gemini", 2, False, "failed"],
        ["worker", "review", "Local", 1, True, "fallback"],
        ["worker", "model", "Gemini", 1, False, "succeeded"],
        ["worker", "review", "Local", 1, True, "fallback"],
        ["worker", "model", "Gemini", 1, False, "succeeded"],
    ]


def test_late_thread_and_retry_stay_on_original_run(events, monkeypatch):
    replies(monkeypatch, TimeoutError(), {})
    client = model.Ensemble()
    other = activity.Feed()
    monkeypatch.setattr(activity, "_check", other)
    with ThreadPoolExecutor(1) as pool:
        pool.submit(client.ask, "attacker", "", {"seat": 4}).result()
    assert not other.rows
    assert rows(events) == [["attacker 5", "model", "Gemini", 1, False, "failed"],
                            ["attacker 5", "model", "Gemini", 2, False, "succeeded"]]
