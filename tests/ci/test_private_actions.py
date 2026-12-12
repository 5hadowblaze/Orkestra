"""Exercise the deployment boundary without credentials, network, or the Modal SDK."""
import os
import secrets
from unittest.mock import Mock, patch

import httpx
import pytest

from scripts import ci_deploy_private as deploy


@pytest.fixture
def environment():
    values = {name: secrets.token_urlsafe(24) for name in
              ("MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET", "DEMO_PASSWORD", "FEATHERLESS_API_KEY")}
    with patch.dict(os.environ, values, clear=True):
        yield


@pytest.mark.parametrize("name", ["MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET", "DEMO_PASSWORD",
                                  "FEATHERLESS_API_KEY"])
@pytest.mark.parametrize("invalid", ["", "missing", " "])
def test_required_secrets_fail_closed(environment, name, invalid):
    os.environ[name] = invalid
    with pytest.raises(SystemExit, match=name):
        deploy.runtime_keys()


def test_short_password_fails_closed(environment):
    os.environ["DEMO_PASSWORD"] = secrets.token_hex(8)
    with pytest.raises(SystemExit, match="DEMO_PASSWORD"):
        deploy.runtime_keys()


def test_invalid_optional_key_fails_closed(environment):
    os.environ["POLY_API_KEY"] = "missing"
    with pytest.raises(SystemExit, match="POLY_API_KEY"):
        deploy.runtime_keys()


@pytest.mark.parametrize("url", [
    None, "http://team--orkestra.modal.run", "https://team--orkestra.modal.run.invalid",
    "https://team--orkestra.modal.run@elsewhere.invalid", "https://team--orkestra.modal.run/app",
    "https://other--orkestra.modal.run", "https://team--orkestra-dev.modal.run",
])
def test_reject_unexpected_origins(url):
    with pytest.raises(SystemExit):
        deploy.modal_origin(url, "orkestra", "team")


@pytest.mark.parametrize("anonymous", [200, 302, 401, 503])
def test_reject_public_or_redirected_services(anonymous):
    def respond(request):
        seen.append("authorization" in request.headers)
        return httpx.Response(302 if seen[-1] else anonymous,
                              headers={"Location": "https://elsewhere.invalid/"})

    seen = []
    with httpx.Client(base_url="https://offline.invalid", transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(SystemExit):
            deploy.check_access(client, deploy.DESK, secrets.token_urlsafe())
    assert seen == ([False, True] if anonymous == 401 else [False])


@pytest.mark.parametrize("existing", [False, True])
@pytest.mark.parametrize("with_poly", [False, True])
def test_publish_only_uses_fresh_desk_metadata(environment, existing, with_poly):
    os.environ["GITHUB_SHA"] = "a" * 40
    os.environ["DESK_URL"] = "https://legacy.invalid"
    modal = Mock()
    modal.exception.AlreadyExistsError = FileExistsError
    if existing:
        modal.Secret.objects.create.side_effect = FileExistsError
    poly = secrets.token_urlsafe(24) if with_poly else ""
    if with_poly:
        os.environ["POLY_API_KEY"] = poly
    keys = deploy.runtime_keys()
    assert set(keys) == {"DEMO_PASSWORD", "FEATHERLESS_API_KEY", "FIRECRAWL_API_KEY", "FAL_KEY", "POLY_API_KEY"}
    assert keys["POLY_API_KEY"] == poly
    assert "POLY_API_KEY" not in os.environ
    assert not keys["FIRECRAWL_API_KEY"] and not keys["FAL_KEY"]
    desk = "https://team--harbourline-payments.modal.run"
    calls = []

    def load(module):
        _, function, label = next(item for item in deploy.SERVICES if item[0] == module)
        if label == "orkestra":
            assert os.environ["DESK_URL"] == desk
        service = Mock()
        service.app.deploy.side_effect = lambda **kwargs: calls.append(label)
        getattr(service, function).get_web_url.return_value = f"https://team--{label}.modal.run/"
        return service

    def respond(request):
        assert request.method == "GET" and request.url.host == f"team--{calls[-1]}.modal.run"
        if "authorization" not in request.headers:
            return httpx.Response(401)
        assert request.headers["authorization"] == "Bearer " + keys["DEMO_PASSWORD"]
        return httpx.Response(200, json={"desk": desk, "model": "live", "db": "starting"})

    client = httpx.Client

    def offline(**kwargs):
        assert kwargs["trust_env"] is False and kwargs["follow_redirects"] is False
        return client(transport=httpx.MockTransport(respond), **kwargs)

    with patch.object(deploy, "import_module", load), patch.object(httpx, "Client", offline):
        deploy.publish(modal, keys)
    assert calls == [deploy.DESK, deploy.DOCS, "orkestra"]
    modal.Secret.objects.create.assert_called_once_with("orkestra-keys", keys)
    if existing:
        modal.Secret.from_name.assert_called_once_with("orkestra-keys")
        modal.Secret.from_name.return_value.update.assert_called_once_with(keys)
