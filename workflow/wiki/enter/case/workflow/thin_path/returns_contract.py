"""Determine what the returns engine supports for the monthly letter.

facts.py calls performance_block for the approved wording and position_of for
the reconciled closing portfolio. letter_view uses the same leg statuses when
deciding which individual values may appear even with an incomplete portfolio.
"""

from __future__ import annotations

import re
from datetime import date

import recommend
from case_inputs import InputError, Inputs

# Leg statuses whose value may be stated: a public dated price or a treatment approved by a decision.
STATED = {"observed", "approved"}
# What the letter says when the engine publishes nothing, or when its document breaks the contract
# (returns/Integration.md, "Estado de publicação"): the engine's own sentence for the withheld state.
WITHHELD_PT = "A rentabilidade do mês não pôde ser apurada com os dados disponíveis e por isso não é informada nesta carta."


def holding_name(leg: dict) -> str:
    """Use the verified ticker for display only. Fact IDs and the trading rule use the statement key."""
    return leg["rename"]["current_ticker"] if leg.get("rename") else leg["holding"]


def performance_block(returns: dict) -> dict:
    """The engine's approved sentences, whole and in order, with the publishable facts they cite.

    A document that breaks the contract is treated as withheld, as the contract says: the block is the one
    sentence without figures, and the reason goes to the check sheet."""
    status = returns.get("publication", {}).get("status")
    facts = {f["id"]: f for f in returns.get("facts", [])}
    if len(facts) != len(returns.get("facts", [])):
        raise InputError("returns: duplicate fact ID")
    wording = returns.get("wording")
    problem = ""
    if status not in ("total", "partial", "withheld"):
        problem = f"unknown publication status {status!r}"
    elif not isinstance(wording, list) or not wording or not all(isinstance(w, dict) and str(w.get("text", "")).strip() for w in wording):
        problem = "no sentence in wording"
    else:
        for sentence in wording:
            for used in sentence.get("uses", []):
                if used.startswith("scenario:") or not facts.get(used, {}).get("publishable"):
                    problem = f"a sentence cites {used}, which is not a publishable fact"
        if status == "withheld" and (len(wording) != 1 or re.search(r"\d", wording[0]["text"])):
            problem = "a withheld month must carry one sentence without figures"
    if problem or status == "withheld":
        text = WITHHELD_PT if problem else wording[0]["text"]
        return {"status": "withheld", "contract_error": problem, "sentences": [text], "facts": []}
    used = [facts[name] for sentence in wording for name in sentence.get("uses", [])]
    return {"status": status, "contract_error": "", "sentences": [w["text"] for w in wording],
            "facts": [{"id": f["id"], "display": f["display"], "label_pt": f["label_pt"],
                       "period": f"{f['period_start']} to {f['period_end']}"} for f in used]}


def position_of(inp: Inputs, status: str, dates: dict) -> tuple[recommend.Portfolio | None, dict]:
    """The portfolio on the month's close, or why it cannot be stated.

    Each holding enters at its closing value in cents, idle when the engine scopes it as cash, and the totals
    are checked against the engine's own aggregates. A month the engine withholds, a holding without an approved
    value or a missing account view leaves no position, and then no recommendation: publishing a return and
    being able to recommend are separate questions."""
    returns = inp.returns
    info = {"date": dates["position"].isoformat(), "complete": False, "reason": ""}
    if status == "withheld":
        info["reason"] = "the returns engine publishes nothing for the month, so no value of the position can be stated"
        return None, info
    legs = returns["legs"]
    missing = [leg["holding"] for leg in legs if leg["closing"] is None or leg["status"] not in STATED]
    if missing:
        info["reason"] = "without an approved value on the position date: " + ", ".join(missing)
        return None, info
    if returns.get("account_view") is None:
        info["reason"] = "the returns engine gives no value for the whole account"
        return None, info
    positions = []
    for leg in legs:
        row = inp.rows[leg["holding"]]
        if leg["scope"] not in ("invested", "cash") or (leg["wrapper"] == "cash" and leg["scope"] != "cash"):
            raise InputError(f"position: {leg['holding']} has wrapper {leg['wrapper']!r} with scope {leg['scope']!r}")
        try:
            maturity = date.fromisoformat(row["maturity_date"]) if row.get("maturity_date") else None
        except ValueError as exc:
            raise InputError(f"position: unreadable maturity of {leg['holding']} in the stored statement ({exc})") from exc
        # Only the case can make a reclassified holding's settlement a premise; by default it still needs confirming.
        moved = (inp.case["holdings"].get(leg["holding"]) or {}).get("reclassify") or {}
        settled = leg["scope"] == "cash" and (moved.get("settlement") or {}).get("status") == "premise"
        positions.append(recommend.Position(leg["holding"], leg["wrapper"], recommend.cents(leg["closing"]), leg["scope"] == "cash",
                                            maturity, row.get("market_rate", ""), settled, leg.get("instrument") or ""))
    portfolio = recommend.Portfolio(dates["position"], dates["issue"], tuple(positions))
    invested = sum(p.value for p in positions if not p.idle)
    residual = {"invested": invested - recommend.cents(returns["covered"]["closing"]),
                "net_worth": portfolio.net_worth - recommend.cents(returns["account_view"]["closing"])}
    tolerance = len(positions) // 2 + 1  # each value is rounded to the cent once
    if any(abs(value) > tolerance for value in residual.values()):
        raise InputError(f"position: the holdings' closing values do not add up to the engine's totals (cents off: {residual})")
    info.update(complete=True, net_worth=recommend.reais(portfolio.net_worth), invested=recommend.reais(invested),
                available=recommend.reais(portfolio.idle), residual_cents=residual)
    return portfolio, info
