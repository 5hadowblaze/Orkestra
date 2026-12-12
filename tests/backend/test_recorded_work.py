"""Approved recordings use only indexed actions against the isolated, fictional payment desk."""
from copy import deepcopy
from threading import Thread
from unittest.mock import Mock

import pytest

from orkestra import replay, screen, watcher


def rows(*names):
    return [{"index": i, "action": name, "expected": {}} for i, name in enumerate(names)]


PAY = ["Open the payment queue", "Open claim CM008679", "Check Bank account", "Review the Decision tab",
       "Enter the claim number as the payment reference", "Tick the confirmation checkbox", "Click Issue payment"]
ACTIONS = rows("queue", "open_claim", "bank", "decision", "reference", "confirm", "pay")


ACTIONS[1]["expected"] = {"claim": "CM008679"}
ACTIONS[4]["expected"] = {"reference": "claim_id"}


def test_claim_and_reference_are_pinned_to_the_approved_selection():
    assert replay.assigned_claim(ACTIONS, ["CM000869", "CM008679"]) == "CM008679"
    with pytest.raises(screen.Stopped):
        replay.assigned_claim(ACTIONS, ["CM000869"])
    for reference in ("CM000869", None):
        actions = deepcopy(ACTIONS)
        actions[4]["expected"] = {"reference": reference}
        with pytest.raises(screen.Stopped):
            replay.assigned_claim(actions, ["CM008679"])
    for actions in (ACTIONS[::-1], ACTIONS[:-1], rows("open_claim", "open_claim", "pay")):
        with pytest.raises(screen.Stopped):
            replay.batches(PAY[:len(actions)], actions)


@pytest.fixture
def worker(monkeypatch):
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    from backend import work, payments

    class Inline(Thread):
        start = Thread.run

    monkeypatch.setattr(work, "threading", Mock(Thread=Inline))
    monkeypatch.setattr(payments, "state", {"gate": True, "log": []})
    monkeypatch.setattr(work, "flow", dict(question={}, confirmed=True, answer={"decision": "yes"},
                                         approval_id="a", learned={"steps": PAY, "origin": "upload"}))
    monkeypatch.setattr(work, "board", dict(run=5, running=False, approval_id="a", batches=[deepcopy(ACTIONS)], next_batch=0))
    monkeypatch.setattr(work, "_key", lambda: "fixture")
    monkeypatch.setattr(work, "screens", {})
    monkeypatch.setattr(watcher, "look", lambda *_: {"outcome": "held"})

    def desk(path):
        if path.startswith("/api/claim/"):
            return payments.api_claim(path.split("/")[-1])
        return {"/api/queue": payments.api_queue, "/api/log": payments.api_log, "/api/summary": payments.api_summary}[path]()

    monkeypatch.setattr(work.runtime, "desk", desk)
    return work, payments


@pytest.mark.parametrize("mode", ["paid", "held", "gate_changed", "lost", "denied"])
def test_recorded_browser_cannot_substitute_claim_or_repeat_payment(worker, monkeypatch, mode):
    work, payments = worker
    if mode in ("paid", "gate_changed"):
        payments.state["gate"] = False
    if mode == "paid":
        work.flow["answer"]["decision"] = "no"
    if mode == "denied":
        work.board["batches"][0][1]["expected"] = {"claim": "CM005538"}
        work.flow["learned"]["steps"] = [s.replace("CM008679", "CM005538") for s in PAY]
    if mode == "lost":
        work.board["batches"][0][1]["expected"] = {}
        work.flow["learned"]["steps"] = [s.replace("claim CM008679", "a claim") for s in PAY]

    def browser(base, claim, learned, model, frame, *, approved_actions, submit, operator, **kwargs):
        assert approved_actions == work.board["batches"][0] and model is None
        def click():
            payments.pay(claim, operator, reference=claim)
            if mode == "lost":
                raise TimeoutError
        submit(click)
        frame("offline", "done", "act")
        return {"actions": approved_actions}

    monkeypatch.setattr(screen, "run", browser)
    assert not work.api_work_screen({"run": 5, "claim": "CM004761"})["ok"]
    job = work.api_work_screen({"run": 5})
    status = work.api_work_screen_frames(job["run"])
    assert status["done"]
    if mode in ("gate_changed", "denied"):
        assert status["error"] and not payments.api_log()
        return
    if mode == "lost":
        assert status["error"]
    else:
        assert status["result"]["status"] == mode
    assert not work.api_work_screen({"run": 5})["ok"]
    assert len(payments.api_log()) == 1


@pytest.fixture
def desk_origin(worker):
    import socket
    import time
    import uvicorn

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(worker[1].site, log_level="error", ws="none"))
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(300):
                if server.started:
                    break
                time.sleep(.01)
            assert server.started
            yield f"http://127.0.0.1:{port}"
        finally:
            server.should_exit = True
            thread.join(3)


def test_real_browser_executes_the_selected_order_and_checks_the_desk(worker, desk_origin):
    pw = pytest.importorskip("playwright.sync_api")
    work, payments = worker
    origin = desk_origin
    steps = PAY + ["Return to the payment queue", "Open claim CM005538", "Check Decision",
                   "Click Send back to claims team"]
    actions = rows(*(r["action"] for r in ACTIONS), "queue", "open_claim", "decision", "send_back")
    actions[:len(ACTIONS)] = deepcopy(ACTIONS)
    actions[8]["expected"] = {"claim": "CM005538"}
    work.board["batches"] = replay.batches(steps, actions)
    work.flow["learned"]["steps"] = steps
    with pw.sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch()
        except pw.Error as exc:
            if "Executable doesn't exist" in str(exc):
                pytest.skip("Install Playwright Chromium for the recorded desk test")
            raise
        page = browser.new_page(service_workers="block", extra_http_headers={"X-Operator": "Orkestra browser agent"})
        page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/")
                   else route.abort())
        for batch, outcome in zip(work.board["batches"], ["held", "sent back"], strict=True):
            page.goto(origin + "/")
            claim = replay.assigned_claim(batch, [row["claim"] for row in payments.api_queue()])
            result = replay.execute(page, origin, claim, steps, batch, lambda *_: None, lambda click: click(), lambda: True)
            assert [a["index"] for a in result["actions"]] == [a["index"] for a in batch]
            assert payments.api_log()[-1]["result"] == outcome
        assert payments.api_log()[0]["reference"] == "CM008679"
        assert payments.api_log()[1]["reason"] == "Claim was denied"
        page.goto(origin + "/")
        with pytest.raises(screen.Stopped, match="requires approval"):
            replay.execute(page, origin, "CM002575", PAY, ACTIONS, lambda *_: None, lambda click: click(), lambda: True)
        assert len(payments.api_log()) == 2
        browser.close()


@pytest.mark.parametrize("field, other", [
    ("amount", 0.01), ("holder", "Wrong holder"), ("account", "BANK-00000"),
    ("reference", "CM000869"), ("decision", "denied"), ("claim", "CM000869"),
])
def test_final_submit_checks_approved_values_against_fresh_desk_data(worker, field, other):
    _, payments = worker
    view = payments.api_claim("CM008679")
    assert replay.verify_claim(view, "CM008679", ACTIONS)
    actions = deepcopy(ACTIONS)
    actions[2]["expected"] = {field: other}
    with pytest.raises(screen.Stopped):
        replay.verify_claim(view, "CM008679", actions)
    assert payments.api_log() == []
