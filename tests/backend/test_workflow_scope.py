"""Run boundary for confirmed workflows. No graph, providers or payment server."""
from copy import deepcopy
from threading import Thread
from unittest.mock import Mock

import pytest


@pytest.fixture
def review(monkeypatch):
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    from backend import check, runtime, teach, work

    learned = {"job": "Count stock", "walkthrough_id": "inventory", "steps": ["Open stock list"]}
    flow = dict(learned=learned, confirmed=False, question=None, answer=None)
    board = dict(run=7, running=False, entries=[{"text": "Previous run"}])
    for module in (check, teach, work):
        monkeypatch.setattr(module, "flow", flow)
        monkeypatch.setattr(module, "board", board)
    monkeypatch.setattr(runtime, "desk", Mock(return_value={"ok": True}))
    monkeypatch.setattr(check, "_key", Mock(return_value=None))
    return check, teach, work


@pytest.mark.parametrize("origin", ["recording", "upload", "unknown", None])
def test_confirmation_alone_never_starts_claims_work(review, origin):
    check, teach, work = review
    learned = teach.flow["learned"]
    if origin:
        learned["origin"] = origin
    steps = ["Open warehouse stock list", "Recount low stock"]
    assert teach.api_confirm_steps({"steps": steps, "learned": learned})["steps"] == steps
    before = deepcopy((check.board, check.flow))
    for body in (None, {}, {"origin": "sample", "scripted": True}, {"adapter": "inventory"},
                 {"adapter": True}, {"adapter": None}, {"adapter": ["harbourline_claims"]}):
        result = check.api_run(body)
        assert not result["ok"] and "Harbourline" in result["error"]
    assert not check.api_run({"adapter": "harbourline_claims", "walkthrough_id": "old"})["ok"]
    assert not work.api_answer({"run": 7, "decision": "yes"})["ok"]
    for action in (work.api_work_pay, work.api_work_screen, work.api_work_held):
        assert not action({"run": 7})["ok"]
    assert (check.board, check.flow) == before
    check._key.assert_not_called()
    check.runtime.desk.assert_not_called()


@pytest.mark.parametrize("origin", ["recording", "upload"])
def test_explicit_demo_selection_runs_only_for_this_request(review, monkeypatch, origin):
    check, teach, work = review
    teach.flow["learned"]["origin"] = origin
    steps = ["Open warehouse stock list", "Recount low stock"]
    request = {"adapter": "harbourline_claims", "walkthrough_id": "inventory"}
    assert not check.api_run(request)["ok"]
    assert teach.api_confirm_steps({"steps": steps})["ok"]

    class InlineThread(Thread):
        # Complete the simulated run before checking the decision state.
        start = Thread.run

    monkeypatch.setattr(check, "threading", Mock(Thread=InlineThread))
    result = check.api_run(request)
    assert result["ok"] and result["run"] == 8
    assert check.board["entries"][0]["steps"] == steps
    assert check.flow["question"] and not work.can_work({"run": 8})
    before = deepcopy((check.board, check.flow))
    assert not check.api_run()["ok"]
    assert (check.board, check.flow) == before
    check.runtime.desk.assert_called_once_with("/api/reset", {})


def test_sample_does_not_override_an_invalid_selection(review):
    check, teach, _ = review
    teach.flow["learned"]["origin"] = "sample"
    assert teach.api_confirm_steps({"steps": ["Review the reference"]})["ok"]
    for adapter in ("inventory", None, ""):
        assert not check.api_run({"adapter": adapter})["ok"]
    check.runtime.desk.assert_not_called()
