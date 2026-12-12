"""Separate, authenticated branch deployment. Never update the release apps or their secrets."""
import os

import modal

from backend.modal_hosts import POLY_DESK, modal_workspace

app = modal.App("orkestra-poly-test")
desk_url = os.environ["DESK_URL"].rstrip("/")
workspace = modal_workspace(desk_url, POLY_DESK)
if not workspace:
    raise ValueError("The test app needs its own PolyAI test desk")

from deploy.modal_app import image  # Reuse the release dependencies and this checkout's sources.

desk_image = (modal.Image.debian_slim(python_version="3.12")
              .pip_install("fastapi[standard]", "python-multipart")
              .env({"DESK_URL": desk_url})
              .add_local_dir("backend", "/root/backend"))


@app.function(image=desk_image, secrets=[modal.Secret.from_name("orkestra-demo-auth")],
              max_containers=1, scaledown_window=300)
@modal.concurrent(max_inputs=50)
@modal.asgi_app(label=POLY_DESK)
def payments():
    from backend.demo_auth import private_demo
    from backend.payments import site
    return private_demo(site)


@app.function(image=image, secrets=[modal.Secret.from_name("orkestra-keys")],
              max_containers=1, scaledown_window=300, timeout=900, memory=4096, cpu=2)
@modal.concurrent(max_inputs=50)
@modal.asgi_app(label="orkestra-poly-test")
def poly_test():
    # The existing team workspace uses studio.poly.ai. Never dial a phone on this deployment.
    os.environ.update(ORKESTRA_POLY_TEST_WORKSPACE=workspace, POLY_REGION="studio", POLY_CALLS_ENABLED="0")
    from backend.demo_auth import desk_credentials, private_demo
    desk_credentials(desk_url)
    from backend.server import web
    from backend.polyai_sample import router
    web.include_router(router)
    return private_demo(web)
