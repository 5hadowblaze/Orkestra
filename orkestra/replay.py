"""Execute the planner's ordered Harbourline actions, one authorised claim per Work start."""
import re
import time

from .screen import Stopped, _shot


def batches(steps, actions):
    """Keep each submission bound to its own approved claim and step indices."""
    if [row["index"] for row in actions] != list(range(len(steps))):
        raise Stopped("The desk actions no longer match the approved steps.")
    result, pending = [], []
    opened = False
    for row in actions:
        action, index = row["action"], row["index"]
        if action == "queue" and not pending and result:
            result[-1].append(row)
            continue
        if action in ("queue", "open_claim") and opened:
            raise Stopped(f"Finish the previous claim before step {index + 1}.")
        if action == "open_claim":
            opened = True
        if action not in ("queue", "open_claim") and not opened:
            raise Stopped(f"Open a claim before step {index + 1}.")
        pending.append(row)
        if action in ("pay", "send_back"):
            result.append(pending)
            pending, opened = [], False
    if pending or not result:
        raise Stopped("Each approved claim needs its own payment or return action.")
    return result


def assigned_claim(steps, actions, waiting):
    opening = next(row for row in actions if row["action"] == "open_claim")
    named = re.search(r"\bCM[0-9]{6}\b", steps[opening["index"]], re.I)
    claim = named[0].upper() if named else waiting[0]
    if claim not in waiting:
        raise Stopped("The approved claim is not waiting. Check the payment log.")
    for row in actions:
        if row["action"] == "reference":
            text = steps[row["index"]]
            if not re.search(r"\b(?:claim (?:number|id)|" + re.escape(claim) + r")\b", text, re.I):
                raise Stopped(f"Step {row['index'] + 1} must specify this claim number as the reference.")
    return claim


def execute(page, base, claim, steps, actions, on_frame, submit, active):
    """Use only fixed desk controls. Never interpret an approved string as code or a URL."""
    start = time.monotonic()
    page.set_default_timeout(5000)
    base = base.rstrip("/")
    path = f"/claim/{claim}"
    done = []
    decision, bank, reference, confirmed = None, False, "", False

    def require(condition, message):
        if not condition:
            raise Stopped(f"Step {index + 1}. {message}")

    for row in actions:
        index, action = row["index"], row["action"]
        text = steps[index]
        require(active(), "The run changed. Check the payment log.")
        if action == "queue":
            if page.url != base + "/":
                page.locator("#nav-queue").click()
            require(page.url == base + "/" and page.locator("h1").inner_text() == "Payment queue",
                    "Could not verify the payment queue.")
        elif action == "open_claim":
            link = page.locator("#open-" + claim)
            require(link.get_attribute("href") == path, "The assigned claim is unavailable.")
            link.click()
            require(page.url == base + path, "The desk did not open the assigned claim.")
        else:
            require(page.url.split("?")[0] == base + path, "The open claim changed.")
            if action in ("summary", "decision", "policy", "documents", "bank"):
                tab = page.locator("#tab-" + action)
                require(tab.get_attribute("href") == path + "?tab=" + action, "Unexpected desk tab.")
                tab.click()
                require(page.url == base + path + "?tab=" + action and "on" in tab.get_attribute("class").split(),
                        "The desk did not open the expected tab.")
                if action == "decision":
                    decision = page.locator("#decision").inner_text().lower().removesuffix(" with adjustment")
                    expected = re.search(r"\bis (approved|denied|under review)\b", text, re.I)
                    require(not expected or expected[1].lower() == decision, "The decision differs from the approved step.")
                    if decision == "approved":
                        require(page.locator("#approved-amount").inner_text() == page.locator("#amount").input_value(),
                                "The payment amount differs from the approval.")
                if action == "bank":
                    bank = bool(page.locator("#account").inner_text().strip() and
                                page.locator("#account-holder").inner_text().strip())
                    require(bank, "The account details are incomplete.")
            elif action == "reference":
                page.locator("#reference").fill(claim)
                reference = page.locator("#reference").input_value()
                require(reference == claim, "The reference could not be verified.")
            elif action == "confirm":
                require(decision == "approved" and bank, "Payment requires approval and a bank account.")
                page.locator("#confirm").check()
                confirmed = page.locator("#confirm").is_checked()
                require(confirmed, "The desk did not confirm the checks.")
            elif action in ("pay", "send_back"):
                paying = action == "pay"
                if paying:
                    require(decision == "approved" and bank and confirmed and page.locator("#confirm").is_checked(),
                            "Complete the decision, bank and confirmation steps before payment.")
                    require(page.locator("#reference").input_value() == reference, "The reference changed.")
                else:
                    require(decision in ("denied", "under review"), "The claim is not denied or pending.")
                    reason = "Claim was denied" if decision == "denied" else "No decision yet"
                    page.locator("#reason").select_option(label=reason)
                button = page.locator("#issue-payment" if paying else "#send-back")
                form = button.locator("xpath=ancestor::form")
                require(form.get_attribute("action") == ("/pay" if paying else "/send-back")
                        and form.locator("[name=claim]").input_value() == claim and button.is_enabled(),
                        "The form does not match the approved action.")
                submit(button.click)
                require(page.url == base + "/result/" + claim and page.locator("#result").is_visible(),
                        "Check the payment log. The browser receipt was unavailable.")
            else:
                raise Stopped(f"Step {index + 1} cannot be executed on this desk.")
        done.append({"index": index, "did": text})
        on_frame(_shot(page), f"Step {index + 1} · {text}", "act")
    return {"claim": claim, "actions": done, "said": "Checked the desk receipt.",
            "seconds": round(time.monotonic() - start, 1)}
