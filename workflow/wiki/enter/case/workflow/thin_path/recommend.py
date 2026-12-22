"""Recommendation rule of the thin path: class weights against XP's policy, the product of each destination, proposals.

    import recommend
    result = recommend.recommend(portfolio, "Moderado", params, criteria)

params is house_params.json, parsed. criteria is the case's profile_criteria (case.json): the product types the
profile lists, whether it asks its stocks for dividends, the lowest rating it accepts and the client's investor type.
Neither this file nor the house data holds client data.

The rule of workstreams/recomendacao/enter-case-recomendacoes.md on one portfolio valued on its position date: the data
status, class, profile fit and research of each holding; class weights in net worth against the XP policy of the
client's profile and its published bands (DEC-31); what each holding gets; and where the money goes. Money goes only
to a class below its band that has an instrument of XP's recommended fixed-income list of the month fitting the client
(DEC-39), the class furthest below its band first. Inside a class the instrument is chosen in three steps (DEC-41):
eligible (every field the steps use read at the source, a public bond or a rating at least the profile's, an investor
type the client is, within XP's private-credit, issuer and FGC lines), a maturity or a liquidity the profile allows,
then the highest tax-free equivalent rate. A class below its band with no such instrument goes to the advisor's list
with a typed reason.

Amounts are integer cents, so the legs of a proposal add up to its total exactly. Moves go to the edge of the band, not
to the target: the smallest trade that brings a class back inside its band, in line with a profile that asks to avoid
abrupt moves. A destination with a term (duration above zero) holds only if the money can stay until it matures; its
second destination is the list's post-fixed instrument redeemable on the day (DEC-05), and the result says where the
proposals lead in that case too.

The statement's triggers (matured fixed income, idle money) do not depend on the policy, so they are computed first
and survive a rule that cannot run.

Idle money is every position the portfolio marks as available: the printed balance and what an approved decision
counts with it, such as fixed income past its maturity at the amount credited (DEC-26). It earns nothing, sits in no
policy class and is counted once, in the balance's row. Everything above the ceiling gets a destination in one
proposal; a holding counted as idle money stays on the advisor's list, because its settlement is an inference from the
statement, unless the case approves that settlement as a premise. House data dated after the statement does not run:
it could carry research published after the letter's information cutoff.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

MAX_PROPOSALS = 2  # the letter carries at most two; the rest go to the advisor's list (E-28)
GOVERNMENT_BOND = re.compile(r"^(Tesouro|NTN|LFT|LTN)\b", re.I)
# The issuer in a product's name, without its company form: the statement's "CDB BANCO AGIBANK S.A. - MAR/2027" and the
# "CDB Agibank 2028" of XP's list are one. Exposure limits add up what one issuer owes the client; the conglomerate (the
# FGC's unit) is not in the house data.
ISSUER = re.compile(r"^(?:CDB|RDB|LCI|LCA|LCD|LC|LH|LF|LIG|CRI|CRA|DEB\w*)\s+(.+?)(?:\s+-\s+[^-]*|\s+\d{4})?$", re.I)
COMPANY_FORM = re.compile(r"\b(?:BANCO(?: COOPERATIVO)?|FINANCEIRA|LTDA\.?|S\.?/?A(?:\.|\b))(?:\s+|$)")
# A rating as XP prints it ("A+ (bra) (Fitch)", "brAAA (S&P Global)", "AAA.br (Moody's)"), compared on its grade: the
# profile's "BB+" names no scale, so the national grade XP prints is read on the same ladder (a declared premise).
RATING = re.compile(r"(?:br)?(AAA|AA|A|BBB|BB|B|CCC|CC|C|D)([+-]?)(?:\.br)?\s*(?:\(|$)")  # the whole grade, then the scale or agency: "N/A" is none
RATING_LADDER = ("AAA", "AA+", "AA", "AA-", "A+", "A", "A-", "BBB+", "BBB", "BBB-", "BB+", "BB", "BB-",
                 "B+", "B", "B-", "CCC", "CC", "C", "D")
INVESTOR_LEVEL = {"PG": 0, "IQ": 1, "IP": 2}  # público geral, qualificado, profissional: each may buy what those before it may
STEP_FIELDS = ("maturity", "duration_years", "indexer", "gross_up", "rating", "investor")  # read at the source, or not eligible


def cents(value: float) -> int:
    return int(round(value * 100))


def reais(value: int) -> float:
    return round(value / 100, 2)


@dataclass(frozen=True)
class Position:
    """One line of the portfolio on the position date."""
    name: str
    wrapper: str  # stock | fund | fixed_income | cash: the statement's grouping, in the returns engine's words
    value: int  # cents
    idle: bool = False  # available money: the printed balance and what an approved decision counts with it
    maturity: date | None = None  # printed maturity of a fixed-income holding
    rate: str = ""  # its printed market rate
    settled: bool = False  # idle money whose settlement the case approves as a premise: no one is asked to confirm it
    instrument: str = ""  # what the returns engine prices it by: a fund's CNPJ, a stock's ISIN


@dataclass(frozen=True)
class Portfolio:
    position_date: date  # the date of the values: the close of the month the letter reports
    reference_date: date  # the statement's date: the letter's issue date and information cutoff
    positions: tuple[Position, ...]

    @property
    def net_worth(self) -> int:
        return sum(p.value for p in self.positions)

    @property
    def idle(self) -> int:
        return sum(p.value for p in self.positions if p.idle)

    @property
    def printed_balance(self) -> int:
        return sum(p.value for p in self.positions if p.wrapper == "cash")


@dataclass
class Holding:
    name: str
    wrapper: str
    asset_class: str
    private_credit: bool
    fgc: bool
    value: int  # cents
    maturity: date | None = None
    blocked: str | None = None
    fit: str = "undetermined"  # adherent | not_adherent | undetermined
    fit_basis: str = ""
    research: str = "none"  # buy | neutral | sell | none
    action: str = "keep"  # keep | sell | reduce | wait | fix | review | idle (available money, never traded)
    reason: str = ""  # why the rule acts: profile_fit | research_sell | class_excess
    note: str = ""
    class_source: str = ""  # the override's source, when one product's class is set with its own evidence
    redemption_pt: str = ""
    mandate_pt: str = ""


def classify(position: Position, rules: dict) -> dict | None:
    """The first matching rule; overrides (one product each, with their own source) go before the name rules.

    An override knows its fund by CNPJ. A name is not an identity: two managers can share one, and a fund can change it."""
    for rule in rules["overrides"] + rules["rules"]:
        if rule.get("wrapper", position.wrapper) != position.wrapper:
            continue
        if "cnpj" in rule and rule["cnpj"] != position.instrument:
            continue
        if "name" in rule and not re.search(rule["name"], position.name):
            continue
        if "rate" in rule and not re.search(rule["rate"], position.rate):
            continue
        return rule
    return None


def band_row(key: str, value: int, net_worth: int, target: float, low: float, high: float) -> dict:
    floor, ceiling = round(low / 100 * net_worth), round(high / 100 * net_worth)
    status = "under" if value < floor else "over" if value > ceiling else "in"
    return {"class": key, "value": value, "share_pct": 100 * value / net_worth, "target_pct": target,
            "band_pct": [low, high], "status": status, "gap": max(0, floor - value), "excess": max(0, value - ceiling)}


def issuer_of(name: str) -> str | None:
    m = ISSUER.match(name.strip())
    return COMPANY_FORM.sub("", m.group(1).upper()).strip() if m else None


def rating_rank(text: str) -> int | None:
    m = RATING.match(text.strip())
    return RATING_LADDER.index(m.group(1) + m.group(2)) if m and m.group(1) + m.group(2) in RATING_LADDER else None


def matured_holdings(portfolio: Portfolio) -> list[Position]:
    """Fixed-income holdings whose printed maturity precedes the statement's date."""
    return [p for p in portfolio.positions
            if p.wrapper == "fixed_income" and p.maturity and p.maturity < portfolio.reference_date]


def cash_row(portfolio: Portfolio, params: dict) -> dict:
    """Idle money against the balance ceiling, counted once: every position the portfolio marks as available."""
    return band_row("cash", portfolio.idle, portfolio.net_worth, params["cash"]["target_pct"], 0.0, params["cash"]["max_pct"])


def statement_triggers(portfolio: Portfolio, params: dict) -> list[dict]:
    """What the statement itself flags, whatever the policy: fixed income past its maturity and idle money."""
    matured = matured_holdings(portfolio)
    cash = cash_row(portfolio, params)
    return [
        {"id": "matured_fixed_income", "fired": bool(matured),
         "rule": "A fixed-income holding whose printed maturity precedes the statement date.",
         "items": [{"name": p.name, "maturity": p.maturity.isoformat(), "value": reais(p.value), "idle": p.idle} for p in matured]},
        {"id": "idle_balance", "fired": cash["status"] == "over",
         "rule": (f"Idle money above {params['cash']['max_pct']:g}% of net worth (the house's 'relevant balance', E-09). Idle money "
                  "is the available balance (DEC-25) plus what an approved decision counts with it, such as matured fixed "
                  "income at the amount credited (DEC-26)."),
         "value": reais(cash["value"]), "share_pct": round(cash["share_pct"], 2), "threshold_pct": params["cash"]["max_pct"],
         "available_balance": reais(portfolio.printed_balance),
         "other_idle_money": reais(cash["value"] - portfolio.printed_balance)},
    ]


def exposure_limits(holdings: list[Holding], net_worth: int, cfg: dict) -> list[dict]:
    """XP's best-practice limits (p. 21), added up by issuer. A holding whose issuer cannot be read is 'unknown',
    never 'ok': the sum is what the limit is about, and an unread issuer could be shared with another holding."""
    credit = [h for h in holdings if h.private_credit]
    credit_total = sum(h.value for h in credit)
    limits = [{"id": "private_credit_total", "limit_pct": cfg["private_credit_total_pct"], "value": reais(credit_total),
               "share_pct": round(100 * credit_total / net_worth, 2),
               "status": "breached" if 100 * credit_total / net_worth > cfg["private_credit_total_pct"] else "ok",
               "holdings": [h.name for h in credit]}]
    groups: dict[tuple[str, str | None], list[Holding]] = {}
    for h in holdings:
        kind = "fgc_per_conglomerate" if h.fgc else "private_credit_single_issuer" if h.private_credit and h.wrapper == "fixed_income" else None
        if kind:
            groups.setdefault((kind, issuer_of(h.name) or f"unread issuer: {h.name}"), []).append(h)
    for (kind, issuer), members in groups.items():
        total = sum(h.value for h in members)
        known = not issuer.startswith("unread issuer")
        if kind == "fgc_per_conglomerate":
            over = total > cents(cfg["fgc_per_conglomerate_brl"])
            entry = {"limit": cfg["fgc_per_conglomerate_brl"],
                     "note": "added up by issuer; the FGC counts per conglomerate, which the house data does not map"}
        else:
            over = 100 * total / net_worth > cfg["private_credit_single_issuer_pct"]
            entry = {"limit_pct": cfg["private_credit_single_issuer_pct"], "share_pct": round(100 * total / net_worth, 2)}
        limits.append({"id": kind, "issuer": issuer, "holdings": [h.name for h in members], "value": reais(total), **entry,
                       "status": "breached" if over else "ok" if known else "unknown"})
    return limits


def holding_for(position: Position, rule: dict | None, reference_date: date, params: dict, criteria: dict) -> Holding:
    names = params["classification"]
    # A holding counted as idle money is no longer a deposit or a credit: it stays out of the exposure limits.
    fgc = position.wrapper == "fixed_income" and not position.idle and bool(re.search(names["fgc_name"], position.name))
    private_credit = not position.idle and (
        bool(re.search(names["private_credit_name"], position.name)) if position.wrapper == "fund"
        else position.wrapper == "fixed_income" and not fgc and not GOVERNMENT_BOND.search(position.name))
    rule = rule or {}
    h = Holding(position.name, position.wrapper, "cash" if position.idle else rule["class"], private_credit, fgc, position.value,
                class_source=rule.get("source", ""), redemption_pt=rule.get("redemption_pt", ""),
                mandate_pt=rule.get("mandate_pt", ""))
    if position.wrapper == "fixed_income":
        h.maturity = position.maturity
        when = f"matured on {h.maturity:%d/%m/%Y}" if h.maturity and h.maturity < reference_date else "set apart by an approved decision"
        if position.idle and position.settled:
            # Available money by premise: never traded, and nothing for the advisor's list.
            h.action, h.note = "idle", f"{when} and counted as available money at the amount credited, settled by premise"
        elif position.idle:
            h.blocked = (f"{when} and counted as available money at the amount credited: the advisor confirms the "
                         "settlement before the balance proposal is carried out")
        elif h.maturity is None:
            h.blocked = "maturity date unreadable in the statement"
        elif h.maturity < reference_date:
            h.blocked = f"{when} and still valued as an investment: the advisor confirms where it is before any trade"
        h.fit_basis = f"the profile asks for {criteria['min_rating']} or better; the rating of what the client holds is not checked"
    elif position.wrapper == "stock":
        info = params["stocks"].get(position.name, {})
        h.blocked = info.get("blocked")
        h.research = info.get("research", "none")
        if "stock" not in criteria["products"]:  # whether the profile's list is exclusive is the advisor's
            h.fit_basis = "stocks are not among the profile's products"
        elif criteria["stocks_pay_dividends"]:
            h.fit = info.get("profile_fit", "undetermined")
            h.fit_basis = info.get("fit_basis", "no dividend evidence in the house data")
        else:
            h.fit, h.fit_basis = "adherent", "the profile takes stocks and asks for no dividends"
    else:
        h.fit_basis = ("the composition is unknown" if "fund" in criteria["products"]
                       else "funds are not among the profile's products, and the composition is unknown")
        h.fit_basis += f"; redemption: {h.redemption_pt}" if h.redemption_pt else "; the redemption terms are unknown"
    return h


# ---- the product of each destination (DEC-39, DEC-41) ----------------------------------------------------------------

def equivalent_rate(item: dict, instruments: dict) -> tuple[str, float]:
    """The rate the third step ranks, on one basis per indexer. XP's gross-up is already the tax-free equivalent; a
    Selic-linked rate becomes a share of the CDI with the CDI of the list's date (the Selic of that day is the same)."""
    if item["indexer"] == "selic":
        cdi = (1 + instruments["cdi_on_list_date"]["pct_per_day"] / 100) ** 252 - 1
        return "cdi", 100 * ((1 + cdi) * (1 + item["gross_up"] / 100) - 1) / cdi
    return item["indexer"], item["gross_up"]


def why_not(item: dict, amount: int, ctx: dict) -> str:
    """Why an instrument of the list cannot take the class's money, or '' when it can (DEC-41, steps 1 and 2).

    amount is the most the class can receive this month (the smaller of its gap and the money the month moves), so the
    limit lines are checked against that worst case. The products chosen before it, for other classes, count beside it:
    together they take at most the money the month moves (budget)."""
    criteria, horizon, params = ctx["criteria"], ctx["horizon"], ctx["params"]
    fields = STEP_FIELDS + (("liquidity",) if "liquidity" in horizon else ())
    missing = [f for f in fields if item.get(f) in (None, "")]
    if missing:
        return f"not read at the source: {', '.join(missing)}"
    if params["instruments"]["wrapper"] not in criteria["products"]:
        return "fixed income is not among the profile's products"
    government = item["rating"] == "government"
    if not government:
        rank, floor = rating_rank(item["rating"]), rating_rank(criteria["min_rating"])
        if rank is None:
            return f"no rating ({item['rating']}); the profile asks for {criteria['min_rating']} or better"
        if rank > floor:
            return f"rated {item['rating']}, below the profile's {criteria['min_rating']}"
    if INVESTOR_LEVEL[item["investor"]] > INVESTOR_LEVEL[criteria["investor"]]:
        return f"for {item['investor']} investors; the client is {criteria['investor']}"
    if "liquidity" in horizon and item["liquidity"] not in horizon["liquidity"]:
        return f"liquidity {item['liquidity']}; the profile takes only {', '.join(horizon['liquidity'])}"
    maturity = date.fromisoformat(item["maturity"])
    if maturity <= ctx["reference_date"]:
        return f"matured on {maturity:%d/%m/%Y}"
    if "max_years" in horizon and maturity.year > ctx["reference_date"].year + horizon["max_years"]:
        return f"matures in {maturity.year}, beyond the profile's {horizon['max_years']} years"
    cfg, net_worth, issuer = params["limits"], ctx["net_worth"], issuer_of(item["name"])
    added = lambda counts: min(amount + sum(h.value for h in ctx["chosen"] if counts(h)), ctx["budget"])  # noqa: E731
    if re.search(params["classification"]["fgc_name"], item["name"]):
        same = lambda h: h.fgc and issuer_of(h.name) == issuer  # noqa: E731
        if sum(h.value for h in ctx["holdings"] if same(h)) + added(same) > cents(cfg["fgc_per_conglomerate_brl"]):
            return f"the FGC line of {cfg['fgc_per_conglomerate_brl']:,.0f} per issuer would be passed"
    elif not government:
        credit = sum(h.value for h in ctx["holdings"] if h.private_credit)
        if 100 * (credit + added(lambda h: h.private_credit)) / net_worth > cfg["private_credit_total_pct"]:
            return (f"private credit would pass XP's {cfg['private_credit_total_pct']:g}% of net worth "
                    f"(the portfolio holds {100 * credit / net_worth:.2f}%)")
        same = lambda h: h.private_credit and issuer_of(h.name) == issuer  # noqa: E731
        if 100 * (sum(h.value for h in ctx["holdings"] if same(h)) + added(same)) / net_worth > cfg["private_credit_single_issuer_pct"]:
            return f"one issuer would pass XP's {cfg['private_credit_single_issuer_pct']:g}% of net worth"
    return ""


def choose(key: str, amount: int, ctx: dict, horizon: dict | None = None, keep=lambda item: True) -> dict:
    """The instrument of the class, or the typed reason there is none. horizon replaces the profile's (the second
    destination asks for money redeemable on the day); keep narrows the list."""
    params, criteria = ctx["params"], ctx["criteria"]
    label = params["classes"][key]["label"]
    out = {"class": key, "instrument": None, "reason": "", "detail": "", "candidates": []}
    products = params["classes"][key]["products"]
    if not set(products) & set(criteria["products"]):
        held = [h.name for h in ctx["holdings"] if h.asset_class == key]
        kinds = " and ".join(p.replace("_", " ") + "s" for p in products)
        out.update(reason="type_absent_from_profile", detail=f"{kinds} are not among the profile's products",
                   question=(f"{label}: {kinds} are not among the profile's products"
                             + (f", yet the client holds {', '.join(held)}" if held else "") + ". Is the profile's list exclusive?"))
        return out
    listed = [item for item in params["instruments"]["list"] if item["class"] == key and keep(item)]
    if not listed:
        out.update(reason="no_instrument", detail="no instrument of this class in XP's recommended list of the month")
        return out
    inner = {**ctx, "horizon": ctx["horizon"] if horizon is None else horizon}
    out["candidates"] = [{"name": item["name"], "why_not": why_not(item, amount, inner)} for item in listed]
    eligible = [item for item, c in zip(listed, out["candidates"]) if not c["why_not"]]
    if not eligible:
        out.update(reason="instrument_failed_filter", detail="; ".join(f"{c['name']}: {c['why_not']}" for c in out["candidates"]))
        return out
    rates = {item["name"]: equivalent_rate(item, params["instruments"]) for item in eligible}
    if len({basis for basis, _ in rates.values()}) > 1:
        out.update(reason="rates_not_comparable", detail=f"eligible instruments on different indexers: {', '.join(rates)}")
        return out
    out["instrument"] = max(eligible, key=lambda item: rates[item["name"]][1])  # a tie keeps the list's order
    return out


def leg_for(key: str, amount: int, item: dict | None, second: dict | None) -> dict:
    """One leg of a proposal with its product. A product with a term holds only if the money can stay until it
    matures; 'otherwise' names the product redeemable on the day that takes the money if not."""
    if item is None:  # the proceeds of a sale with no product to go to stay in the balance
        return {"class": "cash", "amount": amount, "instrument": None, "rate_pt": "", "rating": None, "until": None, "otherwise": None,
                "liquidity": None}
    # DEC-41 uses duration for the recommended horizon only. Even the cash vehicle matures.
    term = item["duration_years"] > 0
    liquidity = item.get("liquidity")
    return {"class": key, "amount": amount, "instrument": item["name"], "rate_pt": item["rate_pt"], "rating": item["rating"],
            "until": date.fromisoformat(item["maturity"]).year if term else None,
            "otherwise": second["name"] if term and second and second is not item else None,
            "maturity": item["maturity"], "liquidity": liquidity,
            "alternative": {"instrument": second["name"], "maturity": second["maturity"], "liquidity": second["liquidity"]}
                           if term and second and second is not item else None,
            "early_exit": {"D+0": "same_day", "market": "subject_to_market",
                           "at_maturity": "no_registered_early_exit"}.get(liquidity),
            "early_price_risk": True if liquidity == "market" else item.get("early_price_risk"),  # sold at the market's price
            "purpose": "cash_management" if item is second else "class_shortfall"}


def allocate(amount: int, needs: dict[str, int], order: list[str]) -> tuple[list[tuple[str, int]], int]:
    """Give money to the largest remaining need first; returns (class, amount) pairs and the amount left over."""
    pairs = []
    for key in sorted((k for k, n in needs.items() if n > 0), key=lambda k: (-needs[k], order.index(k))):
        if amount <= 0:
            break
        take = min(amount, needs[key])
        pairs.append((key, take))
        needs[key] -= take
        amount -= take
    return pairs, amount


def not_run(reason: str, triggers: list[dict], policy: str | None = None) -> dict:
    return {"status": "not_run", "reason": reason, "policy": policy, "classes": [], "holdings": [], "allocation_after": [],
            "allocation_alternative": None, "instruments": [], "triggers": triggers, "limits": [], "proposals": [],
            "advisor_pending": [{"topic": "recommendation not run", "amount": None, "reason": "not_run", "detail": reason,
                                 "next_step": "the advisor proposes adjustments in the conversation"}],
            "considerations": []}


NEXT_STEP = {
    "class_above_band": "review these holdings with the client at the next contact",
    "type_absent_from_profile": "the advisor decides, after the question below",
    "no_instrument": "no suggestion this month",
    "instrument_failed_filter": "no suggestion this month",
    "rates_not_comparable": "the advisor chooses the product",
    "no_money_left": "none this month",
}


def recommend(portfolio: Portfolio, profile_class: str, params: dict, criteria: dict, cash_reserve: float | None = None) -> dict:
    """cash_reserve: balance the client has committed, in reais; None means unknown, and the band ceiling applies."""
    triggers = statement_triggers(portfolio, params)
    policy = params["profile_policy"]["map"].get(profile_class)
    horizon = params["horizon"]["by_profile"].get(profile_class)
    if policy is None or horizon is None:
        return not_run(f"no XP policy or horizon mapped to the profile {profile_class!r}", triggers)
    # XP's policy and list are taken as current on the statement's date, whatever month it is ('premise' in the house data).
    labels = params["classes"]
    order = list(labels)
    targets, bands = params["policies"]["targets_pct"][policy], params["policies"]["bands_pct"][policy]
    net_worth = portfolio.net_worth
    if net_worth <= 0:
        return not_run("the portfolio has no positive value on the position date", triggers, policy)

    # Class, data status, profile fit and research of each holding. The printed balance is not a holding: it enters the
    # balance's row and the balance proposal only.
    holdings = []
    for position in portfolio.positions:
        if position.wrapper == "cash":
            continue
        rule = None if position.idle else classify(position, params["classification"])
        if rule is None and not position.idle:
            return not_run(f"no asset class for {position.name}: the class rules do not cover it", triggers, policy)
        holdings.append(holding_for(position, rule, portfolio.reference_date, params, criteria))

    # Weight of each class in net worth against the policy's band.
    rows = {k: band_row(k, sum(h.value for h in holdings if h.asset_class == k), net_worth, targets[k], *bands[k]) for k in order}
    idle = portfolio.idle
    balance = cash_row(portfolio, params)
    limits = exposure_limits(holdings, net_worth, params["limits"])

    # What each holding gets. A holding that does not fit the profile is sold in any class unless research says buy
    # (then a person decides); in a class above its band, the others follow the rule's order up to the excess.
    excess = {k: r["excess"] for k, r in rows.items()}
    sales: list[tuple[Holding, int]] = []
    for h in holdings:
        if h.blocked:
            h.action, h.note = "fix", h.blocked
        elif h.fit == "not_adherent" and h.research == "buy":
            h.action, h.note = "review", f"profile and research disagree ({h.fit_basis})"
        elif h.fit == "not_adherent":
            h.action, h.reason, h.note = "sell", "profile_fit", f"does not fit the profile: {h.fit_basis}"
            sales.append((h, h.value))
            excess[h.asset_class] = max(0, excess[h.asset_class] - h.value)
    for wanted in ("sell", "neutral", "none"):  # a sell call acts in any class; the others only up to an excess
        for h in holdings:
            if h.action != "keep" or h.fit != "adherent" or h.research != wanted:
                continue
            if wanted != "sell" and not excess[h.asset_class]:
                continue
            amount = h.value if wanted == "sell" else min(h.value, excess[h.asset_class])
            h.action = "sell" if amount == h.value else "reduce"
            h.reason, h.note = ("research_sell", "research says sell") if wanted == "sell" else ("class_excess", "class above its band")
            sales.append((h, amount))
            excess[h.asset_class] -= min(amount, excess[h.asset_class])
    for h in holdings:
        if h.action != "keep":
            continue
        if h.fit == "undetermined":
            h.action, h.note = "wait", h.fit_basis
        elif h.research == "buy":
            h.note = "research says buy: the last to reduce"

    # What the month moves: the idle money above the ceiling, or above what the client has committed, and the proceeds of
    # the sales. A class can receive at most the smaller of its gap and that budget, and each product's limit lines are
    # checked against that amount: against the whole gap, a product that the month's money fits would drop out.
    reserve = cents(cash_reserve) if cash_reserve is not None else 0
    ceiling = round(params["cash"]["max_pct"] / 100 * net_worth)
    relevant = idle > ceiling  # a balance worth a proposal (E-09)
    free = idle - max(ceiling, reserve)
    proceeds = sum(amount for _, amount in sales)
    budget = max(free, 0) + proceeds

    # The product of each class below its band, and the product redeemable on the day: it takes the money whose term
    # fails, the proceeds no class needs and the balance the proposal leaves.
    ctx = {"params": params, "criteria": criteria, "horizon": horizon, "holdings": holdings, "net_worth": net_worth,
           "reference_date": portfolio.reference_date}
    # The class furthest below its band chooses first, as it is the first to receive. Two products of one issuer add up
    # against the same limit line, so each choice counts the ones made before it.
    picked, chosen = {}, []
    for k in sorted((k for k, r in rows.items() if r["gap"] > 0), key=lambda k: (-rows[k]["gap"], order.index(k))):
        most = min(rows[k]["gap"], budget)
        picked[k] = choose(k, most, {**ctx, "chosen": chosen, "budget": budget})
        if picked[k]["instrument"]:
            product = Position(picked[k]["instrument"]["name"], "fixed_income", most)
            chosen.append(holding_for(product, {"class": k}, portfolio.reference_date, params, criteria))
    choices = {k: picked[k] for k in rows if k in picked}
    everything = max(idle, 0) + proceeds
    same_day = choose("post_fixed", everything, {**ctx, "chosen": [], "budget": everything}, horizon={"liquidity": ["D+0"]},
                      keep=lambda item: item.get("duration_years") == 0)
    second = same_day["instrument"]

    # Free balance first, then the proceeds of each sale, each to the class furthest below its band that has a product.
    needs = {k: (r["gap"] if choices.get(k, {}).get("instrument") else 0) for k, r in rows.items()}
    advisor_pending = []

    def pending(topic: str, amount: int | None, reason: str, detail: str, next_step: str | None = None, **extra) -> None:
        advisor_pending.append({"topic": topic, "amount": None if amount is None else reais(amount), "reason": reason,
                                "detail": detail, "next_step": next_step or NEXT_STEP.get(reason, ""), **extra})

    if cash_reserve is not None and reserve > idle:
        pending("reported expenses exceed available balance", reserve - idle, "cash_shortfall",
                "reported commitments exceed the balance even before investing",
                "confirm dates and funding before executing any proposal")

    def legs_of(pairs: list[tuple[str, int]]) -> list[dict]:
        return [leg_for(key, amount, choices[key]["instrument"], second) for key, amount in pairs]

    proposals = []
    # All the idle money above the ceiling goes to the classes below their bands, the matured holding's included (DEC-26).
    balance_pairs = allocate(free, needs, order)[0] if free > 0 else []
    # The largest sales first: one left for later takes no destination from a sale the letter carries.
    for h, amount in sorted(sales, key=lambda sale: -sale[1]):
        pairs, left = allocate(amount, needs, order)
        legs = legs_of(pairs)
        if left:  # no class needs it: the product redeemable on the day, as XP indicates for cash management
            legs.append(leg_for("post_fixed", left, second, second))
            if second is None:
                pending(f"proceeds of {h.name} without a product", left, "instrument_failed_filter", same_day["detail"] or same_day["reason"],
                        "the money stays in the balance until the advisor chooses")
        proposals.append({"kind": h.action, "holding": h.name, "amount": amount, "legs": legs, "reason": h.reason,
                          "fit_basis": h.fit_basis, "asset_class": h.asset_class})

    # What the balance proposal leaves in the account goes to the product redeemable on the day: the balance earns
    # nothing (DEC-25), and money available on the day is what a commitment or an emergency needs. It stays inside
    # post-fixed's band; what would pass the ceiling stays in the balance, on the advisor's list. It is decided after
    # the sales, and counts the ones the letter carries beside it, so it does not take the place their proceeds go to.
    if relevant:
        legs = legs_of(balance_pairs)
        rest = idle - sum(amount for _, amount in balance_pairs)
        liquid = 0
        if second is not None:
            carried = [leg for p in proposals[:MAX_PROPOSALS - 1] for leg in p["legs"]]
            into = sum(leg["amount"] for leg in [*legs, *carried] if leg["class"] == "post_fixed")
            room = round(bands["post_fixed"][1] / 100 * net_worth) - rows["post_fixed"]["value"] - into
            liquid = min(rest, max(room, 0))
        if liquid:
            same = next((leg for leg in legs if leg["instrument"] == second["name"]), None)
            if same:
                same["amount"] += liquid
            else:
                legs.append(leg_for("post_fixed", liquid, second, second))
        applied = sum(leg["amount"] for leg in legs)
        if legs:
            proposals.append({"kind": "apply_balance", "amount": applied, "legs": legs, "keep": idle - applied})
        if rest > liquid:
            pending("balance left in the account", rest - liquid, "no_instrument",
                    ("no product redeemable on the day passes the profile: " + (same_day["detail"] or same_day["reason"]))
                    if second is None else "post-fixed would pass the top of its band", "keep it in the balance this month")

    # The two largest go to the letter; everything else goes to the advisor, with its reason and next step.
    proposals.sort(key=lambda p: -p["amount"])
    letter_props = proposals[:MAX_PROPOSALS]
    for p in proposals[MAX_PROPOSALS:]:
        pending(f"further proposal: {p['kind']} {p.get('holding', 'balance')}", p["amount"], "beyond_two_proposals",
                "beyond the two proposals a letter carries", "carry it to the conversation or the next letter")

    # The allocation the letter's proposals lead to, with every amount at the position date's value. The advisor's list
    # measures each class here: a proposal left for later moves no money this month.
    before = rows | {"cash": balance}
    after = {k: r["value"] for k, r in before.items()}
    for p in letter_props:
        after["cash" if p["kind"] == "apply_balance" else p["asset_class"]] -= p["amount"]
        for leg in p["legs"]:
            after[leg["class"]] += leg["amount"]
    projected = {k: band_row(k, after[k], net_worth, r["target_pct"], *r["band_pct"]) for k, r in before.items()}
    for key in rows:
        row, choice = projected[key], choices.get(key)
        if row["excess"]:
            members = [h for h in holdings if h.asset_class == key and h.action in ("wait", "fix", "keep", "review")]
            pending(f"{labels[key]['label']} above its band", row["excess"], "class_above_band",
                    "; ".join(f"{h.name}: {h.action} ({h.note})" for h in members))
        if choice and row["gap"]:
            found = choice["instrument"]
            pending(f"{labels[key]['label']} below its band", row["gap"], "no_money_left" if found else choice["reason"],
                    f"{found['name']} fits the profile; no source of money left in this month's proposals" if found else choice["detail"],
                    **({"question": choice["question"]} if "question" in choice else {}))
    for h in holdings:
        # A class above its band names its holdings; a matured holding sits in no policy class.
        if h.action == "fix" and (h.asset_class not in rows or not projected[h.asset_class]["excess"]):
            pending(h.name, h.value, "data_to_confirm", h.note, "confirm before the proposals are carried out")
    for limit in limits:
        if limit["status"] == "breached" and limit["id"] == "private_credit_total":
            pending("private credit above XP's best practice", cents(limit["value"]), "limit_breached",
                    (f"{limit['share_pct']:.2f}% of net worth against {limit['limit_pct']:g}%: "
                     f"{', '.join(limit['holdings'])}; no composition or redemption terms to act on"),
                    "check the funds' composition and redemption terms")
        elif limit["status"] != "ok":
            pending(f"{limit['id']}: {limit['issuer']}", cents(limit["value"]),
                    "limit_breached" if limit["status"] == "breached" else "data_to_confirm",
                    "above XP's best practice" if limit["status"] == "breached" else "issuer not read", "check by hand")

    def money(p: dict) -> dict:
        out = {**p, "amount": reais(p["amount"]), "legs": [{**leg, "amount": reais(leg["amount"])} for leg in p["legs"]]}
        if "keep" in p:
            out["keep"] = reais(p["keep"])
        return out

    # Where the same proposals lead when the money cannot stay until a product's maturity: every leg with a term goes to
    # the product redeemable on the day, so the letter can say its "after" column holds for one road and what the other
    # does to the bands.
    moves = [(leg["class"], "post_fixed", leg["amount"], leg["instrument"], leg["otherwise"])
             for p in letter_props for leg in p["legs"] if leg["otherwise"]]
    alternative = None
    if moves:
        other = dict(after)
        for first, then, amount, _, _ in moves:
            other[first] -= amount
            other[then] += amount
        changed = sorted({key for first, then, *_ in moves if first != then for key in (first, then)}, key=order.index)
        alternative = {
            "moves": [{"from_class": first, "to_class": then, "amount": reais(amount), "from_instrument": a, "to_instrument": b}
                      for first, then, amount, a, b in moves],
            "classes": [{"class": key, "value": reais(other[key]), "share_pct": round(100 * other[key] / net_worth, 2),
                         "status": band_row(key, other[key], net_worth, targets[key], *bands[key])["status"]} for key in changed],
        }
        outside = [c for c in alternative["classes"] if c["status"] != "in"]
        if outside:
            pending("second destination of a proposal", sum(amount for _, _, amount, _, _ in moves), "second_destination",
                    ("if the money cannot stay until the products' maturity, "
                     + "; ".join(f"{labels[c['class']]['label']} would be {c['share_pct']:.2f}% of net worth, "
                                 f"{'above' if c['status'] == 'over' else 'below'} its band" for c in outside)),
                    "confirm the client's horizon before sending")
    if any(leg["until"] and not leg["otherwise"] for p in letter_props for leg in p["legs"]):
        pending("no product redeemable on the day", None, "instrument_failed_filter", same_day["detail"] or same_day["reason"],
                "confirm the client's horizon before sending")

    # The advisor keeps all three considerations. Only the horizon and fund monitoring reach the letter.
    letter = [money(p) for p in letter_props]
    considerations = []
    term_legs = [{"proposal": n, "instrument": leg["instrument"], "until": leg["until"], "otherwise": leg["otherwise"]}
                 for n, p in enumerate(letter, 1) for leg in p["legs"] if leg["until"]]
    if term_legs:
        considerations.append({"id": "horizon", "legs": term_legs})
    for n, p in enumerate(letter, 1):
        # A commitment is paid first from the money available on the day; only what passes it lowers the money that has
        # to stay until a product's maturity.
        held = sum(cents(leg["amount"]) for leg in p["legs"] if leg["until"])
        if p["kind"] == "apply_balance" and (held or cash_reserve is not None):
            on_the_day = sum(cents(leg["amount"]) for leg in p["legs"] if not leg["until"] and leg["liquidity"] == "D+0")
            considerations.append({"id": "commitments", "proposal": n, "amount": reais(held),
                                   "retained": p["keep"], "same_day_investment": reais(on_the_day),
                                   "available_on_the_day": reais(on_the_day + cents(p["keep"])),
                                   "reserve_meets_reported_amount": None if cash_reserve is None else
                                       on_the_day + cents(p["keep"]) >= reserve})
    funds = [h for h in holdings if h.wrapper == "fund" and h.asset_class != "cash"]
    if funds:
        total = sum(h.value for h in funds)
        considerations.append({
            "id": "funds", "value": reais(total), "share_pct": round(100 * total / net_worth, 2),
            "in_profile": "fund" in criteria["products"],
            "classes_outside_band": [k for k in order if rows[k]["status"] != "in" and any(h.asset_class == k for h in funds)],
            "funds": [{"name": h.name, "class": h.asset_class, "value": reais(h.value),
                       "redemption": h.redemption_pt or None, "mandate": h.mandate_pt or None,
                       "private_credit": h.private_credit} for h in funds]})

    return {
        "status": "proposal" if letter else "no_proposal",
        "reason": "" if letter else "no class outside its band has a holding the rule can act on",
        "policy": policy,
        "known_expenses": cash_reserve,
        "classes": [{**r, "value": reais(r["value"]), "gap": reais(r["gap"]), "excess": reais(r["excess"]),
                     "share_pct": round(r["share_pct"], 2)} for r in [*rows.values(), balance]],
        "holdings": [{"name": h.name, "wrapper": h.wrapper, "class": h.asset_class, "class_source": h.class_source,
                      "value": reais(h.value), "private_credit": h.private_credit, "fit": h.fit, "research": h.research,
                      "action": h.action, "reason": h.reason, "note": h.note} for h in holdings],
        "allocation_after": [{"class": k, "value": reais(r["value"]), "share_pct": round(r["share_pct"], 2), "status": r["status"]}
                             for k, r in projected.items()],
        "allocation_alternative": alternative,
        "instruments": [{"class": c["class"], "chosen": c["instrument"]["name"] if c["instrument"] else None,
                         "reason": c["reason"], "candidates": c["candidates"]}
                        for c in [*choices.values(), {**same_day, "class": "same_day"}]],
        "triggers": triggers, "limits": limits, "proposals": letter, "advisor_pending": advisor_pending,
        "considerations": considerations,
    }
