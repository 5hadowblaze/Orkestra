"""Model configuration tests with temporary files and no provider traffic."""
from io import BytesIO
import json
import os
import secrets
import urllib.request

import pytest

from orkestra import claim_worker, model, watcher


@pytest.fixture
def isolated(monkeypatch, tmp_path):
    for name in list(os.environ):
        if name.startswith("ORKESTRA_"):
            monkeypatch.delenv(name)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    from backend import runtime
    monkeypatch.setattr(runtime, "PREVIEW", False)
    monkeypatch.setattr(urllib.request, "urlopen", lambda *_a, **_kw: pytest.fail("unexpected network request"))
    return runtime


@pytest.mark.parametrize("url,token", [
    ("", ""), ("", "stub"), ("https://api.invalid/v1", ""), ("https://api.invalid", "missing"),
    ("http://api.invalid", "stub"), ("https://u:p@api.invalid", "stub"), ("https://api.invalid/?x=1", "stub"),
    ("https://api.invalid:bad", "stub"), ("https://[", "stub"),
])
def test_incomplete_configuration_never_contacts_provider(isolated, monkeypatch, url, token):
    monkeypatch.setenv("ORKESTRA_MODEL_URL", url)
    monkeypatch.setenv("ORKESTRA_MODEL_KEY", token)
    assert isolated._key() is None
    with pytest.raises(RuntimeError, match="ORKESTRA_MODEL_URL"):
        model.LiveModel()
    with pytest.raises(RuntimeError, match="ORKESTRA_MODEL_KEY"):
        watcher.look("data:,", "fictional")
    assert claim_worker.decide({}, {}, None)["action"] == "send_back"


def test_unconfigured_app_keeps_queue_untouched(isolated, monkeypatch):
    from backend import server, teach, work
    monkeypatch.setattr(work, "PREVIEW", False)
    monkeypatch.setattr(work, "flow", {"confirmed": True, "answer": {}, "question": {}})
    monkeypatch.setattr(work, "board", {"running": False, "run": 5})
    monkeypatch.setattr(isolated, "desk", lambda *_: pytest.fail("unexpected desk request"))
    assert server.api_status()["model"] == "scripted"
    assert not teach.api_recording({"frames": ["data:image/jpeg;base64,AAAA"]})["ok"]
    assert not work.api_work_screen({"run": 5})["ok"]
    assert not work.api_work_pay({"run": 5, "claim": "sample"})["ok"]


def test_all_roles_share_explicit_connection(isolated, tmp_path, monkeypatch):
    key = secrets.token_urlsafe()
    (tmp_path / "keys.env").write_text(
        'ORKESTRA_MODEL_URL="https://models.invalid/v1/"\nORKESTRA_MODEL_KEY=' + key +
        "\nORKESTRA_MODEL_NAME=general\nORKESTRA_WATCHER_MODEL=vision\nORKESTRA_WORKER_MODEL=worker\n"
        "ORKESTRA_MODELS=first, second\n")
    assert isolated._key() == key
    requests = []

    def receive(req, timeout):
        assert req.full_url == "https://models.invalid/v1/chat/completions"
        assert req.get_header("Authorization") == "Bearer " + key
        assert "Authorization" not in req.headers
        assert key.encode() not in req.data
        requests.append(json.loads(req.data).get("model"))
        content = json.dumps({"steps": [], "action": "send_back", "outcome": "held"})
        return BytesIO(json.dumps({"choices": [{"message": {"content": content}}]}).encode())

    monkeypatch.setattr(urllib.request, "urlopen", receive)
    (tmp_path / "frame.jpg").write_bytes(b"fake")
    assert watcher.watch(str(tmp_path))["watched_by"] == "vision"
    assert watcher.look("data:,", "sample")["outcome"] == "held"
    claim_worker.decide({}, {}, isolated._key())
    model.Ensemble().ask("tester", "", {"seat": 3})
    model.LiveModel().ask("tester", "", {})
    assert requests == ["vision", "vision", "worker", "second", "general"]
    monkeypatch.setenv("ORKESTRA_MODEL_NAME", "")
    monkeypatch.setenv("ORKESTRA_MODELS", "")
    model.Ensemble().seat(4).ask("tester", "", {})
    assert requests[-1] is None
    monkeypatch.setenv("ORKESTRA_MODEL_URL", "")
    assert isolated._key() is None


def test_preview_ignores_provider_settings(isolated, monkeypatch):
    monkeypatch.setenv("ORKESTRA_MODEL_URL", "https://models.invalid/v1")
    monkeypatch.setenv("ORKESTRA_MODEL_KEY", secrets.token_urlsafe())
    monkeypatch.setattr(isolated, "PREVIEW", True)
    assert isolated._key() is None
