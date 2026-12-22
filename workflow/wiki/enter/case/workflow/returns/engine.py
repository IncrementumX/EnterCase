"""Month-end valuation, contribution and publication status of one account.

Pure calculation: no file or network access and no account-specific constant. Inputs are a case
(period, cutoff, pricing rules, proposed overrides), a statement header with its reconciliation
checks, the holdings rows and a table of dated price observations. run.py does the reading.

Method. The statement is the only place where the account's amounts are reported, on its snapshot
date. With no purchase, sale, deposit or withdrawal in between (a property the case must state),
a holding's value on another date is the reported amount scaled by the price ratio of its instrument:

    value(d) = reported x price(d) / price(anchor)

where the anchor is the latest observation already public when the statement was produced. Opening
and closing values come from the same rule, so return = closing / opening - 1 and contribution =
gain / sum of opening values of the stated base. Nothing is rounded before the sums.

A price is used only under the holding's own stable identifier, on the exact date, once and if it
was public by the cutoff. Anything else leaves the holding unresolved with a reason; unresolved is
never zero. Overrides in the case (a successor instrument, a carry-forward, an index) are computed
as labelled scenarios while proposed and enter the publishable base only once marked approved. A
benchmark or a modelled rate named directly as a holding's price is refused: a proxy is always an override.

Leg status: observed (own prices, including an approved one-for-one rename), approved (a financial
assumption backed by a decision), assumed (a proposal or a carry the case states) or unresolved.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, time
from decimal import Decimal, getcontext

getcontext().prec = 28

SCHEMA = "enter-returns/1"
STATEMENT_PRICE_TOLERANCE_PCT = Decimal(1)  # printed last price vs independent close on the snapshot date
CENT = Decimal("0.01")
DATA_BASES = {"observed", "derived"}  # published data, as opposed to a modelled accrual
PUBLISHABLE = {"observed", "approved"}  # leg statuses that may enter a figure a letter states


def _named(value) -> bool:
    """A decision reference someone typed: text, not blank."""
    return isinstance(value, str) and bool(value.strip())


@dataclass(frozen=True)
class Observation:
    instrument: str
    day: date
    value: Decimal
    unit: str
    basis: str
    source: str
    published_at: datetime | None
    revised_at: datetime | None = None
    rights_state: str = ""


class PriceTable:
    """Observations keyed by instrument and date. A lookup returns the observation or the reason it cannot be used."""

    def __init__(self, observations: list[Observation]):
        self._by_key: dict[tuple[str, date], list[Observation]] = defaultdict(list)
        for observation in observations:
            self._by_key[observation.instrument, observation.day].append(observation)

    def days(self, instrument: str) -> list[date]:
        return sorted(day for name, day in self._by_key if name == instrument)

    def lookup(self, instrument: str, day: date, cutoff: datetime | None) -> Observation | str:
        found = self._by_key.get((instrument, day), [])
        if not found:
            return "missing_price"
        if len(found) > 1:
            return "duplicate_quote"
        observation = found[0]
        if not _named(observation.source) or not _named(observation.unit):
            return "missing_provenance"
        if not observation.value.is_finite() or observation.value <= 0:
            return "invalid_price"
        if cutoff is not None:
            if observation.published_at is None or observation.published_at.utcoffset() is None:
                return "unknown_availability"
            if observation.published_at.astimezone(cutoff.tzinfo).date() < day:
                return "invalid_publication"
            revision = observation.revised_at
            if revision and (revision.utcoffset() is None or revision < observation.published_at):
                return "invalid_revision"
            if observation.published_at > cutoff:
                return "late_publication"
        return observation

    def anchor(self, instrument: str, snapshot: date, cutoff: datetime | None, max_gap_days: int) -> Observation | str:
        """Latest observation on or before the snapshot that was public at the cutoff, within the allowed gap.

        Only a late publication moves the anchor back one observation. A duplicate, invalid or undated
        quote on the way stops the search with its reason: stepping over it would tie the reported
        amount to an older price without saying so.
        """
        reason = "missing_price"
        for day in reversed([d for d in self.days(instrument) if d <= snapshot]):
            if (snapshot - day).days > max_gap_days:
                break
            found = self.lookup(instrument, day, cutoff)
            if found != "late_publication":
                return found
            reason = found
        return reason


@dataclass
class Leg:
    holding: str
    wrapper: str
    exposure: str
    scope: str  # invested | cash
    reported: Decimal
    status: str = "unresolved"  # observed | approved | assumed | unresolved
    basis: str = ""
    instrument: str = ""
    reason: str = ""
    detail: str = ""
    anchor_day: date | None = None
    opening: Decimal | None = None
    closing: Decimal | None = None
    evidence: dict = field(default_factory=dict)
    notes: list[dict] = field(default_factory=list)  # {"code": ..., parameters}; facts.py words them
    override: str = ""
    approved_by: str = ""  # decision that approved the override, when one did
    rename: dict | None = None  # verified change of identifier, distinct from a pricing assumption

    @property
    def gain(self) -> Decimal | None:
        return None if self.opening is None else self.closing - self.opening

    @property
    def return_pct(self) -> Decimal | None:
        return 100 * (self.closing / self.opening - 1) if self.opening else None  # an empty balance has none


def _instrument_leg(leg: Leg, instrument: str, table: PriceTable, start: date, end: date, snapshot: date,
                    cutoff: datetime | None, max_gap_days: int, statement: dict | None = None) -> Leg:
    leg.instrument = instrument
    points = {"anchor": table.anchor(instrument, snapshot, cutoff, max_gap_days),
              "start": table.lookup(instrument, start, cutoff), "end": table.lookup(instrument, end, cutoff)}
    for name, found in points.items():
        if isinstance(found, str):
            leg.reason, leg.detail = found, f"{name} price of {instrument}"
            return leg
    anchor, opening, closing = points["anchor"], points["start"], points["end"]  # anchor.day >= end: the end price is usable
    if len({p.unit for p in points.values()}) != 1:
        leg.reason, leg.detail = "unit_mismatch", ", ".join(sorted({p.unit for p in points.values()}))
        return leg
    units = {"stock": {"BRL/share", "BRL per share"}, "fund": {"BRL/quota", "BRL per quota", "index"},
             "fixed_income": {"BRL per unit", "index"}, "cash": {"index"}}
    if opening.unit not in units.get(leg.wrapper, set()):
        leg.reason, leg.detail = "unit_mismatch", f"{leg.wrapper} cannot use {opening.unit}"
        return leg
    states = {p.rights_state for p in points.values() if p.rights_state}
    if len(states) > 1:
        leg.reason, leg.detail = "corporate_event_in_window", f"rights state changed: {sorted(states)}"
        return leg
    # Approval confirms the identity of the shares. It cannot turn a proxy into a stock quote.
    successor = leg.wrapper == "stock" and bool(leg.override)
    if successor:
        for name, point in points.items():
            if point.basis != "observed":
                leg.reason, leg.detail = "unobserved_price", f"{name} price of {instrument}"
                return leg
            if not _named(point.rights_state):
                leg.reason, leg.detail = "missing_rights_state", f"{name} rights state of {instrument}"
                return leg
    leg.opening = leg.reported * opening.value / anchor.value
    leg.closing = leg.reported * closing.value / anchor.value
    leg.anchor_day = anchor.day
    leg.basis = "published data" if {p.basis for p in points.values()} <= DATA_BASES else "modelled accrual"
    leg.status = "assumed" if leg.override or leg.basis != "published data" else "observed"
    leg.evidence = {name: {"day": p.day.isoformat(), "value": str(p.value), "unit": p.unit, "source": p.source,
                           "published_at": p.published_at.isoformat() if p.published_at else None}
                    for name, p in points.items()}
    if anchor.day < snapshot:
        leg.notes.append({"code": "anchor_before_snapshot", "day": anchor.day.isoformat()})
    versions = list(points.values())
    if statement:
        found = table.lookup(statement["instrument"], date.fromisoformat(statement["day"]), cutoff)
        if successor and isinstance(found, Observation):
            versions.append(found)
    if cutoff is not None and any(p.revised_at and p.revised_at > cutoff for p in versions):
        leg.notes.append({"code": "refiled_after_cutoff"})
    if all(p.rights_state for p in points.values()):  # one state on all three dates; a missing state proves nothing
        leg.notes.append({"code": "no_ex_event"})
    if statement:
        # The reported amount was struck at the price of an earlier date. Same quantity, so its value at the anchor is
        # reported x anchor / that price: every valuation scales by the same factor and the month's return is unchanged.
        if isinstance(found, str):
            leg.reason = found
        elif found.unit != anchor.unit:
            leg.reason = "unit_mismatch"
        elif successor and found.basis != "observed":
            leg.reason = "unobserved_price"
        if leg.reason:
            leg.status, leg.opening, leg.closing, leg.anchor_day = "unresolved", None, None, None
            leg.detail = f"price of {statement['instrument']} on {statement['day']}, the date the statement amount was struck"
            return leg
        factor = anchor.value / found.value
        leg.opening, leg.closing = leg.opening * factor, leg.closing * factor
        leg.evidence["statement"] = {"day": found.day.isoformat(), "value": str(found.value), "unit": found.unit,
                                     "source": found.source, "published_at": found.published_at.isoformat() if found.published_at else None}
        leg.notes.append({"code": "restated", "day": found.day.isoformat(), "factor": f"{factor:.6f}"})
    return leg


def value_leg(row: dict, rule: dict, table: PriceTable, *, start: date, end: date, snapshot: date,
              cutoff: datetime | None, max_gap_days: int, candidate_tolerance: Decimal, benchmarks: frozenset = frozenset(),
              override: str = "", approved: bool = False, restate: bool = False) -> Leg:
    """Opening and closing value of one holding under one pricing rule."""
    pricing = rule.get("pricing") if rule else None
    leg = Leg(row["holding"], row["wrapper"], (rule or {}).get("exposure", "unclassified"), row["scope"],
              Decimal(row["reported_value_brl"]), override=override)
    if pricing and (len({"instrument", "unresolved", "carry"} & pricing.keys()) != 1 or
                    ("carry" in pricing and pricing["carry"] is not True)):
        raise ValueError("expected exactly one instrument, unresolved reason or boolean carry")
    if leg.wrapper == "cash" and leg.reported == 0:  # worth nothing on either date, whatever it would earn
        leg.status, leg.basis, leg.opening, leg.closing = "observed", "empty balance", leg.reported, leg.reported
    elif leg.reported <= 0:
        leg.reason, leg.detail = "invalid_amount", "nonpositive amount outside the long-only calculation"
    elif not pricing:
        leg.reason, leg.detail = "no_pricing_rule", "the case maps no instrument to this holding"
    elif "unresolved" in pricing:
        leg.reason, leg.detail = "unresolved_by_case", pricing["unresolved"]
    elif pricing.get("carry"):
        leg.opening = leg.closing = Decimal(pricing["amount"]) if "amount" in pricing else leg.reported
        leg.status, leg.basis = "assumed", "carried at the reported amount"
        leg.notes.append({"code": "carried"})
    else:
        statement = (rule or {}).get("statement_price") if restate else None
        _instrument_leg(leg, pricing["instrument"], table, start, end, snapshot, cutoff, max_gap_days, statement)
        if leg.opening is not None and pricing.get("identity") == "candidate":
            alternate = (rule or {}).get("statement_price_alternate") if restate else None
            other = _instrument_leg(Leg(leg.holding, leg.wrapper, leg.exposure, leg.scope, leg.reported),
                                    pricing["alternate"], table, start, end, snapshot, cutoff, max_gap_days, alternate)
            effect = None if other.gain is None else abs(other.gain - leg.gain)
            if effect is None or max(effect, abs(other.opening - leg.opening), abs(other.closing - leg.closing)) > candidate_tolerance:
                leg.status, leg.opening, leg.closing = "unresolved", None, None
                leg.reason = "identity_candidate_material"
                leg.detail = "the alternate fund cannot be priced" if effect is None else "alternate valuation exceeds tolerance on opening, closing or gain"
            else:
                leg.notes.append({"code": "candidate_identity", "effect_brl": f"{effect:.4f}"})
        is_index = leg.evidence.get("start", {}).get("unit") in {"index", "points"}
        if leg.opening is not None and not override and (
                leg.basis != "published data" or pricing["instrument"] in benchmarks or
                (is_index and (leg.wrapper not in {"fund", "cash"} or pricing.get("own_index") is not True))):
            leg.status, leg.opening, leg.closing = "unresolved", None, None
            leg.reason = "proxy_without_override"
            leg.detail = f"{pricing['instrument']} is a benchmark or a modelled rate, not this holding's price"
    if approved and leg.status == "assumed":
        leg.status = "approved"
    return leg


def totals(legs: list[Leg]) -> dict | None:
    """Sum of valued legs: opening, closing, gain and return on the opening base."""
    valued = [leg for leg in legs if leg.opening is not None]
    if not valued:
        return None
    opening, closing = sum(leg.opening for leg in valued), sum(leg.closing for leg in valued)
    return {"holdings": len(valued), "reported": sum(leg.reported for leg in valued), "opening": opening, "closing": closing,
            "gain": closing - opening, "return_pct": 100 * (closing / opening - 1)}


def breakdown(legs: list[Leg], attribute: str) -> list[dict]:
    """Groups of valued legs with weight and contribution on the opening value of all of them."""
    base = totals(legs)
    groups: dict[str, list[Leg]] = defaultdict(list)
    for leg in legs:
        if leg.opening is not None:
            groups[getattr(leg, attribute)].append(leg)
    rows = []
    for name, members in groups.items():
        part = totals(members)
        rows.append({attribute: name, **part, "weight_open_pct": 100 * part["opening"] / base["opening"],
                     "contribution_pp": 100 * part["gain"] / base["opening"]})
    return rows


def _flags(case: dict, statement: dict, rows: list[dict], table: PriceTable, start: date, snapshot: date, cutoff: datetime | None,
           legs: list[Leg]) -> list[dict]:
    """Statement and data conditions that limit what may be published, with the case's waivers applied."""
    flags = []
    materiality = Decimal(case.get("materiality_pct_of_position", "0"))
    for check in statement.get("checks", []):
        if check["status"] == "PASS":
            continue
        severity = "block" if check["status"] == "FAIL" else "review"
        if check["flag"] == "quantity_price_gap" and abs(Decimal(check["gap_pct_of_position"])) < materiality:
            severity = "info"
        flags.append({"flag": check["flag"], "holding": check["holding"], "severity": severity, "detail": check["detail"]})

    invested = sum(Decimal(r["reported_value_brl"]) for r in rows if r["scope"] == "invested")
    cash = sum(Decimal(r["reported_value_brl"]) for r in rows if r["scope"] == "cash")
    if (abs(invested - Decimal(statement["invested_brl"])) >= CENT or abs(cash - Decimal(statement["cash_brl"])) >= CENT
            or abs(invested + cash - Decimal(statement["total_brl"])) >= CENT):
        flags.append({"flag": "statement_total_mismatch", "holding": "", "severity": "block",
                      "detail": f"rows sum to {invested} invested and {cash} cash; statement prints "
                                f"{statement['invested_brl']}, {statement['cash_brl']} and {statement['total_brl']} in total"})
    names = [r["holding"] for r in rows]
    if len(names) != len(set(names)):
        flags.append({"flag": "duplicate_holding", "holding": "", "severity": "block", "detail": "a holding label appears twice"})

    # Bought after the month opened, a holding was not there at the opening: the month had a movement.
    for row in rows:
        if row.get("application_date") and date.fromisoformat(row["application_date"]) > start:
            flags.append({"flag": "applied_after_opening", "holding": row["holding"], "severity": "review",
                          "detail": f"the statement prints {row['application_date']} as its application date and the month opens on {start}"})

    # A statement's printed price should be the market price on its own date.
    printed_elsewhere: dict[str, set[date]] = {}
    for row, leg in zip(rows, legs, strict=True):
        # Historical print belongs to the statement identifier. Compare today's price on the effective identifier.
        rule = case["holdings"].get(row["holding"], {}).get("pricing", {})
        if not row.get("last_price_brl") or not leg.instrument:
            continue
        printed = Decimal(row["last_price_brl"])
        printed_elsewhere[row["holding"]] = {d for d in table.days(rule.get("instrument", leg.instrument)) if d < snapshot
                                             and isinstance(found := table.lookup(rule.get("instrument", leg.instrument), d, cutoff), Observation)
                                             and found.value == printed}
        market = table.lookup(leg.instrument, snapshot, cutoff)
        if isinstance(market, Observation) and abs(printed / market.value - 1) * 100 > STATEMENT_PRICE_TOLERANCE_PCT:
            flags.append({"flag": "statement_price_vs_market", "holding": row["holding"], "severity": "review",
                          "detail": f"statement prints R$ {printed}; {leg.instrument} {market.source} gives R$ {market.value} on {snapshot} "
                                    f"({100 * (printed / market.value - 1):+.1f}%)"})
    common = set.intersection(*printed_elsewhere.values()) if len(printed_elsewhere) > 1 else set()
    if common:
        flags.append({"flag": "statement_prices_match_other_date", "holding": "", "severity": "review",
                      "detail": f"the printed last price of all {len(printed_elsewhere)} stocks equals the independent close of "
                                f"{', '.join(d.isoformat() for d in sorted(common))} to the cent"})

    # A conflict is unresolved regardless of order. Exercise exceptions never authorize production.
    for flag in flags:
        if flag["severity"] != "review":
            continue
        matches = []
        for waiver in case.get("waivers", []):
            holdings = waiver.get("holdings")
            applies = (isinstance(holdings, list) and bool(flag["holding"]) and flag["holding"] in holdings
                       if "holdings" in waiver else not flag["holding"])
            if applies and waiver.get("flag") == flag["flag"]:
                matches.append(waiver)
        if len(matches) != 1:
            continue
        waiver = matches[0]
        allowed = waiver.get("status") == "approved" or (
            waiver.get("status") == "exercise" and case.get("use") == "exercise")
        if allowed and _named(waiver.get("decision")):
            flag.update(waived_by=waiver["decision"], waiver_status=waiver["status"], waiver_note=waiver.get("note", ""))
    return flags


def _approved(case: dict) -> list[str]:
    """Overrides a decision approved. Two approved treatments for one holding is a contradiction, not a choice."""
    names = [name for name, entry in case.get("overrides", {}).items() if entry["status"] == "approved"]
    holdings = [case["overrides"][name]["holding"] for name in names]
    if len(holdings) != len(set(holdings)):
        raise ValueError("more than one approved override for the same holding")
    if any(not _named(case["overrides"][name].get("approved_by")) for name in names):
        raise ValueError("an approved override must name the decision in approved_by")
    return names


def _restates(case: dict) -> bool:
    """Whether the case carries an approved decision to value each reported amount at the price of its own date."""
    entry = case.get("restatement") or {}
    return entry.get("status") == "approved" and _named(entry.get("approved_by"))


def _stock_rename(rule: dict, entry: dict, tickers: dict, window: dict) -> dict | None:
    """Resolve a documented one-for-one change against the case's stock register."""
    change = entry.get("rename")
    original = rule.get("pricing", {})
    origin = original.get("instrument")
    target = entry["pricing"]["instrument"]
    if not isinstance(change, dict) or not _named(entry.get("evidence")):
        return None
    if not (_named(origin) and _named(target) and origin != target and change.get("from") == origin
            and change.get("to") == target and change.get("ratio") == "1"):
        return None
    if {origin, target} & window["benchmarks"] or any(p.get("identity") == "candidate" for p in (original, entry["pricing"])):
        return None
    current = tickers.get(target)
    if tickers.get(origin) != entry["holding"] or not _named(current) or current == entry["holding"]:
        return None
    symbols = list(tickers.values())
    if symbols.count(entry["holding"]) != 1 or symbols.count(current) != 1:
        return None
    try:
        effective = date.fromisoformat(change["effective"])
        if window["restate"]:
            statement = rule["statement_price"]
            expected = origin if date.fromisoformat(statement["day"]) < effective else target
            if statement["instrument"] != expected:
                return None
    except (KeyError, TypeError, ValueError):
        return None
    if effective > window["start"]:
        return None
    return {"from": origin, "to": target, "ratio": change["ratio"], "effective": effective.isoformat(), "current_ticker": current}


def _legs(case: dict, rows: list[dict], table: PriceTable, window: dict, overrides: list[str]) -> list[Leg]:
    """Legs under the approved overrides, with `overrides` taking their place holding by holding."""
    targets = [case["overrides"][name]["holding"] for name in overrides]
    if len(targets) != len(set(targets)):
        raise ValueError("more than one scenario override for the same holding")
    tickers = case.get("price_sources", {}).get("b3", {}).get("instruments", {})
    replaced = {case["overrides"][name]["holding"]: name for name in [*_approved(case), *overrides]}
    legs = []
    for row in rows:
        rule = case["holdings"].get(row["holding"])
        name = replaced.get(row["holding"], "")
        # Money the documents show as matured and not reinvested is available balance, not an investment: the statement's
        # own totals are still reconciled as printed. It counts by the amount paid at maturity, which only an approved
        # decision states: the printed value is what the paper was worth while it lasted. Without that amount the holding
        # stays where the statement prints it, with no value. A scenario keeps its own treatment and is never published.
        moved = (rule or {}).get("reclassify") or {}
        matured = moved.get("status") == "approved" and _named(moved.get("approved_by")) and row["scope"] == "invested"
        if matured and moved.get("scope") != "cash":
            raise ValueError("a holding can only be reclassified from invested to cash")
        if matured and name not in overrides and "amount" not in (case["overrides"][name]["pricing"] if name else {}):
            why = (rule.get("pricing") or {}).get("unresolved") or "matured: no approved decision states the amount paid at maturity"
            name, matured, rule = "", False, {**rule, "pricing": {"unresolved": why}}
        rename = None
        if not name and row["wrapper"] == "stock" and rule and tickers:
            identifier = rule.get("pricing", {}).get("instrument")
            if tickers.get(identifier) != row["holding"]:
                rule = {**rule, "pricing": {"unresolved": "stock identifier differs from statement ticker"}}
        if name:
            entry = case["overrides"][name]
            pricing = entry["pricing"]
            if row["wrapper"] == "stock" and "instrument" in pricing:
                rename = _stock_rename(rule or {}, entry, tickers, window)
                if not rename:
                    pricing = {"unresolved": "unverified rename, conversion ratio or event within valuation window"}
            rule = {**(rule or {}), "pricing": pricing}
        leg = value_leg(row, rule, table, override=name,
                        approved=bool(name) and case["overrides"][name]["status"] == "approved", **window)
        # Which fund or share it is does not depend on the month having its price.
        leg.instrument = leg.instrument or (case["holdings"].get(row["holding"]) or {}).get("pricing", {}).get("instrument", "")
        if leg.status == "approved":
            leg.approved_by = case["overrides"][name]["approved_by"]
        priced = leg.evidence.get("statement")
        if priced:  # units held, printed when the statement shows them, otherwise value / price of the statement date
            if row.get("quantity") and priced["unit"] == "BRL/share" and leg.opening is not None:
                # The premise is the quantity: printed shares x period prices, not the printed amount, which can differ
                # from shares x printed price by the statement's own rounding.
                scale = Decimal(row["quantity"]) * Decimal(priced["value"]) / leg.reported
                leg.opening, leg.closing = leg.opening * scale, leg.closing * scale
                priced.update(units=str(Decimal(row["quantity"])), units_basis="printed")
            elif row.get("quantity"):
                priced.update(units=str(Decimal(row["quantity"])), units_basis="printed")
            elif priced["unit"] in {"BRL/quota", "BRL/share"}:
                priced.update(units=str(leg.reported / Decimal(priced["value"])), units_basis="deduced")
            else:
                priced.update(units="", units_basis=f"none: price in {priced['unit']}, not per quota")
        if matured:
            leg.scope = "cash"
            leg.notes.append({"code": "reclassified_cash", "decision": moved["approved_by"]})
        if case.get("use") != "exercise" and any(n["code"] == "refiled_after_cutoff" for n in leg.notes):
            leg.status, leg.opening, leg.closing = "unresolved", None, None
            leg.reason, leg.detail = "version_unverified", "original as-filed value unavailable"
        if rename and leg.status == "approved":
            leg.status, leg.rename = "observed", rename
        legs.append(leg)
    # A one-for-one rename must not give two statement positions the same effective stock.
    stocks = Counter(leg.instrument for leg in legs if leg.wrapper == "stock")
    if any(leg.rename and stocks[leg.instrument] > 1 for leg in legs):
        raise ValueError("ambiguous rename: multiple holdings map to the same stock")
    return legs


def _view(legs: list[Leg], reported_total: Decimal) -> dict | None:
    base = totals(legs)
    if base is None or reported_total <= 0:
        return None
    return {**base, "coverage_pct": 100 * base["reported"] / reported_total}


def evaluate(case: dict, statement: dict, rows: list[dict], table: PriceTable, *, period: tuple[date, date] | None = None,
             enforce_cutoff: bool = True) -> dict:
    """Legs, views, scenarios, flags and publication status for one account and period.

    `enforce_cutoff=False` is the retrospective reading: every observation counts and the reported
    amounts are tied to the snapshot date itself. It exists for comparison and is never publishable.
    """
    snapshot = date.fromisoformat(case["snapshot"])
    start, end = period or (date.fromisoformat(case["period"]["start"]), date.fromisoformat(case["period"]["end"]))
    cutoff = datetime.fromisoformat(case["cutoff"]) if enforce_cutoff else None
    if not period and case["period"].get("label_pt"):
        months = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()
        if case["period"]["label_pt"] != f"{months[end.month - 1]} de {end.year}":
            raise ValueError("period label differs from the closing month")
    if not start < end <= snapshot:
        raise ValueError("expected period start < period end <= snapshot")
    if cutoff is not None and (cutoff.utcoffset() is None or cutoff.date() != snapshot):
        raise ValueError("the cutoff needs a UTC offset and must fall on the snapshot date")
    window = {"start": start, "end": end, "snapshot": snapshot, "cutoff": cutoff,
              "max_gap_days": int(case.get("anchor_max_gap_days", 0)),
              "candidate_tolerance": Decimal(case.get("candidate_identity_tolerance_brl", "0")),
              "benchmarks": frozenset(case.get("benchmarks", {})),
              "restate": _restates(case)}

    stops = []
    if cutoff is not None and (not statement.get("printed_time") or
                               cutoff.time() != time.fromisoformat(statement["printed_time"]) or
                               cutoff.utcoffset() != timedelta(hours=-3)):
        stops.append({"reason": "cutoff_mismatch", "detail": "expected the statement emission time in Brasilia (UTC-03)"})
    if period is None and case["period"].get("label_pt"):
        # Without a holiday calendar, a shorter interval needs explicit dates instead of a month label.
        def last_weekday_before(first):
            day = first - timedelta(days=1)
            while day.weekday() >= 5:
                day -= timedelta(days=1)
            return day
        next_month = (end.replace(day=28) + timedelta(days=4)).replace(day=1)
        if start != last_weekday_before(end.replace(day=1)) or end != last_weekday_before(next_month):
            stops.append({"reason": "period_mismatch", "detail": "period does not cover the labelled month"})
    if statement["account"] != case["account"]:
        stops.append({"reason": "account_mismatch", "detail": f"case is for account {case['account']}, statement is for {statement['account']}"})
    if statement["snapshot"] != case["snapshot"]:
        stops.append({"reason": "snapshot_mismatch", "detail": f"case expects {case['snapshot']}, statement is dated {statement['snapshot']}"})
    flows = case.get("flows", {"status": "unknown"})
    if flows["status"] != "confirmed_none" and not (flows["status"] == "assumed_none" and case.get("use") == "exercise"):
        stops.append({"reason": f"flows_{flows['status']}",
                      "detail": "with external flows, or without knowing whether there were any, closing / opening is not a return; "
                                "route to review with dated flows and a valuation before each one"})
    if period is not None:
        stops.append({"reason": "comparison_only", "detail": "alternative period for evaluation only"})
    if not enforce_cutoff:
        stops.append({"reason": "retrospective_reading", "detail": "uses data published after the statement was produced; comparison only"})
    base_legs = _legs(case, rows, table, window, [])
    if any(leg.reported < 0 or leg.scope not in {"invested", "cash"} for leg in base_legs):
        stops.append({"reason": "unsupported_position", "detail": "negative amount or unknown portfolio scope"})
    flags = _flags(case, statement, rows, table, start, snapshot, cutoff, base_legs)
    open_flags = [f for f in flags if f["severity"] == "block" or (f["severity"] == "review" and "waived_by" not in f)]
    stops += [{"reason": f["flag"], "detail": f"{f['holding']}: {f['detail']}".lstrip(": ")} for f in open_flags]

    # Statement totals stay in printed amounts; a carried amount other than the printed one shows in the account view.
    reclassified = sum((leg.reported for leg in base_legs if any(n["code"] == "reclassified_cash" for n in leg.notes)), Decimal(0))
    invested_total = Decimal(statement["invested_brl"]) - reclassified
    cash_total = Decimal(statement["cash_brl"]) + reclassified
    account_total = Decimal(statement["total_brl"])
    covered = [leg for leg in base_legs if leg.scope == "invested" and leg.status in PUBLISHABLE]
    unresolved = [leg for leg in base_legs if leg.scope == "invested" and leg.status not in PUBLISHABLE]
    whole = base_legs if not unresolved and all(leg.status in PUBLISHABLE for leg in base_legs) else []
    by_holding_override = defaultdict(list)
    for name, entry in case.get("overrides", {}).items():
        by_holding_override[entry["holding"]].append(name)

    scenarios = []
    for scenario in case.get("scenarios", []):
        legs = _legs(case, rows, table, window, scenario["overrides"])
        invested = [leg for leg in legs if leg.scope == "invested"]
        complete_invested = all(leg.opening is not None for leg in invested)
        complete_account = all(leg.opening is not None for leg in legs)
        scenarios.append({
            "id": scenario["id"], "label_pt": scenario["label_pt"], "overrides": scenario["overrides"],
            "approved": all(leg.status in PUBLISHABLE for leg in legs),
            "invested": _view(invested, invested_total) if complete_invested else None,
            "account": _view(legs, account_total) if complete_account else None,
            "legs": legs,
            "unpriced": [leg.holding for leg in legs if leg.opening is None],
        })

    if invested_total <= 0:
        stops.append({"reason": "invalid_base", "detail": "nonpositive reported invested amount"})
    if stops or not covered:
        status = "withheld"
        if not covered and not stops:
            stops.append({"reason": "nothing_covered", "detail": "no holding has usable dated prices at both month ends"})
    elif not unresolved:
        status = "total"
    else:
        status = "partial"

    return {
        "schema": SCHEMA, "case": case["case"], "account": statement["account"], "client": statement["client"],
        "period": {"start": start.isoformat(), "end": end.isoformat(), "label_pt": case["period"].get("label_pt", "") if not period else ""},
        "snapshot": snapshot.isoformat(), "cutoff": cutoff.isoformat() if cutoff else None,
        "reading": "as_of_cutoff" if enforce_cutoff else "retrospective",
        "flows": flows, "flags": flags, "stops": stops,
        "statement": {"invested": invested_total, "cash": cash_total, "total": account_total, "reclassified_to_cash": reclassified},
        "legs": base_legs,
        "covered": _view(covered, invested_total),
        "account_view": _view(whole, account_total) if whole else None,
        "by_wrapper": breakdown(covered, "wrapper"), "by_exposure": breakdown(covered, "exposure"),
        "unresolved": [{"holding": leg.holding, "reported": leg.reported, "reason": leg.reason, "detail": leg.detail,
                        "proposed_overrides": by_holding_override.get(leg.holding, [])} for leg in unresolved],
        "scenarios": scenarios,
        "restatement": case.get("restatement") if window["restate"] else None,
        "reclassify_rules": [case["holdings"][leg.holding]["reclassify"] for leg in base_legs
                             if any(n["code"] == "reclassified_cash" for n in leg.notes)],
        "publication": {"status": status},
    }
