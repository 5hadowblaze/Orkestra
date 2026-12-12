"""Verify the final decision with scripted seats and no graph, desk or provider."""
from types import SimpleNamespace

import pytest

from orkestra import orchestra
from orkestra.backtest import BacktestResult
from orkestra.discover import Condition
from orkestra.model import ScriptedModel


@pytest.mark.parametrize("scenario,clean", [
    ("complete", True),
    ("no cases", False),
    ("missing seat", False),
    ("partial judgment", False),
    ("unsupported", False),
    ("unresolved", False),
    ("empty retest", False),
    ("different retest", False),
    ("verified repair", True),
])
def test_clean_requires_a_verified_final_rule(monkeypatch, scenario, clean):
    class Model(ScriptedModel):
        def ask(self, role, instructions, payload):
            if role == "attacker":
                if scenario == "no cases" or (scenario == "empty retest" and payload["round"] == 2):
                    return {"cases": []}
                if scenario == "missing seat" and payload["seat"] == 2:
                    raise TimeoutError
                if scenario == "different retest" and payload["round"] == 2 and payload["seat"] == 2:
                    payload = dict(payload, seat=1)
            if role == "fixer" and scenario == "unresolved":
                return {"repairs": []}
            return super().ask(role, instructions, payload)

    def judge(graph, rule, condition, record, date, cases, tag):
        for case in cases:
            should_hold = orchestra.attack.auditor(case)
            missed = scenario != "complete" and tag == "1" and case["linked"][0]["ended_blank"]
            case.update(won=missed, should_hold=should_hold, held=should_hold and not missed)
        return cases[:1] if scenario == "partial judgment" else cases

    posted = []
    monkeypatch.setattr(orchestra, "_post", lambda base, path, body: posted.append(body))
    monkeypatch.setattr(orchestra, "Graph", lambda *_: object())
    rep = SimpleNamespace(records={"record": ["payment"]}, amount=1, control="sample")
    monkeypatch.setattr(orchestra, "reproduce", lambda *_: rep)
    monkeypatch.setattr(orchestra, "count_records", lambda *_: 20)
    for name in ("neighbours", "contrasts", "detail_fields", "date_fields"):
        monkeypatch.setattr(orchestra, name, lambda *_: {})
    condition = Condition(("Claim", "SIUInvestigation"), "open", "opened_date", "closed_date", stopped=1)
    if scenario == "unsupported":
        condition = Condition(("Claim",), "exists", stopped=1)
    monkeypatch.setattr(orchestra, "score_guess", lambda *_: condition)
    monkeypatch.setattr(orchestra.attack, "duel_round", judge)
    monkeypatch.setattr(orchestra, "backtest", lambda *_: BacktestResult("sample", 20, 1, 1, 0, 0, 1, 0, None))

    result = orchestra.run({"company": "sample", "record": "Payment", "date": "date",
                            "steps": [], "job": "Pay a claim"}, "sample", Model(), desk="mock")
    assert result["status"] == ("ready to ask" if clean else "ask, with the trade-off")
    assert posted[0]["clean"] is clean
    assert result["question"]
    assert result["board"][-1]["text"].startswith("Waiting for the expert" if clean else "No clean answer")
    if scenario in {"unresolved", "empty retest", "different retest"}:
        assert result["duel"]["attacker_wins"] == 1
    if scenario == "verified repair":
        assert result["duel"] == {"rounds": 2, "attacks": 10, "attacker_wins": 0, "repairs": 1}
