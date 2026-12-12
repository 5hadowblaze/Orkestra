"""Optional private-demo question delivery. A phone call never changes the rule."""
import json
import os
import re
import urllib.request

from . import runtime

FALLBACK = "PolyAI could not confirm the call. Decide on screen. No retry will be made."


def configured():
    if runtime.PREVIEW or not runtime.PRIVATE or os.getenv("POLY_CALLS_ENABLED") != "1":
        return False
    key = os.getenv("POLY_API_KEY", "")
    return bool(key and key.lower() != "missing" and re.fullmatch(r"[!-~]+", key)
                and os.getenv("POLY_REGION") in {"studio", "us", "uk", "eu"}
                and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", os.getenv("POLY_AGENT_ID", ""))
                and os.getenv("POLY_ENVIRONMENT") in {"sandbox", "pre-release", "live"}
                and re.fullmatch(r"\+[1-9][0-9]{7,14}", os.getenv("POLY_DEMO_NUMBER", "")))


def request_call(run, question):
    """Submit once to the configured agent and recipient. No callbacks or automatic retries."""
    if not configured():
        return False
    try:
        region, agent = os.environ["POLY_REGION"], os.environ["POLY_AGENT_ID"]
        url = f"https://api.{region}.poly.ai/v1/agents/{agent}/telephony/outbound-calls"
        payload = {
            "environment": os.environ["POLY_ENVIRONMENT"],
            "toNumber": os.environ["POLY_DEMO_NUMBER"],
            "metadata": {"orkestra_run": str(run), "orkestra_question": " ".join(question.split())[:1500]},
        }
        req = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                     headers={"Content-Type": "application/json"})
        req.add_unredirected_header("X-API-KEY", os.environ["POLY_API_KEY"])
        with urllib.request.build_opener(runtime.NoRedirect()).open(req, timeout=8) as response:
            result = json.loads(response.read(16384))
            return (response.status == 200 and result.get("status") == "QUEUED"
                    and str(result.get("callSid", "")).startswith("OUT-"))
    except Exception:
        # An ambiguous timeout can mean that a call was placed. Never echo provider data.
        return False
