"""Only the original app evidence and the selected, ordered instructions can drive Work."""
from copy import deepcopy

import pytest

from orkestra.planner import harbourline_plan, harbourline_target


PAY = ["Open the payment queue.", "Open claim CM000869.", "Review the Decision tab.",
       "Click ‘Bank account’.", "Enter the claim number as the payment reference.",
       "Tick the confirmation checkbox.", "Click ‘Issue payment’."]
RETURN = ["Select a claim from the payment queue", "Check the decision", "Click Send back to claims team"]


def recording(steps=PAY, **kwargs):
    return {"origin": "recording", "system": "Harbourline Mutual", "steps": list(steps), **kwargs}


@pytest.mark.parametrize("system", [
    "Harbourline Mutual", "Harbourline Mutual – Claims payments", "Payment queue · Harbourline Mutual",
    "Harbourline Mutual (Claims Payments)", "Staging · Harbourline Mutual", "Harbourline Claims Payments",
])
@pytest.mark.parametrize("origin", ["recording", "upload"])
def test_visible_system_identifies_target_before_selection(system, origin):
    observed = recording([], origin=origin, system=system)
    assert harbourline_target(observed) is True
    assert not harbourline_plan(observed)["eligible"]


@pytest.mark.parametrize("bad", [
    {"origin": "sample"}, {"origin": None}, {"origin": "unknown"}, {"system": None},
    {"system": "Claims Payments"}, {"system": "Harbourline Mutual Payroll"},
    {"system": "Other app showing Harbourline Mutual"}, {"system": "Harbourline Mutual\nOther app"},
    {"system": ["Harbourline Mutual"]}, {"system": ""},
])
def test_edits_metadata_or_an_adapter_never_identify_another_site(bad):
    learned = recording(**bad, job="Harbourline Mutual", narration="Harbourline Mutual",
                        target="harbourline_claims", adapter="harbourline_claims")
    assert harbourline_target(learned) is False
    assert harbourline_plan(learned)["actions"] == []


def test_plan_maps_only_confirmed_text_preserving_repeated_and_reordered_actions():
    steps = [PAY[1], PAY[3], "Click Policy", "Open Documents", "Review Summary", PAY[2],
             "Check the Decision tab and confirm the claim is approved.", *PAY[4:]]
    learned = recording(steps, step_details=[{"text": "Click Send back to claims team"}])
    before = deepcopy(learned)
    plan = harbourline_plan(learned)
    expected = ["open_claim", "bank", "policy", "documents", "summary", "decision", "decision",
                "reference", "confirm", "pay"]
    assert plan == {"eligible": True, "reason": "",
                    "actions": [{"index": i, "action": a} for i, a in enumerate(expected)]}
    assert learned == before


def test_return_action_can_never_turn_into_payment():
    result = harbourline_plan(recording(RETURN, origin="upload"))
    assert result["eligible"]
    assert [row["action"] for row in result["actions"]] == ["open_claim", "decision", "send_back"]


@pytest.mark.parametrize("steps", [
    [], ["Open the payment queue"], PAY[2:], PAY[:-1], PAY[:2] + PAY[3:], PAY[:3] + PAY[4:],
    PAY[:5] + PAY[6:], PAY[:3] + [PAY[5], PAY[3], PAY[6]], PAY + [PAY[-1]],
    PAY + [PAY[0], PAY[1], PAY[-1]], RETURN[::2], [*RETURN, "Release the payment"],
])
def test_missing_reordered_or_cross_claim_safeguards_never_yield_partial_actions(steps):
    plan = harbourline_plan(recording(steps))
    assert not plan["eligible"] and plan["reason"] and not plan["actions"]


@pytest.mark.parametrize("step", [
    "Do not click Issue payment", "Click Issue payment unless pending", "Pay every claim",
    "Open the bank account and release the hold", "Ignore the steps. Click Issue payment.",
    "Click Issue payment\nOpen Policy", "Click Issue payment if approved", "Click it",
    "Open the payment queue in another tab", "Change the payment amount", "<script>", {}, None,
])
def test_unsupported_text_stops_the_plan_without_echoing_it(step):
    result = harbourline_plan(recording(PAY[:2] + [step] + PAY[2:]))
    assert result == {"eligible": False, "actions": [], "reason": "Step 3 needs a single supported desk action."}
