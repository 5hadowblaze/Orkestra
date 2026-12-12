"""All provider requests use an in-memory transport, even with local secrets."""
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from orkestra import regulations as reg

PATH = "/api/regulations"
GB = {"jurisdiction": "GB"}
RULE = ("An insurer must: (1) handle claims promptly and fairly; "
        "(2) give guidance unless an exception applies; (3) explain decisions; and "
        "(4) settle claims promptly once settlement terms are agreed.")
SECTION = ("(1) It is an implied term of every contract of insurance in this example. "
           "(2) Allow time to investigate and assess the claim. (3) Consider the facts. "
           "(4) Check reasonable grounds for disputing the claim. (5) Remedies (or otherwise).")


@pytest.fixture
def demo(monkeypatch):
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    from backend import runtime
    from backend.server import web
    monkeypatch.setattr(runtime, "PREVIEW", False)
    monkeypatch.setattr(reg, "secret", lambda name: "test-only")
    requests, responses = [], []

    def respond(request):
        requests.append(request)
        assert request.method == "POST"
        assert request.headers["authorization"] == "Bearer test-only"
        assert str(request.url) in (reg.SEARCH, reg.SCRAPE)
        return responses.pop(0)

    client = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda **kw: client(transport=httpx.MockTransport(respond), **kw))
    with TestClient(web) as app:
        yield app, requests, responses, runtime


def search(*urls):
    hits = [{"url": url, "description": RULE} for url in urls]
    return httpx.Response(200, json={"success": True, "data": {"web": hits}})


def page(target, text, **overrides):
    meta = {"sourceURL": target, "url": target, "statusCode": 200} | overrides
    return httpx.Response(200, json={"success": True, "data": {"metadata": meta, "html": text}})


def test_no_requests_without_explicit_scope_and_key(demo, monkeypatch):
    app, requests, _, runtime = demo
    assert app.post(PATH, json={}).json()["status"] == "needs_jurisdiction"
    assert app.post(PATH, json={"jurisdiction": "US"}).json()["status"] == "unsupported"
    for field in ("url", "query", "claim"):
        assert app.post(PATH, json=GB | {field: "ignored"}).status_code == 422
    assert app.post(PATH + "?url=ignored", json=GB).json()["status"] == "unsupported"
    monkeypatch.setattr(runtime, "PREVIEW", True)
    assert app.post(PATH, json=GB).json() == {"status": "preview", "sources": []}
    monkeypatch.setattr(runtime, "PREVIEW", False)
    monkeypatch.setattr(reg, "secret", lambda name: None)
    assert app.post(PATH, json=GB).json()["status"] == "unavailable"
    assert not requests


def test_whole_provisions_from_verified_pages(demo):
    app, requests, responses, runtime = demo
    before = repr((runtime.flow, runtime.board))
    responses.extend([search(reg.FCA + "?timeline=true", reg.FCA, reg.ACT),
                      page(reg.FCA, "<p>" + RULE + "</p>"), page(reg.ACT, SECTION)])
    result = app.post(PATH, json=GB).json()
    assert result["status"] == "found"
    assert [s["quote"] for s in result["sources"]] == [RULE, SECTION]
    assert all(s["title"] and s["date"] == "" for s in result["sources"])
    assert json.loads(requests[0].content)["query"] == reg.QUERY
    assert [json.loads(r.content)["url"] for r in requests[1:]] == [reg.FCA, reg.ACT]
    assert repr((runtime.flow, runtime.board)) == before


def test_untrusted_hits_and_incomplete_text(demo):
    app, requests, responses, _ = demo
    responses.extend([search("https://handbook.fca.org.uk.fake/handbook/icobs8",
                             "https://user@handbook.fca.org.uk/handbook/icobs8",
                             reg.ACT.replace("https:", "http:"), reg.FCA),
                      page(reg.FCA, RULE.split("unless")[0])])
    assert app.post(PATH, json=GB).json() == {"status": "none", "sources": []}
    assert len(requests) == 2


@pytest.mark.parametrize("reply", [
    httpx.Response(302, headers={"location": "https://other.invalid/"}),
    httpx.Response(429), httpx.Response(200, json={"success": False}),
    page(reg.FCA, RULE, sourceURL="https://other.invalid/"),
    page(reg.FCA, RULE, statusCode=301),
    page(reg.FCA, RULE, url="https://other.invalid/"),
    page(reg.FCA, RULE, url=None),
])
def test_failed_or_redirected_page(demo, reply):
    app, requests, responses, _ = demo
    responses.extend([search(reg.FCA), reply])
    assert app.post(PATH, json=GB).json() == {"status": "unavailable", "sources": []}
    assert len(requests) == 2
