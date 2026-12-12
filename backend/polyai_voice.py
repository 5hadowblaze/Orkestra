"""One short Dialog-RSN-1 turn. Send only the fixed demo rule and aggregate counts."""
import base64
import io
import json
import os
import re
import time
import wave

from . import runtime
from .polyai_config import REGIONS


def available():
    key = os.getenv("POLY_API_KEY", "")
    return (runtime.PRIVATE and not runtime.PREVIEW and os.getenv("POLY_REGION") in REGIONS
            and os.getenv("POLY_CALLS_ENABLED", "") in ("", "0")
            and key.lower() != "missing" and bool(re.fullmatch(r"[!-~]+", key)))


def script(entries):
    review = "Should we pause approved payments for human review while an investigation is open?"
    test = next((e for e in reversed(entries) if e.get("kind") == "backtest"), {})
    caught, flagged, wrong = (test.get(k) for k in ("stopped", "flagged", "wrongly_blocked"))
    if all(type(n) is int and 0 <= n < 10**9 for n in (caught, flagged, wrong)) and caught <= flagged:
        review += (f" Our test would have held {caught} of {flagged} flagged payments "
                   f"and {wrong} unflagged payments.")
    return review + " Please decide on screen."


def _receive(ws, deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError
    ws.settimeout(min(8, remaining))
    event = json.loads(ws.recv())
    if event["type"] == "error":
        raise ValueError("Voice request failed")
    return event


def _words(text):
    return re.findall(r"[a-z]+|[0-9]+", text.lower().replace(",", ""))


def _turn(ws, text):
    deadline = time.monotonic() + 30
    if _receive(ws, deadline)["type"] != "session.created":
        raise ValueError("No session")
    ws.send(json.dumps({"type": "session.update", "session": {
        "instructions": "You are a voice narrator. When prompted, say ONLY these exact words, "
                        "including the question, without answering it: " + text}}))
    if _receive(ws, deadline)["type"] != "session.updated":
        raise ValueError("No voice session")
    ws.send(json.dumps({"type": "conversation.item.create", "item": {
        "type": "message", "role": "user", "content": [{"type": "input_text", "text": "Read your prepared lines now."}]}}))
    ws.send(json.dumps({"type": "response.create"}))
    pcm = bytearray()
    transcript = []
    for _ in range(2000):
        event = _receive(ws, deadline)
        if event["type"] == "response.output_audio.delta":
            pcm.extend(base64.b64decode(event["delta"], validate=True))
            if len(pcm) > 24 * 48000:
                raise ValueError("Speech too long")
        elif event["type"] == "response.output_audio_transcript.delta":
            transcript.append(event["delta"])
        elif event["type"] == "response.done":
            if _words("".join(transcript)) != _words(text):
                raise ValueError("Unexpected spoken script")
            if event["response"]["status"] != "completed" or len(pcm) % 2 or not any(pcm):
                raise ValueError("Incomplete speech")
            output = io.BytesIO()
            with wave.open(output, "wb") as wav:
                wav.setparams((1, 2, 24000, 0, "NONE", "NONE"))
                wav.writeframes(pcm)
            return output.getvalue()
    raise ValueError("Incomplete response")


def speak(text):
    import websocket

    if not available():
        raise ValueError("Voice unavailable")
    region = os.environ["POLY_REGION"]
    ws = websocket.create_connection(f"wss://api.{region}.poly.ai/v1/realtime",
                                     header={"X-API-KEY": os.environ["POLY_API_KEY"]},
                                     timeout=8, redirect_limit=0, suppress_origin=True)
    try:
        return _turn(ws, text)
    finally:
        ws.close(timeout=1)
