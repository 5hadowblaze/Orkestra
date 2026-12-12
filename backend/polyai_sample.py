"""Fixed private voice rehearsal, mounted only by the separate Modal test app."""
import secrets
import threading
import time

from fastapi import APIRouter, Request, Response
from fastapi.responses import HTMLResponse

from . import polyai_voice, runtime

router = APIRouter()
_lock = threading.Lock()
_token = secrets.token_urlsafe(24)
_clip = None
_retry_at = 0.0
_SAMPLE = [{"kind": "backtest", "stopped": 4, "flagged": 4, "wrongly_blocked": 0}]


@router.get("/poly-test", response_class=HTMLResponse)
def sample(request: Request):
    if not getattr(request.state, "demo_authenticated", False):
        return Response(status_code=401)
    page = (runtime.FRONTEND / "poly-test.html").read_text()
    return page.replace("__TOKEN__", _token)


@router.post("/poly-test/audio")
def audio(body: dict, request: Request):
    global _clip, _retry_at
    if (not getattr(request.state, "demo_authenticated", False) or not polyai_voice.available()
            or body != {"run": 1, "consent": True, "audio_token": _token}
            or body["consent"] is not True or type(body["run"]) is not int):
        return Response(status_code=409)
    # Only the immutable example is shared. No actual run or decision enters this cache.
    with _lock:
        if _clip is None:
            if time.monotonic() < _retry_at:
                return Response(status_code=429)
            _retry_at = time.monotonic() + 60
            try:
                _clip = polyai_voice.speak(polyai_voice.script(_SAMPLE))
            except Exception:
                return Response(status_code=502)
        return Response(_clip, media_type="audio/wav", headers={"Cache-Control": "no-store"})
