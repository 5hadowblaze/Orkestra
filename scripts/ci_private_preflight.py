"""Check the actual Modal ASGI factories in process, without any deployment credentials."""
from importlib import import_module
import os
from pathlib import Path
import secrets
from unittest.mock import patch

from fastapi.testclient import TestClient

from .ci_deploy_private import SERVICES, check_access


def main():
    if not Path("backend/demo_auth.py").is_file():
        raise SystemExit("Private demo authentication is missing")
    password = secrets.token_urlsafe(32)
    os.environ.update(ORKESTRA_PRIVATE="1", ORKESTRA_PREVIEW="0", DEMO_PASSWORD=password,
                      DESK_URL="https://offline--harbourline-payments.modal.run",
                      FEATHERLESS_API_KEY=secrets.token_urlsafe(32))
    for module, function, label in SERVICES:
        service = import_module(module)
        # Prevent the graph warm-up thread when importing backend.server.
        with patch("threading.Thread.start"):
            app = getattr(service, function).local()
        with TestClient(app, follow_redirects=False) as client:
            check_access(client, label, password)
        print(f"Verified {label} locally")


if __name__ == "__main__":
    main()
