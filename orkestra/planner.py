"""Translate a confirmed recording into Harbourline desk actions without performing them."""
import re


# The app banner and page title use these names. A job description, transcript,
# editable steps or client-supplied adapter cannot identify a site.
_DESK = r"(?:claims? payments?|payment queue|claims? payment desk)"
_SYSTEM = re.compile(rf"(?:staging )?(?:harbourline mutual(?: {_DESK})?|harbourline {_DESK}|{_DESK} harbourline mutual)")
_READ = r"(?:open|view|review|read|inspect|check|click(?: on)?|select|visit|go to|navigate to|switch to)"
_CLICK = r"(?:click(?: on)?|press|select)"
_QUEUE = r"(?:the )?(?:claims? )?payment queue"
_CLAIM = r"(?:(?:the |a )?claim|(?:the )?(?:claim(?: number| id)? )?#?cm[0-9]{6})"
_TAB = r"(?:the )?(?:claim(?:'s)? )?(summary|decision|policy|documents|bank account)(?: tab| details| page)?"
_CONFIRM = (r"(?:check|tick|select|click|mark) (?:the )?(?:checkbox (?:to confirm |for )?)?"
            r"(?:i have checked the decision and the bank account|(?:that )?(?:the )?decision and "
            r"(?:the )?bank account (?:checkbox|have been checked)|confirmation checkbox)")
_REFERENCE = (r"(?:(?:enter|type|fill in) (?:the )?(?:payment )?reference|"
              r"(?:enter|type|use) (?:the )?(?:claim (?:number|id)|cm[0-9]{6}) "
              r"(?:as|in|into) (?:the )?payment reference(?: field)?)")


def harbourline_target(learned) -> bool:
    """Recognise only the server's original Watcher system field, unchanged by edits."""
    if not isinstance(learned, dict) or learned.get("origin") not in ("recording", "upload"):
        return False
    system = learned.get("system")
    if not isinstance(system, str) or len(system) > 120 or not system.isprintable():
        return False
    name = re.sub(r"[ ·:|–—()-]+", " ", system.lower()).strip()
    return bool(_SYSTEM.fullmatch(name))


def _action(text):
    """Match the entire instruction, never a button name embedded in prose."""
    if not isinstance(text, str) or len(text) > 400 or not text.isprintable():
        return None
    text = " ".join(text.strip().removesuffix(".").lower().split())
    text = text.translate(str.maketrans("‘’“”", "''\"\""))
    text = re.sub(r"""(["'])([a-z0-9 ]+)\1""", r"\2", text)
    if re.fullmatch(rf"(?:{_READ}|return to|go back to) {_QUEUE}", text):
        return "queue"
    if re.fullmatch(rf"(?:open|select|click(?: on)?|choose|view) {_CLAIM}(?: from {_QUEUE})?", text):
        return "open_claim"
    if m := re.fullmatch(rf"{_READ} {_TAB}", text):
        return "bank" if m[1] == "bank account" else m[1]
    if re.fullmatch(rf"(?:{_READ} (?:the )?decision(?: tab)? and )?(?:confirm|verify|check|see) (?:that )?"
                    r"(?:the claim|the decision|it) is (?:approved|denied|under review)", text):
        return "decision"
    if re.fullmatch(_REFERENCE, text):
        return "reference"
    if re.fullmatch(_CONFIRM, text):
        return "confirm"
    if re.fullmatch(rf"(?:{_CLICK} (?:the )?)?issue payment(?: button)?", text):
        return "pay"
    if re.fullmatch(rf"(?:{_CLICK} (?:the )?)?send back to (?:the )?claims team(?: button)?", text):
        return "send_back"
    return None


def _pause(reason):
    return {"eligible": False, "actions": [], "reason": reason}


def harbourline_plan(learned) -> dict:
    """Map selected rows in order, retaining indices into the approved text.

    This does not authorise a payment. Work must bind the current claim, check
    its decision, resolve any values from the indexed step and honour the gate.
    """
    if not harbourline_target(learned):
        return _pause("The recording does not identify the Harbourline claims desk.")
    steps = learned.get("steps")
    if not isinstance(steps, list) or not steps:
        return _pause("Select the claim steps in the order you want to run them.")
    actions = []
    seen = set()
    for index, text in enumerate(steps):
        action = _action(text)
        if action is None:
            return _pause(f"Step {index + 1} needs a single supported desk action.")
        if action in ("open_claim", "queue"):
            seen.clear()
        elif "open_claim" not in seen or seen.intersection(("pay", "send_back")):
            return _pause(f"Open a claim before step {index + 1}.")
        if action in ("confirm", "pay") and not {"decision", "bank"} <= seen:
            return _pause(f"Check the decision and bank account before step {index + 1}.")
        if action == "pay" and "confirm" not in seen:
            return _pause(f"Include the desk confirmation checkbox before step {index + 1}.")
        if action == "send_back" and "decision" not in seen:
            return _pause(f"Check the decision before step {index + 1}.")
        actions.append({"index": index, "action": action})
        seen.add(action)
    if not any(item["action"] in ("pay", "send_back") for item in actions):
        return _pause("The selected steps do not include a payment or return action.")
    return {"eligible": True, "actions": actions, "reason": ""}
