"""Agent decision only. The backend owns all payment actions."""
import os

WORKER = ("You are a worker doing a job exactly as an expert taught you. You are given the steps the expert took, any rules "
          "the expert said aloud, and what one case shows on its screens. Decide what the expert would do with this case: "
          "pay it, or send it back. Use only what the expert showed or said. If nothing the expert showed or said gives a "
          "reason to stop, pay. Reply as JSON: {\"action\": \"pay\" or \"send_back\", \"reason\": one short plain sentence "
          "naming what you saw on the screens}.")


def decide(view: dict, learned: dict, key: str | None) -> dict:
    """The worker agent reads the claim's screens and decides as the expert would. Unavailable or ambiguous decisions go to a person."""
    if not key:
        return {"action": "send_back", "reason": "No worker model available. Human review required."}
    try:
        os.environ.setdefault("FEATHERLESS_API_KEY", key)
        from orkestra.model import LiveModel
        out = LiveModel(model=os.getenv("ORKESTRA_WORKER_MODEL", "deepseek-ai/DeepSeek-V4.1-Flash")).ask(
            "worker", WORKER, {"steps_the_expert_took": learned.get("steps", []), "rules_the_expert_said": learned.get("rules_said", []),
                               "this_case": view})
        action = "pay" if str(out.get("action", "")).strip().lower() == "pay" else "send_back"
        return {"action": action, "reason": str(out.get("reason", ""))[:160]}
    except Exception as exc:  # noqa: BLE001  an unsure worker never pays: it hands the case to a person
        return {"action": "send_back", "reason": f"The worker could not decide ({str(exc)[:60]}), so a person should look."}
