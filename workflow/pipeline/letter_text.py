"""The facts the writer words the letter from, and the few texts code prints as they are (DEC-42).

Code owns what is fixed: every figure, the proposals table (movement, amount, destination), the rule's conditions and
the sentence printed when there is no proposal. The model writes the prose from the facts below, each figure by marker
(DEC-20): a marker is a name the writer types in double square brackets and code replaces with its value.

Each section of the letter gets its own facts, so the writer sees what it may say where:
  overview    the month's result and the available balance;
  portfolio   the page's position table, row by row, with a marker for each figure it prints;
  scenario    per theme of the macro report, the part of the portfolio it speaks to and what the client holds (DEC-38);
              the projections come from the verified table, in the graph (scenario_check.mjs);
  proposals   each proposal as the table prints it, with why the rule acts and what each destination is for;
  before      holding periods, access terms, price risks and alternatives for the client;
  monitoring  residual exposures, fund mandates and redemption terms.
"""

from __future__ import annotations

import re
import unicodedata

import recommend
from letter_format import brl, join_pt, pct_target, share
from case_inputs import InputError

# Engine facts the overview may state, by the marker name the writer uses.
ENGINE_MARKERS = {"covered_return": "invested_return", "covered_gain": "invested_gain", "account_return": "net_worth_return",
                  "benchmark:CDI": "cdi_return", "benchmark:IBOV": "ibov_return"}
NO_PROPOSAL_PT = "Esta carta não propõe movimentações na sua carteira."
# The operation as a fact, not as the table's wording, which the rationale would repeat. (kind, something is kept)
ACTIONS = {("apply_balance", False): "apply_entire_balance", ("apply_balance", True): "apply_part_of_balance",
           ("sell", False): "sell_entire_holding", ("reduce", True): "sell_part_of_holding"}


def m(value: str, label: str) -> dict:
    return {"value": value, "label": label}


def holding_keys(printed: dict[str, str]) -> dict[str, str]:
    """The marker prefix of each holding of the statement, from the first words of its printed name: as many as tell it
    from the others.

    The writer copies markers, so a prefix that says whose figure it is keeps one holding's name apart from another's
    return. The words are joined: no prefix is the start of another one's marker."""
    words = {holding: re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", printed[holding]).encode("ascii", "ignore").decode().lower())
             for holding in sorted(printed)}
    keys = {}
    for holding, own in words.items():
        size = next((n for n in range(1, len(own) + 1) if sum(other[:n] == own[:n] for other in words.values()) == 1), None)
        key = first = "holding_" + "".join(own[:size])
        # Two rows can print one name, as two stocks that became one ticker. A number keeps each row's figures its own.
        copies = 1
        while key in keys.values():
            copies += 1
            key = f"{first}x{copies}"
        keys[holding] = key
    return keys


def prose_names(names) -> dict[str, str]:
    """Each holding as a sentence can carry it: a fund without the legal suffix its table row prints. Two that would then
    read the same keep their whole names."""
    short = {name: re.sub(r"(?:\s+Advisory)?\s+(?:FIC|FIA|FIM|FIRF|FIDC)\b.*$", "", name) for name in names}
    return {name: own if list(short.values()).count(own) == 1 else name for name, own in short.items()}


def portfolio_facts(table: dict | None, holding_refs: dict[str, str], classes: dict) -> dict:
    """The page's position table as data: the rows the client reads, in the page's order, and a marker for each figure.

    The writer, the check and the reviewer read these same strings, so the prose cannot state a figure of a class or a
    holding that differs from the page. A cell the page prints as not available is None and has no marker, and the row
    brings the page's note on it. A holding valued by premise enters the totals at that value: its zero is no result."""
    rows, markers = [], {}

    def cells(row: dict) -> dict:
        known = lambda key: row.get(key) if any(c.isdigit() for c in row.get(key) or "") else None  # noqa: E731
        measured = lambda key: None if row.get("premise") else known(key)  # noqa: E731
        distance = known("refpct")
        return {"name": row["name"], "weight": known("pct"), "return": known("ret"), "result": measured("gain"), "contribution": measured("contrib"),
                "against": distance and f"{distance} {'em relação ao' if distance.endswith('p.p.') else 'do'} {row['ref']}",
                **({"note": table["notes"][int(row["retNote"]) - 1]} if row.get("retNote") else {})}

    names = prose_names(row["name"] for row in (table or {}).get("rows", []) if row["kind"] == "asset")
    for row in (table or {}).get("rows", []):
        # A total has its own markers in the overview. A class the policy does not know has no name to cite it by.
        key = {"asset": holding_refs.get(row.get("key")), "class": row.get("key") and f"class_{row['key']}"}.get(row["kind"])
        own = cells(row)
        rows.append({"kind": row["kind"], "key": key, **own, **({"phrase": classes[row["key"]]["phrase_pt"]} if key and row["kind"] == "class" else {}),
                     **({"groups": [{**cells(group), "count": group["count"]} for group in row["groups"]]} if "groups" in row else {})})
        if not key:
            continue
        name = row["name"]
        labels = {"share" if row["kind"] == "class" else "weight": ("weight", f"Weight of {name} in net worth on the position date"),
                  "return": ("return", f"Return of {name} in the month"),
                  "result": ("result", f"Financial result of {name} in the month, in reais"),
                  "against": ("against", f"Return of {name} against its reference in the month"),
                  "contribution": ("contribution", f"Contribution of {name} to the month's return, on opening net worth")}
        if row["kind"] == "asset":
            markers[f"{key}_name"] = m(names[name], "Holding in the position table")
        # The table's column carries the unit in its head. A sentence needs it beside the figure.
        shown = {**own, "result": own["result"] and re.sub(r"^(−?)", r"\1R$ ", own["result"])}
        markers |= {f"{key}_{suffix}": m(shown[cell], label) for suffix, (cell, label) in labels.items() if shown[cell]}
    return {"rows": rows, "markers": markers}


def destination_pt(leg: dict, money) -> str:
    """One leg of a proposal as the table's destination cell: product, rate, liquidity and amount."""
    if leg["instrument"] is None:
        return f"saldo disponível, até definirmos o produto na conversa: {money(leg['amount'])}"
    day = ", resgate no mesmo dia" if not leg["until"] and leg.get("liquidity") == "D+0" else ""
    return f"{leg['instrument']} ({leg['rate_pt']}{day}): {money(leg['amount'])}"


def objective_pt(leg: dict, params: dict) -> str:
    """What one destination is for: the table's cell, and the purpose both Chats read."""
    if leg["instrument"] is None:
        return "Aguardar definição do produto"
    if leg["purpose"] == "cash_management":
        return "Liquidez para o curto prazo"
    return {"inflation": "Proteção contra a inflação", "post_fixed": "Reforço da parcela pós-fixada"}.get(
        leg["class"], f"Reforço em {params['classes'][leg['class']]['phrase_pt']}")


def proposals_table(rule: dict) -> dict:
    """The proposals as the letter prints them: one row each, code's; the model adds only the rationale."""
    money = lambda value: brl(recommend.cents(value))  # noqa: E731
    if rule["status"] != "proposal":
        return {"intro": None, "rows": [], "none": NO_PROPOSAL_PT}
    rows = []
    for n, p in enumerate(rule["proposals"], 1):
        if p["kind"] == "apply_balance":
            movement = "Aplicação de parte do saldo disponível" if p["keep"] else "Aplicação do saldo disponível"
        else:
            movement = f"{'Venda integral' if p['kind'] == 'sell' else 'Redução'} de {p['holding']}"
        legs = [destination_pt(leg, money) for leg in p["legs"]]
        if p.get("keep"):
            legs.append(f"mantido em conta: {money(p['keep'])}")
        rows.append({"n": n, "movement": movement, "amount": money(p["amount"]), "destination": "; ".join(legs)})
    return {"intro": ("Com base no seu perfil de investidor, na composição atual da sua carteira e nas diretrizes de alocação "
                      "da XP, apresentamos nossas recomendações de investimento e as principais ponderações a serem "
                      "consideradas em eventuais decisões."),
            "rows": rows, "none": None}


def class_markers(rows: dict, params: dict, net: int, policy: str, keys) -> dict:
    """Weight, target and band of each class the facts speak of, on the position date."""
    out = {}
    for key in dict.fromkeys(keys):
        if key not in rows or key == "cash":
            continue
        row, label = rows[key], params["classes"][key]["phrase_pt"]
        low, high = row["band_pct"]
        out |= {f"class_{key}_share": m(share(recommend.cents(row["value"]), net), f"Weight of {label} in net worth on the position date"),
                f"class_{key}_target": m(pct_target(row["target_pct"]), f"Target for {label} in XP's {policy} policy"),
                f"class_{key}_band": m(f"{pct_target(low)} a {pct_target(high)}", f"Band for {label} in XP's {policy} policy"),
                f"class_{key}_ceiling": m(pct_target(high), f"Top of the band for {label}")}
    return out


def overview_facts(returns: dict, block: dict, portfolio, period: str) -> dict:
    """The month's result and the available balance: markers and plain facts. Where the result came from is in
    portfolio_facts.

    The figures of the result are the engine's publishable facts that its own result sentences cite (E-15); the
    engine's other sentences, premises and caveats, go to the notes whole (facts.py)."""
    if block["status"] == "withheld":
        return {"markers": {}, "facts": []}
    shown = {f["id"]: f for f in returns["facts"] if f["publishable"] and not f["id"].startswith("scenario:")}
    cited = {fid for w in returns.get("wording", []) for fid in w.get("uses", [])}
    def label(fid):
        # The engine names the amount a gain. The marker's label says what it measures whatever its sign.
        text = shown[fid]["label_pt"].replace("ganho", "resultado em reais", 1) if fid == "covered_gain" else shown[fid]["label_pt"]
        return text + ("" if "período" in text else ", no mês")
    markers = {name: m(shown[fid]["display"], label(fid)) for fid, name in ENGINE_MARKERS.items() if fid in shown and fid in cited}
    total = block["status"] == "total"
    facts = [f"The month's result is measured on {'the amount invested' if total else 'the part with a public price only'}."]
    # Bind the subject to each return. A bare percentage cannot identify its denominator.
    if "invested_return" in markers:
        subject = "o valor investido" if total else "o valor medido da sua carteira"
        markers["invested_result"] = m(f"{subject} rendeu {markers['invested_return']['value']}",
                                       "Return excluding idle money" if total else "Return of the measured part only: the positions with a public price")
    if "cdi_return" in markers:
        markers["cdi_move"] = m("o CDI acumulou " + markers["cdi_return"]["value"].lstrip("+"), "Monthly CDI")
    if "ibov_return" in markers:
        change = shown["benchmark:IBOV"]["value"]
        verb = "subiu" if change > 0 else "caiu" if change < 0 else "variou"
        markers["ibov_move"] = m(f"o Ibovespa {verb} " + markers["ibov_return"]["value"].lstrip("+-−"), "Monthly Ibovespa")
    if "net_worth_return" in markers:
        facts = ["Investment return excludes cash. Net worth return includes it. "
                 "Contributions are gains divided by opening net worth, in percentage points."]
        result = f"Em {period.split()[0]}, seu patrimônio apresentou rentabilidade de {shown['account_return']['display'].lstrip('+')}"
        gain = shown.get("account_gain")
        if gain:
            amount = gain["display"].replace("-", "").replace("−", "")
            kind = "um ganho" if gain["value"] > 0 else "uma perda" if gain["value"] < 0 else "um resultado"
            result += f", equivalente a {kind} de {amount}"
            markers["net_worth_gain"] = m(gain["display"], "Financial result on net worth, in reais, in the month")
        markers["portfolio_result"] = m(result, "Monthly return and financial result on net worth, including cash")
    if portfolio is None:
        return {"markers": markers, "facts": facts}
    net, idle = portfolio.net_worth, portfolio.idle
    markers |= {"net_worth": m(brl(net), "Net worth on the position date: amount invested plus available balance"),
                "invested": m(brl(net - idle), "Amount invested on the position date")}
    if not idle:  # an empty balance has nothing to say of itself
        return {"markers": markers, "facts": facts}
    markers |= {"available_balance": m(brl(idle), "Available balance on the position date, outside the invested amount"),
                "available_balance_share": m(share(idle, net), "Share of the available balance in net worth on the position date")}
    # What the available balance is made of. A matured holding the case settles is cash like the rest. One it does not
    # settle is named apart, for the advisor to confirm.
    cash_legs = [leg for leg in returns["legs"] if leg["scope"] == "cash" and leg["closing"] is not None]
    in_account = [leg for leg in cash_legs if leg["wrapper"] == "cash"]
    matured = [leg for leg in cash_legs if leg["wrapper"] != "cash"]
    settled = {p.name for p in portfolio.positions if p.settled}
    waiting = [leg for leg in matured if leg["holding"] not in settled]
    amount = lambda legs: brl(sum(recommend.cents(leg["closing"]) for leg in legs))  # noqa: E731
    cash = {"balance": brl(idle), "remunerated": any(leg["gain"] != 0 for leg in cash_legs)}
    cash |= {part: amount(legs) for part, legs in (("account", in_account), ("matured", matured), ("to_confirm", waiting)) if legs}
    if matured and in_account:
        markers["cash_in_account"] = m(cash["account"], "Money in the account, part of the available balance")
    if matured:
        fell_due = {p.maturity for p in portfolio.positions if p.maturity and p.name in [leg["holding"] for leg in matured]}
        cash["matured_on"] = [f"{day:%d/%m/%Y}" for day in sorted(fell_due)]
        how = "counted in" if waiting else "paid out into"
        markers |= {"matured_holding": m(join_pt([leg["holding"] for leg in matured]), f"Matured holding, {how} the available balance"),
                    "matured_amount": m(cash["matured"], f"Net amount of the matured holding, {how} the available balance")}
    return {"markers": markers, "facts": facts, "cash": cash}


def credit_markers(rule: dict, net: int) -> dict:
    """Private credit added up across the classes, against XP's good practice for a portfolio. No band shows this sum."""
    limit = next(row for row in rule["limits"] if row["id"] == "private_credit_total")
    return {"private_credit_share": m(share(recommend.cents(limit["value"]), net), "Weight of private credit in net worth"),
            "private_credit_guide": m(pct_target(limit["limit_pct"]), "The most private credit XP's good practice advises in a portfolio")}


def scenario_links(params: dict, rule: dict, portfolio, overview: dict) -> dict:
    """The parts of the portfolio each theme of the macro report reaches, and what the client holds there (DEC-38).

    A link is a conditional mechanism, never the return of a security or a trade, and cites its part by the references
    the rest of the letter uses. Without a complete position there is no weight to state, and a part whose classes the
    rule did not read gets no link."""
    if portfolio is None:
        return {}
    net = portfolio.net_worth
    rows = {row["class"]: row for row in rule["classes"]}
    links = {}
    for name, link in params["scenario_links"]["parts"].items():
        classes, row, markers = link.get("classes", []), None, {}
        if any(key not in rows for key in classes):
            continue
        value = sum(recommend.cents(rows[key]["value"]) for key in classes)
        if link.get("part") == "available_balance":
            # The rate is set against money that stands idle. A balance that earns interest has a rate of its own.
            value, row = max(portfolio.idle, 0), rows.get("cash")
            if not value or overview["cash"]["remunerated"]:
                continue
            markers = {key: overview["markers"][key] for key in ("available_balance", "available_balance_share")}
        elif link.get("part") == "private_credit":
            value = recommend.cents(next((limit["value"] for limit in rule["limits"] if limit["id"] == "private_credit_total"), 0))
            markers = credit_markers(rule, net) if value else {}
        elif len(classes) == 1:
            row, markers = rows[classes[0]], class_markers(rows, params, net, rule["policy"], classes)
        else:
            # Weights and targets add across classes. Their independent bands do not form one for the group.
            markers = {f"exposure_{name}_share": m(share(value, net), f"Weight of {link['phrase_pt']} in net worth on the position date"),
                       f"exposure_{name}_target": m(pct_target(sum(rows[key]["target_pct"] for key in classes)),
                                                    f"Target for {link['phrase_pt']} in XP's {rule['policy']} policy")}
        if not value and "without" not in link:
            continue
        links[name] = {"about_pt": link.get("phrase_pt") or params["classes"][classes[0]]["phrase_pt"], "held": bool(value),
                       "bears_on": link["bears_on"] if value else link["without"], "vs_band": row and row["status"], "markers": markers}
    return links


def printed_classes(rule: dict) -> list[str]:
    """The classes the allocation table prints: with money now or after the proposals, or outside their band. The rest go to its note."""
    after = {row["class"]: row["value"] for row in rule["allocation_after"]}
    return [row["class"] for row in rule["classes"]
            if row["value"] or row["status"] != "in" or (rule["proposals"] and after[row["class"]])]


def allocation_facts(rule: dict, params: dict, portfolio) -> dict:
    """One class comparison across all proposals. The alternative moves all eligible legs together."""
    if not portfolio or not rule["classes"]:
        return {}
    after = {row["class"]: row for row in rule["allocation_after"]}
    alternative = {row["class"]: row for row in (rule["allocation_alternative"] or {}).get("classes", [])}
    printed = printed_classes(rule)
    def weight(row):
        return share(recommend.cents(row["value"]), portfolio.net_worth)

    out = {}
    for row in rule["classes"]:
        key = row["class"]
        label, phrase = ("Disponibilidades", "saldo disponível") if key == "cash" else (params["classes"][key][k] for k in ("label_pt", "phrase_pt"))
        low, high = row["band_pct"]
        item = {"name": label, "phrase": phrase, "printed": key in printed, "current": weight(row), "held": bool(row["value"]), "status": row["status"],
                "target": pct_target(row["target_pct"]), "band": f"{pct_target(low)} a {pct_target(high)}"}
        if rule["proposals"]:
            projected = after[key]
            delta = recommend.cents(projected["value"]) - recommend.cents(row["value"])
            item.update(after_all=weight(projected), after_status=projected["status"],
                        direction="up" if delta > 0 else "down" if delta < 0 else "unchanged")
        if key in alternative:
            item.update(full_alternative=weight(alternative[key]), alternative_status=alternative[key]["status"])
        out[key] = item
    return out


def kept_in_account(rule: dict) -> dict:
    """What the rule found when part of the balance stays: the product redeemable on the day, whose class has no room left,
    and the classes still below their bands for which no product evaluated passed the criteria."""
    chosen = {row["class"]: row["chosen"] for row in rule["instruments"]}
    short = [row["class"] for row in rule["allocation_after"] if row["status"] == "under"]
    return {"same_day": chosen["same_day"], "without_product": [key for key in short if key in chosen and not chosen[key]]}


def proposal_facts(rule: dict, params: dict, portfolio, table: dict) -> list[dict]:
    """Each proposal as the table prints it, with the facts the writer words its rationale from: the operation, why the
    rule acts (trigger), what stays where it is and what each destination is for. Where each class stands against its
    band is in allocation_facts."""
    if rule["status"] != "proposal":
        return []
    net = portfolio.net_worth
    rows = {row["class"]: row for row in rule["classes"]}
    held = {h["name"]: recommend.cents(h["value"]) for h in rule["holdings"]}
    out = []
    for p, row in zip(rule["proposals"], table["rows"]):
        n = row["n"]
        # What the operation leaves where it is: part of the balance or of the holding. A whole sale leaves nothing.
        kept = recommend.cents(p["keep"]) if p["kind"] == "apply_balance" else held[p["holding"]] - recommend.cents(p["amount"])
        markers, destinations = {}, []
        stock = params["stocks"].get(p.get("holding"), {})
        if p["kind"] == "apply_balance":
            markers |= {"available_balance_share": m(share(portfolio.idle, net), "Share of the available balance in net worth on the position date"),
                        "idle_ceiling": m(pct_target(params["cash"]["max_pct"]), "The most of net worth the house leaves in the available balance")}
        else:
            markers[f"proposal_{n}_holding"] = m(p["holding"], "The holding the proposal sells or reduces")
            if p["reason"] == "profile_fit" and stock.get("fit_basis_pt"):
                markers[f"proposal_{n}_fit"] = m(stock["fit_basis_pt"], "Why the holding does not fit the profile")
        for j, leg in enumerate(p["legs"], 1):
            destinations.append({**leg, "objective": objective_pt(leg, params)})
            if leg["instrument"] is None:  # the proceeds wait in the balance for a product
                continue
            markers |= {f"proposal_{n}_product_{j}": m(leg["instrument"], f"Product of destination {j}"),
                        f"proposal_{n}_rate_{j}": m(leg["rate_pt"], "Rate of that product"),
                        f"proposal_{n}_amount_{j}": m(brl(recommend.cents(leg["amount"])), "Amount that goes to that product"),
                        f"proposal_{n}_weight_{j}": m(share(recommend.cents(leg["amount"]), net), "That amount as a share of net worth")}
            destinations[-1]["weight"] = markers[f"proposal_{n}_weight_{j}"]["value"]
        classes = [leg["class"] for leg in p["legs"] if leg["class"] != "cash"] + ([p["asset_class"]] if p.get("asset_class") else [])
        markers |= class_markers(rows, params, net, rule["policy"], classes)
        out.append({"n": n, "action": ACTIONS[p["kind"], kept > 0], "movement": row["movement"], "amount": row["amount"], "destination": row["destination"],
                    "kept": {"amount": brl(kept), "weight": share(kept, net),
                             **(kept_in_account(rule) if p["kind"] == "apply_balance" else {})} if kept else None,
                    "destinations": destinations, "trigger": p.get("reason", p["kind"]),
                    "research": stock.get("research"), "research_label": stock.get("research_label_pt"),
                    "markers": markers})
    return out


def horizon_text(rule: dict) -> str:
    """State registered terms even if the writer omits one. Several proposals can use the same product."""
    terms = {leg["instrument"]: leg for proposal in rule["proposals"] for leg in proposal["legs"] if leg["until"]}
    risks, access = [], []
    for name, leg in terms.items():
        maturity = f"no vencimento, em {leg['until']}"
        if leg["early_price_risk"]:
            risks.append(f"A rentabilidade contratada de {name} pressupõe manter o título até o vencimento, em {leg['until']}. "
                         "O preço de mercado pode oscilar diariamente e a venda antecipada pode resultar em perdas.")
        if leg["early_exit"] == "no_registered_early_exit":
            access.append(f"{name} rende {leg['rate_pt']} e só permite resgate {maturity}.")
        elif leg["early_exit"] == "subject_to_market":
            access.append(f"Em {name}, a venda antes do vencimento, em {leg['until']}, depende do mercado.")
        elif leg["early_exit"] == "same_day":
            if not leg["early_price_risk"]:
                access.append(f"{name} vence em {leg['until']} e permite resgate no mesmo dia.")
        else:
            access.append(f"{name} vence em {leg['until']}. Precisamos confirmar a liquidez antes do vencimento.")
    sections = ["Risco de mercado. " + " ".join(risks)] if risks else []
    if access:
        sections.append("Prazo e liquidez. " + " ".join(access))
    return "\n".join(sections)


def condition_facts(rule: dict, params: dict, portfolio, holding_refs: dict, cited: dict) -> tuple[list[dict], dict | None]:
    """Select only the client-facing conditions. Spending and reserve coverage stay in the advisor's report.

    What the letter keeps watching does not wait for a proposal: a month without one has its classes above the band and
    its funds too. "cited" holds the markers of the position table: a fund keeps there its one name and weight."""
    if rule["status"] not in ("proposal", "no_proposal"):
        return [], None
    money = lambda value: brl(recommend.cents(value))  # noqa: E731
    rows = {row["class"]: row for row in rule["classes"]}
    before, funds, markers = [], [], {}
    funds_listed = None
    for c in rule.get("considerations", []):
        if c["id"] == "horizon":
            terms = {}
            for j, leg in enumerate(c["legs"], 1):
                terms |= {f"horizon_product_{j}": m(leg["instrument"], f"Product with a term, in proposal {leg['proposal']}"),
                          f"horizon_until_{j}": m(str(leg["until"]), "Recommended holding horizon through maturity")}
                if leg["otherwise"]:
                    terms[f"horizon_otherwise_{j}"] = m(leg["otherwise"], "Approved alternative for a shorter horizon")
            before.append({"id": "horizon", "fixed": horizon_text(rule), "markers": terms})
        elif c["id"] == "funds":
            markers = {"funds_value": m(money(c["value"]), "Value of the client's investment funds on the position date"),
                       "funds_share": m(f"{c['share_pct']:.2f}%".replace(".", ","), "Share of the funds in net worth")}
            funds_listed = c["in_profile"]
            seen = set()
            for fund in c["funds"]:
                name = fund["name"]
                if name in seen:
                    raise InputError(f"monitoring: duplicate fund {name}")
                seen.add(name)
                ref = holding_refs[name]
                funds.append({**fund, "ref": ref, "weight": cited[f"{ref}_weight"]["value"]})
                if not (fund["redemption"] or fund["mandate"] or fund["private_credit"]):
                    continue
                markers |= {key: cited[key] for key in (f"{ref}_name", f"{ref}_weight")}
                if fund["redemption"]:
                    markers[f"{ref}_redemption"] = m(fund["redemption"], f"Redemption terms of {name}")
                if fund["mandate"]:
                    markers[f"{ref}_mandate"] = m(fund["mandate"], f"Mandate of {name}, not measured composition")

    # A sale can resolve one excess and create another, even in a portfolio without funds.
    after = {entry["class"]: entry for entry in rule["allocation_after"]}
    above = [k for k, r in after.items() if k != "cash" and r["status"] == "over"]
    credit = next((limit for limit in rule["limits"] if limit["id"] == "private_credit_total" and limit["status"] == "breached"), None)
    if not funds and not above and not credit:
        return before, None
    markers |= class_markers(rows, params, portfolio.net_worth, rule["policy"], above)
    for key in above if rule["proposals"] else []:
        markers[f"class_{key}_after"] = m(share(recommend.cents(after[key]["value"]), portfolio.net_worth),
                                           f"Weight of {params['classes'][key]['phrase_pt']} after all proposals")
    monitoring = {"funds": funds, "funds_listed_in_profile": funds_listed, "markers": markers}
    if credit:
        markers |= credit_markers(rule, portfolio.net_worth)
        monitoring["private_credit"] = {
            "share": markers["private_credit_share"]["value"], "guide": markers["private_credit_guide"]["value"],
            "basis": "Funds with private credit in their names and papers without FGC cover. The guide is XP's good practice, not a limit of the profile."}
    return before, monitoring

