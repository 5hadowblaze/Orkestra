"""Mock PolyAI at the HTTP boundary. Never dial, even if local credentials exist."""
import json
from io import BytesIO
import secrets
import urllib.request

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def demo(monkeypatch):
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    from backend import runtime, work
    from backend.demo_auth import private_demo
    from backend.server import web
    monkeypatch.setattr(runtime, "PREVIEW", False)
    monkeypatch.setattr(runtime, "PRIVATE", True)
    monkeypatch.setattr(work, "flow", {"question": {"spoken": "Should I hold this claim?", "job": "demo",
                                                   "if_yes": "Hold", "call_token": "current"},
                                      "answer": None, "confirmed": True})
    monkeypatch.setattr(work, "board", {"run": 3, "running": False})
    monkeypatch.setattr(runtime, "desk", lambda *_: pytest.fail("call changed the desk"))
    config = {"POLY_CALLS_ENABLED": "1", "POLY_REGION": "studio", "POLY_AGENT_ID": "PROJECT-demo",
              "POLY_ENVIRONMENT": "sandbox", "POLY_API_KEY": secrets.token_urlsafe(),
              "POLY_DEMO_NUMBER": "+" + "1" * 11, "DEMO_PASSWORD": secrets.token_urlsafe()}
    for name, value in config.items():
        monkeypatch.setenv(name, value)
    requests = []

    def fake_open(self, req, timeout):
        requests.append(req)
        response = BytesIO(b'{"callSid":"OUT-test","status":"QUEUED"}')
        response.status = 200
        return response

    monkeypatch.setattr(urllib.request.OpenerDirector, "open", fake_open)
    with TestClient(private_demo(web), base_url="https://demo.test") as app:
        app.headers["Authorization"] = "Bearer " + config["DEMO_PASSWORD"]
        yield app, config, requests, work


BODY = {"run": 3, "consent": True, "call_token": "current"}
PATH = "/api/question/call"


def test_consent_and_once_only(demo):
    app, config, requests, work = demo
    question = app.get("/api/question").json()
    assert question["call_token"] == "current" and not requests
    for invalid in ({"run": 2}, {"run": 3.0}, {"consent": False}, {"consent": 1}, {"call_token": "old"}, {"toNumber": "override"}):
        assert not app.post(PATH, json={**BODY, **invalid}).json()["ok"]
    assert app.post(PATH, json=BODY, headers={"Authorization": ""}).status_code == 401
    assert not requests
    response = app.post(PATH, json=BODY)
    assert response.json()["ok"] and "queued" in response.text
    assert not app.post(PATH, json=BODY).json()["ok"]
    assert app.get("/api/question").json()["call_token"] is None
    assert work.flow["answer"] is None
    req, = requests
    assert req.full_url == "https://api.studio.poly.ai/v1/agents/PROJECT-demo/telephony/outbound-calls"
    assert req.get_header("X-api-key") == config["POLY_API_KEY"]
    assert "X-api-key" not in req.headers
    assert json.loads(req.data) == {"environment": "sandbox", "toNumber": config["POLY_DEMO_NUMBER"],
                                    "metadata": {"orkestra_question": question["question"], "orkestra_run": "3"}}
    for name in ("POLY_API_KEY", "POLY_DEMO_NUMBER", "DEMO_PASSWORD"):
        assert config[name] not in response.text + str(question)


@pytest.mark.parametrize("setting,value", [("POLY_CALLS_ENABLED", "0"), ("POLY_API_KEY", ""),
                                           ("POLY_REGION", "studio.example.com"), ("POLY_AGENT_ID", "../other"),
                                           ("POLY_DEMO_NUMBER", "bad"), ("POLY_ENVIRONMENT", "")])
def test_missing_or_invalid_config(demo, monkeypatch, setting, value):
    app, _, requests, _ = demo
    monkeypatch.setenv(setting, value)
    assert app.get("/api/question").json()["call_token"] is None
    assert not app.post(PATH, json=BODY).json()["ok"]
    assert not requests


def test_preview_scripted_running_or_answered(demo, monkeypatch):
    from backend import runtime
    app, _, requests, work = demo
    for obj, name, value in [(runtime, "PREVIEW", True), (runtime, "PRIVATE", False),
                             (work.board, "running", True), (work.flow, "answer", {"decision": "no"}),
                             (work.flow["question"], "call_token", None)]:
        with monkeypatch.context() as m:
            if isinstance(obj, dict):
                m.setitem(obj, name, value)
            else:
                m.setattr(obj, name, value)
            assert not app.post(PATH, json=BODY).json()["ok"]
    assert not requests


def test_timeout_redacted_and_not_retried(demo, monkeypatch):
    app, config, requests, work = demo

    def timeout(*args, **kwargs):
        requests.append(1)
        raise TimeoutError(str(config))

    monkeypatch.setattr(urllib.request.OpenerDirector, "open", timeout)
    result = app.post(PATH, json=BODY)
    assert result.json() == {"ok": False, "message": work.polyai.FALLBACK}
    assert not app.post(PATH, json=BODY).json()["ok"]
    assert len(requests) == 1 and work.flow["answer"] is None


def test_plain_uvicorn_cannot_request_calls(demo):
    from backend.server import web
    _, _, requests, _ = demo
    with TestClient(web) as client:
        assert client.get("/api/question").json()["call_token"] is None
        assert not client.post(PATH, json=BODY).json()["ok"]
    assert not requests


@pytest.mark.parametrize("status,raw", [
    (403, b"denied"), (200, b"not JSON"), (200, b'{"status":"QUEUED"}'),
    (200, b'{"status":"FAILED","callSid":"OUT-test"}'), (302, b'{"status":"QUEUED","callSid":"OUT-test"}'),
])
def test_ambiguous_or_failed_response_never_retries(demo, monkeypatch, status, raw):
    app, _, requests, work = demo

    def respond(self, req, timeout):
        requests.append(req)
        response = BytesIO(raw)
        response.status = status
        return response

    monkeypatch.setattr(urllib.request.OpenerDirector, "open", respond)
    assert app.post(PATH, json=BODY).json() == {"ok": False, "message": work.polyai.FALLBACK}
    assert not app.post(PATH, json=BODY).json()["ok"]
    assert len(requests) == 1 and work.flow["answer"] is None


AUDIO = "/api/question/audio"
PLAY = {"run": 3, "consent": True, "audio_token": "current"}


def test_audio_consent_and_scope(demo, monkeypatch):
    app, config, calls, work = demo
    audio_requests = []
    monkeypatch.setattr(work.polyai_voice, "speak", lambda text: audio_requests.append(text) or b"audio")
    assert app.get("/api/question").json()["audio_token"] is None
    assert app.post(AUDIO, json=PLAY).status_code == 409
    monkeypatch.delenv("POLY_CALLS_ENABLED")
    monkeypatch.delenv("POLY_DEMO_NUMBER")
    work.board["entries"] = [{"kind": "backtest", "flagged": 4, "stopped": 3, "wrongly_blocked": 1}]
    question = app.get("/api/question").json()
    assert question["audio_token"] == "current" and question["call_token"] is None
    assert app.post(AUDIO, json=PLAY, headers={"Authorization": ""}).status_code == 401
    assert app.post(AUDIO, json=PLAY, headers={"Origin": "https://other.invalid"}).status_code == 403
    for bad in ({"run": 2}, {"consent": 1}, {"audio_token": "old"}, {"prompt": "custom"}):
        assert app.post(AUDIO, json={**PLAY, **bad}).status_code == 409
    assert not audio_requests
    result = app.post(AUDIO, json=PLAY)
    assert result.content == b"audio" and result.headers["content-type"] == "audio/wav"
    assert result.headers["cache-control"] == "no-store"
    assert app.post(AUDIO, json=PLAY).status_code == 409
    script, = audio_requests
    assert "3 of 4" in script and "1 unflagged" in script
    assert question["question"] not in script and config["POLY_API_KEY"] not in script
    assert not calls and work.flow["answer"] is None


def test_audio_failure_and_late_answer(demo, monkeypatch):
    app, config, calls, work = demo
    monkeypatch.setenv("POLY_CALLS_ENABLED", "0")
    for key, val in (("POLY_REGION", "studio.invalid"), ("POLY_API_KEY", "missing")):
        with monkeypatch.context() as m:
            m.setenv(key, val)
            assert app.get("/api/question").json()["audio_token"] is None
            assert app.post(AUDIO, json=PLAY).status_code == 409
    with monkeypatch.context() as m:
        m.setattr(work.runtime, "PREVIEW", True)
        assert app.post(AUDIO, json=PLAY).status_code == 409

    def fail(text):
        raise TimeoutError(config["POLY_API_KEY"])

    monkeypatch.setattr(work.polyai_voice, "speak", fail)
    result = app.post(AUDIO, json=PLAY)
    assert result.status_code == 502 and not result.content
    assert app.post(AUDIO, json=PLAY).status_code == 409
    work.flow["question"]["call_token"] = "next"

    def late(text):
        work.flow["answer"] = {"decision": "no"}
        return b"stale"

    monkeypatch.setattr(work.polyai_voice, "speak", late)
    assert app.post(AUDIO, json={**PLAY, "audio_token": "next"}).status_code == 409
    assert not calls


def test_dialog_audio_transport(monkeypatch):
    import base64
    import wave
    from unittest.mock import Mock
    from backend import polyai_voice

    text = polyai_voice.script([])
    samples = b"\x80\x01" * 24000
    ws = Mock()

    def turn(*events):
        ws.recv.side_effect = [json.dumps(e) for e in (
            {"type": "session.created"}, {"type": "session.updated"},
            {"type": "response.output_audio_transcript.delta", "delta": text}, *events)]
        return polyai_voice._turn(ws, text)

    done = {"type": "response.done", "response": {"status": "completed"}}
    delta = {"type": "response.output_audio.delta", "delta": base64.b64encode(samples).decode()}
    with wave.open(BytesIO(turn(delta, done))) as wav:
        assert wav.getframerate() == 24000 and wav.getnchannels() == 1 and wav.getsampwidth() == 2
        assert wav.readframes(24000) == samples
    extra = {"type": "response.output_audio_transcript.delta", "delta": "I approved it."}
    for events in ((delta, extra, done), (done,), ({"type": "error"},), (delta, {**done, "response": {"status": "failed"}}),
                   ({**delta, "delta": "not base64"}, done)):
        with pytest.raises(ValueError):
            turn(*events)


def test_isolated_sample_uses_real_voice_handler_without_touching_run(demo, monkeypatch):
    from fastapi import FastAPI
    from backend import polyai_sample
    from backend.demo_auth import private_demo, desk_credentials
    from backend.server import web

    _, config, calls, work = demo
    monkeypatch.setenv("POLY_CALLS_ENABLED", "0")
    monkeypatch.setenv("ORKESTRA_POLY_TEST_WORKSPACE", "test-team")
    desk = "https://test-team--harbourline-poly-test.us-east.modal.run"
    assert desk_credentials(desk)["origin"] == desk
    for invalid in (desk.replace("test-team", "other"), desk.replace("poly-test", "payments")):
        with pytest.raises(RuntimeError):
            desk_credentials(invalid)
    assert all(route.path != "/poly-test" for route in web.routes if hasattr(route, "path"))
    sample = FastAPI()
    sample.include_router(polyai_sample.router)
    spoken = []
    monkeypatch.setattr(polyai_sample, "_clip", None)
    monkeypatch.setattr(polyai_sample, "_retry_at", 0)
    monkeypatch.setattr(work.polyai_voice, "speak", lambda text: spoken.append(text) or b"example")
    with TestClient(private_demo(sample), base_url="https://test.invalid") as client:
        assert client.get("/poly-test").status_code == 401
        client.headers["Authorization"] = "Bearer " + config["DEMO_PASSWORD"]
        html = client.get("/poly-test").text
        assert polyai_sample._token in html and config["POLY_API_KEY"] not in html
        data = dict(run=1, consent=True, audio_token=polyai_sample._token)
        for bad in ({"consent": 1}, {"run": True}, {"audio_token": "old"}, {"text": "custom"}):
            assert client.post("/poly-test/audio", json={**data, **bad}).status_code == 409
        for _ in range(2):
            assert client.post("/poly-test/audio", json=data).content == b"example"
    assert len(spoken) == 1 and "4 of 4" in spoken[0]
    assert not calls and work.flow["question"]["call_token"] == "current"
