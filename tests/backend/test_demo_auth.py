"""Exercise the deployed access boundary without Modal, network calls or real keys."""
from io import BytesIO
import secrets

import pytest
from fastapi.testclient import TestClient

from backend.demo_auth import desk_credentials, private_demo


@pytest.fixture
def key(monkeypatch):
    value = secrets.token_urlsafe(32)
    monkeypatch.setenv("DEMO_PASSWORD", value)
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    return value


def test_no_unprotected_fallback(monkeypatch):
    for value in ("", "missing", "a" * 22 + "\n"):
        monkeypatch.setenv("DEMO_PASSWORD", value)
        with pytest.raises(RuntimeError, match="DEMO_PASSWORD"):
            private_demo(None)


def test_all_services_require_login(key):
    from backend.docs import docs
    from backend.payments import site
    from backend.server import web
    for service, paths in (
        (web, ["/", "/assets/app.js", "/api/status", "/docs", "/openapi.json"]),
        (site, ["/", "/api/queue"]),
        (docs, ["/", "/d/claims-and-payments-handbook"]),
    ):
        with TestClient(private_demo(service), base_url="https://demo.test") as client:
            for path in paths:
                response = client.get(path)
                assert response.status_code == 401
                assert response.headers["www-authenticate"].startswith("Basic ")
                assert client.get(path, auth=("demo", "invalid")).status_code == 401
                assert client.get(path, headers={"Authorization": "Bearer wrong"}).status_code == 401
                for response in (client.get(path, auth=("demo", key)),
                                 client.get(path, headers={"Authorization": "Bearer " + key})):
                    assert response.status_code == 200
                    assert response.headers["cache-control"] == "no-store"
                    assert key not in response.text


def test_write_access(key):
    from backend.payments import site
    with TestClient(private_demo(site), base_url="https://demo.test") as client:
        assert client.post("/api/reset").status_code == 401
        for headers in ({"Origin": "https://other.test"}, {"Sec-Fetch-Site": "cross-site"}):
            assert client.post("/api/reset", auth=("demo", key), headers=headers).status_code == 403
        assert client.post("/api/reset", auth=("demo", key), headers={"Origin": "https://demo.test"}).json()["ok"]


@pytest.mark.parametrize("domain", ["modal.run", "us-east.modal.run"])
def test_desk_access_is_scoped(key, monkeypatch, domain):
    from backend import runtime
    origin = f"https://team--harbourline-payments.{domain}"
    monkeypatch.setattr(runtime, "PRIVATE", True)
    monkeypatch.setattr(runtime, "DESK_URL", origin)
    for wrong in ("http://team--harbourline-payments.modal.run", "https://team.modal.run.example.org",
                  "https://other.modal.run", "https://a@team.modal.run",
                  origin + ".example.org", origin + "/extra", origin + "@example.org",
                  "https://team--harbourline-payments.untrusted.modal.run"):
        with pytest.raises(RuntimeError):
            desk_credentials(wrong)
    assert desk_credentials(origin) == {"origin": origin, "username": "demo", "password": key}

    def verify(self, req, timeout):
        assert req.full_url == origin + "/api/queue"
        assert req.get_header("Authorization") == "Bearer " + key
        assert "Authorization" not in req.headers
        assert any(isinstance(h, runtime.NoRedirect) and h.redirect_request() is None for h in self.handlers)
        return BytesIO(b"[]")

    monkeypatch.setattr(runtime.urllib.request.OpenerDirector, "open", verify)
    assert runtime.desk("/api/queue") == []


@pytest.mark.parametrize("domain", ["modal.run", "us-east.modal.run"])
def test_bundled_handbook_never_sends_credentials(key, monkeypatch, domain):
    from orkestra import reader
    monkeypatch.setenv("ORKESTRA_PRIVATE", "1")
    monkeypatch.setenv("DESK_URL", f"https://team--harbourline-payments.{domain}")
    monkeypatch.setattr(reader, "secret", lambda *_: pytest.fail("unexpected provider lookup"))
    for path in ("/", "/d/claims-and-payments-handbook", "/d/claims-and-payments-handbook#rules"):
        text, via = reader.fetch(f"https://team--harbourline-docs.{domain}" + path)
        assert "Claims and payments handbook" in text and key not in text
        assert via == "the bundled private handbook"
