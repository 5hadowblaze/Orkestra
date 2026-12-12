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
    monkeypatch.setattr(reg.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("1.1.1.1", 443))])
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
    responses.extend([search("https://handbook.fca.org.uk.local/handbook/icobs8",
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


@pytest.mark.parametrize("url, official, quote", [
    ("https://journal.example.com/claims-guide", reg.FCA, RULE),
    ("https://law.example.org/cases?section=13A", reg.ACT, SECTION),
])
def test_public_search_and_verified_copy(demo, url, official, quote):
    app, requests, responses, _ = demo
    responses.extend([search(url + "#section", url), page(url, "<p>" + quote + "</p>"),
                      page(official, quote)])
    result = app.post(PATH, json=GB).json()
    assert "includeDomains" not in json.loads(requests[0].content)
    assert [json.loads(r.content)["url"] for r in requests[1:]] == [url, official]
    assert result["status"] == "found"
    primary, copy = result["sources"]
    assert primary["url"] == official and copy["url"] == url
    assert primary["provenance"] == "official" and copy["provenance"] == "secondary"
    assert copy["title"].startswith("Copy of ")
    assert primary["quote"] == copy["quote"] == quote


def test_changed_exception_does_not_qualify_as_copy(demo):
    app, _, responses, _ = demo
    url = "https://example.com/guide"
    responses.extend([search(url), page(url, RULE.replace(" unless an exception applies", "")),
                      page(reg.FCA, RULE)])
    result = app.post(PATH, json=GB).json()
    assert [s["url"] for s in result["sources"]] == [reg.FCA]
    assert result["sources"][0]["quote"] == RULE


def test_no_scrapes_for_local_or_unsafe_urls(demo):
    app, requests, responses, _ = demo
    responses.append(search("https://127.0.0.1/", "https://[::1]/", "https://localhost/",
                            "https://foo.internal/", "https://example.com:8080/",
                            "https://user@example.com/", "http://example.com/", "file:///tmp/example"))
    assert app.post(PATH, json=GB).json() == {"status": "none", "sources": []}
    assert len(requests) == 1


def test_outside_host_cannot_supply_redirect_or_search_snippet(demo):
    app, _, responses, _ = demo
    url = "https://example.org/guide"
    responses.extend([search(url), page(url, "No provision here."),
                      search(url), page(url, RULE, url=reg.FCA)])
    assert app.post(PATH, json=GB).json() == {"status": "none", "sources": []}
    assert app.post(PATH, json=GB).json() == {"status": "unavailable", "sources": []}


@pytest.mark.parametrize("address", ["127.0.0.1", "10.3.2.1", "169.254.169.254", "::1", "fd00::1"])
def test_no_scrape_for_mixed_dns_answers(demo, monkeypatch, address):
    app, requests, responses, _ = demo
    answers = [(0, 0, 0, "", (ip, 443)) for ip in ("1.1.1.1", address)]
    monkeypatch.setattr(reg.socket, "getaddrinfo", lambda *a, **kw: answers)
    responses.append(search("https://journal.example.org/guide"))
    assert app.post(PATH, json=GB).json() == {"status": "none", "sources": []}
    assert len(requests) == 1
