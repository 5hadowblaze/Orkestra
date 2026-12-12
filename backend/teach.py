"""Turn a walkthrough into approved steps, including optional fal transcription."""
import base64
import json
import os
import tempfile
import urllib.request
from pathlib import Path

from fastapi import APIRouter

from .runtime import ROOT, flow, _key

router = APIRouter(tags=["teach"])

_ear = None


def _fal(wav_b64: str) -> str | None:
    """Speech to text on fal (Whisper). Returns None when fal is not available, and the caller uses its own model."""
    from orkestra.reader import secret
    key = secret("FAL_KEY")
    if not key:
        return None
    try:
        req = urllib.request.Request("https://fal.run/fal-ai/wizper", data=json.dumps({"audio_url": "data:audio/wav;base64," + wav_b64}).encode(),
                                     headers={"Authorization": "Key " + key, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=90) as resp:
            return (json.load(resp).get("text") or "").strip() or None
    except Exception:  # noqa: BLE001
        return None


def transcribe(wav_b64: str) -> tuple[str, str | None]:
    """Try fal when configured, then fall back to local Whisper."""
    global _ear
    heard = _fal(wav_b64)
    if heard:
        return heard, "fal"
    try:
        from faster_whisper import WhisperModel
        if _ear is None:
            _ear = WhisperModel(os.environ.get("ORKESTRA_EAR", "base.en"), device="cpu", compute_type="int8")
        import io, wave
        import numpy as np
        with wave.open(io.BytesIO(base64.b64decode(wav_b64))) as w:   # the browser sends 16 kHz mono 16-bit
            sound = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        parts, _ = _ear.transcribe(sound, vad_filter=True, beam_size=1)
        return " ".join(p.text.strip() for p in parts).strip(), "local Whisper"
    except Exception:  # noqa: BLE001  no voice is better than no recording
        return "", None


@router.post("/api/recording")
def api_recording(body: dict):
    """Frames from the browser's screen recording (JPEG data URLs). The watcher turns them into steps."""
    frames = [f for f in body.get("frames", []) if isinstance(f, str) and f.startswith("data:image/jpeg;base64,")][:14]
    if not frames:
        return {"ok": False, "error": "No frames arrived. Record again, or use the saved recording."}
    if not _key():
        return {"ok": False, "error": "The vision model has no key on this server yet, so I cannot watch a new recording. "
                                      "Use the saved recording for now."}
    folder = Path(tempfile.mkdtemp(prefix="recording-"))
    for i, f in enumerate(frames):
        (folder / f"frame_{i:02d}.jpg").write_bytes(base64.b64decode(f.split(",", 1)[1]))
    try:
        os.environ.setdefault("FEATHERLESS_API_KEY", _key())
        from orkestra.watcher import watch
        narration = str(body.get("narration") or "")[:3000]
        provider = "supplied transcript" if narration.strip() else None
        if not narration.strip() and body.get("audio"):
            narration, provider = transcribe(str(body["audio"]))
            narration = narration[:3000]
            if not narration.strip():
                provider = None
        learned = watch(str(folder), narration=narration)
        learned["narration"] = narration
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"The watcher could not read the recording ({str(exc)[:120]}). Use the saved recording."}
    learned["source"] = f"your recording, {len(frames)} screens" + (" and what you said" if narration.strip() else "")
    learned["transcribed_by"] = provider
    if provider and provider != "supplied transcript":
        learned["source"] += f" (voice turned into text by {provider})"
    flow.update(learned=learned, confirmed=False, question=None, answer=None)
    return {"ok": True, "learned": learned}


@router.post("/api/saved-recording")
def api_saved_recording():
    learned = json.loads((ROOT / "procedures" / "learned_pay_claim.json").read_text())
    learned["source"] = "a recording saved earlier"
    flow.update(learned=learned, confirmed=False, question=None, answer=None)
    return {"ok": True, "learned": learned}


@router.post("/api/confirm-steps")
def api_confirm_steps(body: dict):
    """The expert approves (and may correct) the steps before any agent builds on them."""
    steps = [str(s).strip() for s in body.get("steps", []) if str(s).strip()][:20]
    if not flow["learned"] and isinstance(body.get("learned"), dict):
        flow["learned"] = body["learned"]            # the server restarted since the recording: take it back from the page
    if not steps or not flow["learned"]:
        return {"ok": False, "error": "There are no steps to approve yet."}
    flow["learned"]["steps"] = steps
    flow.update(confirmed=True, question=None, answer=None)
    return {"ok": True, "steps": steps}
