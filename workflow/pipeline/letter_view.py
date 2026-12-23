"""Build what the page prints that code owns: titles, highlights, the position and allocation tables, the notes.

facts.build calls letter_view to populate the letter field. Every figure is a display string; the page
(letter_layout.mjs and the renderer it feeds) places them and computes nothing.

The position table is grouped by the rule's class, which is XP's. A class's figures are the engine's legs added up with
the engine's own formulas: closing over opening for the return, the legs' contributions for the contribution. A
holding valued by an approved premise has no return of its own to state, and its class total includes it, as the
month's total does.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import recommend
from case_inputs import InputError, Inputs
from letter_format import amount, cdi_share, join_pt, long_date, pct_target, share, short_date, signed_pct, signed_pp
from letter_text import objective_pt, printed_classes
from returns_contract import STATED, holding_name

IDLE_PT = "Saldo disponível"
ND = "n.d."
DASH = "-"  # an economic zero, as the house prints it
NOT_APPLICABLE = "—"
BAND_STATUS_PT = {"under": "abaixo", "over": "acima", "in": "dentro"}
FIT_PT = {"adherent": "Aderente", "undetermined": "A confirmar", "not_adherent": "Fora"}
UNCLASSED_PT = "Sem classe na política"
# The index each class is read against: the Ibovespa for Brazilian equities, the CDI for fixed income, multimarket
# and alternatives, and for the invested subtotal. Net worth has no reference.
REFERENCE = {"br_equity": "IBOV", "post_fixed": "CDI", "inflation": "CDI", "pre_fixed": "CDI", "multimarket": "CDI",
             "alternatives": "CDI"}
TOTALS_REFERENCE = "CDI"
PREMISE_PT = "Sem rentabilidade própria: valor estimado incluído nos totais."
UNPRICED_PT = "Sem preço ou taxa com data que sustente um número no período."


def capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def class_of_each(inp: Inputs, rule: dict, legs: list[dict]) -> dict[str, str | None]:
    """The rule's class of each invested holding. When the rule did not run (no complete position), the same class
    rules are applied to the holding itself; a holding they do not cover gets no class."""
    known = {h["name"]: h["class"] for h in rule["holdings"]}
    for leg in legs:
        if leg["holding"] not in known:
            rate = inp.rows.get(leg["holding"], {}).get("market_rate", "")
            position = recommend.Position(leg["holding"], leg["wrapper"], 0, rate=rate, instrument=leg.get("instrument") or "")
            found = recommend.classify(position, inp.params["classification"])
            known[leg["holding"]] = found["class"] if found else None
    return known


def position_table(inp: Inputs, status: str, rule: dict, dates: dict, net: int | None, shown: dict, value_of, total) -> dict:
    """One row per class of XP's policy, its holdings under it, then the totals: position, weight, return in the
    month, the reference and the distance to it, contribution and profile fit."""
    returns, params = inp.returns, inp.params
    position_day, issue_day = short_date(dates["position"]), short_date(dates["issue"])
    invested_legs = [leg for leg in returns["legs"] if leg["scope"] == "invested"]
    idle_legs = [leg for leg in returns["legs"] if leg["scope"] == "cash"]
    classes = class_of_each(inp, rule, invested_legs)
    fits = {h["name"]: h["fit"] for h in rule["holdings"]}
    benchmarks = {b["instrument"]: b for b in returns.get("benchmarks", []) if f"benchmark:{b['instrument']}" in shown}
    covered, whole = shown.get("covered_return"), shown.get("account_return")
    account = status == "total" and whole is not None and net is not None and bool(returns.get("account_view"))
    notes: list[str] = []

    def note(text: str) -> str:
        if text not in notes:
            notes.append(text)
        return str(notes.index(text) + 1)

    def against(key: str | None, change: float | None) -> dict:
        """The reference's name and the distance to it: a share of the CDI's change, or percentage points where a ratio
        loses its meaning: against the Ibovespa, after a loss, or when the reference did not rise."""
        ref = benchmarks.get(key)
        if ref is None:
            return {"ref": "", "refpct": ""}
        if change is None:
            return {"ref": ref["label"], "refpct": ""}
        ratio = cdi_share(change, ref["return_pct"]) if key == "CDI" else ""
        return {"ref": ref["label"], "refpct": ratio or signed_pp(change - ref["return_pct"])}

    def weight(value: int | None) -> str:
        return share(value, net) if value is not None and net else ND

    def money(value: int | None) -> str:
        return amount(value) if value is not None else ND

    def in_base(leg: dict) -> bool:
        return leg.get("contribution_pp") is not None and bool(leg["opening"])

    def result(group: list[dict]) -> dict:
        # Sum the engine gains before rounding. Closing balances and printed child cells are already rounded.
        if not group or any(leg["status"] not in STATED or leg["gain"] is None for leg in group):
            return {"gain": ND}
        gain = sum(Decimal(str(leg["gain"])) for leg in group)
        cells = {"gain": amount(round(100 * gain))}
        if account and all(leg.get("contribution_pp_account") is not None for leg in group):
            cells["contrib"] = signed_pp(sum(Decimal(str(leg["contribution_pp_account"])) for leg in group))
        return cells

    def holding_row(leg: dict, key: str | None) -> dict:
        value = value_of(leg)
        own = shown.get(f"return:{leg['holding']}")
        row = {"kind": "asset", "key": leg["holding"], "name": holding_name(leg), "pos": money(value), "pct": weight(value),
               **against(REFERENCE.get(key), own["value"] if own else None)}
        if leg.get("rename"):
            effective = short_date(date.fromisoformat(leg["rename"]["effective"]))
            names = params["stocks"].get(leg["holding"], {}).get("rename_pt")
            ticker = holding_name(leg)
            row["ticker_note"] = f"{leg['holding']} no extrato, {ticker} desde {effective}."
            if names and names["ticker"] == ticker:
                row["ticker_note"] = (f"A {names['from']} ({leg['holding']} no extrato) foi renomeada para {names['to']}. "
                                      f"A ação é negociada como {ticker} desde {effective}.")
        if own:
            row["ret"] = own["display"]
        else:
            row |= {"ret": ND, "retNote": note(PREMISE_PT if value is not None else UNPRICED_PT)}
        if leg["status"] == "approved":
            row |= {"premise": True, **result([leg])}  # Valued by premise, without a standalone return.
        else:
            gain = shown.get(f"gain:{leg['holding']}")
            row["gain"] = gain["display"].replace("R$ ", "") if gain else ND
            if account and (contribution := shown.get(f"contribution_account:{leg['holding']}")):
                row["contrib"] = contribution["display"]
        if leg["holding"] in fits:
            row |= {"fit": FIT_PT[fits[leg["holding"]]], "out": fits[leg["holding"]] == "not_adherent"}
        return row

    def aggregate(group: list[dict], key: str | None, name: str, kind: str) -> dict:
        # A subgroup uses its own opening capital, never a sum of returns or rounded weights.
        value = total(group)
        measured = all(in_base(leg) for leg in group)
        premise = measured and all(leg["status"] == "approved" for leg in group)
        change = 100 * (sum(leg["closing"] for leg in group) / sum(leg["opening"] for leg in group) - 1) if measured and not premise else None
        row = {"kind": kind, "name": name, "pos": money(value), "pct": weight(value), **against(REFERENCE.get(key), change)}
        if premise:  # made only of holdings valued by premise, it has no return to state either
            row |= {"premise": True, "ret": ND, "retNote": note(PREMISE_PT), **result(group)}
        elif measured:
            row |= {"ret": signed_pct(change), **result(group)}
        else:
            row |= {"ret": ND, "gain": ND, "retNote": note(UNPRICED_PT)}
        return row

    rows: list[dict] = []
    labels = {key: capital(info["label_pt"]) for key, info in params["classes"].items()}
    for key in [*labels, None]:
        members = [leg for leg in invested_legs if classes[leg["holding"]] == key]
        if not members:
            continue
        row = {"key": key, **aggregate(members, key, labels.get(key, UNCLASSED_PT), "class")}
        if key == "br_equity":
            groups = {"stock": "Ações Individuais", "fund": "Fundos de Investimento"}
            groups.update({leg["wrapper"]: "Outras aplicações" for leg in members if leg["wrapper"] not in groups})
            row["groups"] = []
            for wrapper, label in groups.items():
                subset = [leg for leg in members if leg["wrapper"] == wrapper]
                if subset:
                    row["groups"].append({**aggregate(subset, key, label, "group"), "count": len(subset)})
            members.sort(key=lambda leg: list(groups).index(leg["wrapper"]))
        rows += [row, *[holding_row(leg, key) for leg in members]]

    invested, idle = total(invested_legs), total(idle_legs)
    # Reconcile unrounded attribution on each published base, including any return earned on cash.
    for metric, group, expected in (("contribution_pp", invested_legs, covered),
                                    ("contribution_pp_account", returns["legs"], whole if account else None)):
        if expected is None:
            continue
        measured = [leg for leg in group if leg["status"] in STATED]
        if any(leg.get(metric) is None for leg in measured):
            raise InputError(f"position table: missing {metric} on a measured holding")
        if abs(sum(leg[metric] for leg in measured) - expected["value"]) > 0.005:
            raise InputError(f"position table: {metric} does not reconcile with the published return")
    # In a partial month the measured part has a value of its own: the holdings the engine covers, checked against
    # the engine's own total. The whole amount invested stays unstated.
    measured_part = None
    if status == "partial" and returns.get("covered"):
        parts = [value_of(leg) for leg in invested_legs if value_of(leg) is not None]
        if parts and abs(sum(parts) - recommend.cents(returns["covered"]["closing"])) <= len(parts) // 2 + 1:
            measured_part = sum(parts)
    covered_value = invested if invested is not None else measured_part
    rows.append({"kind": "total", "name": "Valor investido" if status == "total" else "Parcela apurada",
                 "pos": money(covered_value), "pct": weight(invested), "ret": covered["display"] if covered else ND,
                 "gain": shown["covered_gain"]["display"].replace("R$ ", "") if "covered_gain" in shown else ND,
                 **({"contrib": result(invested_legs)["contrib"]} if account else {}),
                 **against(TOTALS_REFERENCE, covered["value"] if covered else None)})
    if idle_legs:
        cash = result(idle_legs)
        opening = sum(leg["opening"] for leg in idle_legs) if idle is not None else None
        change = 100 * sum(leg["gain"] for leg in idle_legs) / opening if opening else None
        rows.append({"kind": "total", "name": IDLE_PT, "pos": money(idle), "pct": weight(idle),
                     "ret": ND if change is None else signed_pct(change) if change else "0,00%", **cash,
                     **against(TOTALS_REFERENCE, change)})
    rows.append({"kind": "total", "name": "Patrimônio", "pos": money(net), "pct": weight(net),
                 "ret": whole["display"] if whole else ND, "ref": "", "refpct": "",
                 "gain": shown["account_gain"]["display"].replace("R$ ", "") if "account_gain" in shown else ND,
                 **({"contrib": signed_pp(whole["value"])} if account else {})})

    def source_name(source: str) -> str:
        # Only abbreviate feeds whose provider is known. Preserve other publishers' full names.
        return {"B3": "B3", "CVM": "CVM", "synthetic": "dados simulados"}.get(source.split()[0], source)

    sources = sorted({source_name(point["source"]) for leg in returns["legs"] if leg["status"] in STATED
                      for point in leg["evidence"].values() if isinstance(point, dict) and point.get("source")})
    priced = f" ({join_pt(sources)})" if sources else ""
    method = (f"cada posição avaliada em {position_day} pelas mesmas quantidades do extrato, a preços e cotas públicos{priced}"
              if returns.get("restatement") else
              f"valores do extrato levados a {position_day} pela variação dos preços e cotas públicos{priced}")
    source = f"Fonte: extrato de {issue_day}; {method}. Classes da carteira recomendada da XP ({params['policies']['source_pt']})."
    if not benchmarks:
        source += " Sem índice de referência apurado no período."
    if not net:
        source += f" Sem valor para todas as aplicações em {position_day}, o patrimônio e os pesos não são informados."
    return {"heading": f"Performance da Carteira | {capital(dates['month_pt'])}",
            "columns": ["Aplicação", "Posição (R$)", "% do patrimônio", "Retorno (%)", "Resultado (R$)", "Referência", "vs. referência",
                        "Contribuição", "Perfil"],
            "contribution_base": "opening_net_worth" if account else None,
            "rows": rows, "source": source, "statement": join_pt([f"Extrato de {issue_day}", *sources]) + ".",
            "notes": notes, "measured_part": measured_part}


def highlights(returns: dict, status: str, shown: dict, dates: dict, net: int | None, invested: int | None,
               measured_part: int | None, idle: int | None) -> dict | None:
    """Two small tables side by side: the position on its date and the month's returns. None when there is no figure."""
    display = lambda key: shown[key]["display"] if key in shown else ND  # noqa: E731
    covered_label = "Valor investido" if status == "total" else "Parcela apurada"
    covered_value = measured_part if measured_part is not None else invested
    position = [["Patrimônio", amount(net) if net is not None else ND],
                [covered_label, amount(covered_value) if covered_value is not None else ND],
                [IDLE_PT, amount(idle) if idle is not None else ND]]
    changes = [[covered_label, display("covered_return")], ["Patrimônio", display("account_return")],
               *[[b["label"], display(f"benchmark:{b['instrument']}")] for b in returns.get("benchmarks", [])]]
    if all(value == ND for _, value in position + changes):
        return None  # nothing to highlight: the overview says why
    return {"position": {"head": f"Posição em {short_date(dates['position'])}", "unit": "R$", "rows": position},
            "returns": {"head": f"Rentabilidade em {dates['month_pt']}", "rows": changes}}


def allocation_table(rule: dict, params: dict, net: int, idle: int, position_day: str, class_checks: list[dict]) -> dict:
    """Each class on the position date, with and without the available balance, and after the letter's proposals,
    against its band."""
    after = {entry["class"]: entry for entry in rule["allocation_after"]}
    labels = {**{key: info["label_pt"] for key, info in params["classes"].items()}, "cash": IDLE_PT.lower()}
    invested = net - idle
    proposals = len(rule["proposals"])
    printed = printed_classes(rule)
    hidden = [labels[entry["class"]] for entry in rule["classes"] if entry["class"] not in printed]
    rows = []
    for entry in rule["classes"]:
        key = entry["class"]
        if key not in printed:
            continue
        low, high = entry["band_pct"]
        value = recommend.cents(entry["value"])
        row = {"name": capital(labels[key]), "now": share(value, net),
               "inv": NOT_APPLICABLE if key == "cash" else share(value, invested) if invested else ND,
               "band": f"{pct_target(low)} a {pct_target(high)}", "lo": low, "hi": high,
               "status": BAND_STATUS_PT[entry["status"]], "over": entry["status"] == "over"}
        if proposals:
            projected = recommend.cents(after[key]["value"])
            row["after"] = share(projected, net)
            row["after_status"] = BAND_STATUS_PT[after[key]["status"]]
        rows.append(row)
    policies = params["policies"]
    notes = []
    if proposals:
        # A destination with a condition has a second one. The column follows the first, and the note says so and what
        # the second does to the bands, so "after the proposals" is never read as unconditional.
        other = rule.get("allocation_alternative")
        first = f", com a aplicação em {join_pt(sorted({m['from_instrument'] for m in other['moves']}))}" if other else ""
        text = (f"Após as propostas: {'a proposta executada' if proposals == 1 else 'as propostas executadas'} pelos valores de "
                f"{position_day}{first}; o valor de cada operação depende do preço no dia.")
        if other:
            effects = [f"{labels[c['class']]} fica em {share(recommend.cents(c['value']), net)}"
                       + ("" if c["status"] == "in" else f", {BAND_STATUS_PT[c['status']]} da banda") for c in other["classes"]]
            to = join_pt(sorted({m['to_instrument'] for m in other['moves']}))
            text += f" Se toda a parcela a prazo for para {to}, {'; '.join(effects)}." if effects else f" Se toda a parcela a prazo for para {to}, os pesos por classe não mudam."
        notes.append(text)
    if class_checks:
        names = [item["holding"] for item in class_checks]
        notes.append(f"Classe de cada aplicação pela regra da casa (tipo, nome e taxa do produto). {join_pt(names)} "
                     f"{'tem' if len(names) == 1 else 'têm'} classe em confirmação pelo assessor; se mudar, os pesos desta tabela mudam.")
    if hidden:
        notes.append(f"Classes sem posição e dentro da banda não aparecem: {join_pt(hidden)}.")
    return {
        "heading": f"Alocação por Classe: em {position_day}" + (" e Após as Propostas" if proposals else ""),
        "subtitle": f"% do patrimônio contra a banda da política {rule['policy']} da XP; em cinza, o peso sem o saldo disponível.",
        "columns": ["Classe", f"% do patrimônio em {position_day[:5]}", "% do valor investido (sem saldo disponível)",
                    "Após as propostas" if proposals else "", "Banda da XP", f"Situação em {position_day[:5]}"],
        "legend": {"now": position_day, "after": "Após as propostas" if proposals else "", "band": "Banda da XP"},
        "rows": rows, "has_after": bool(proposals), "policy": rule["policy"],
        "source_label": "Fonte:", "source_link_text": policies["source_pt"], "source_link_url": policies["url"],
        "source_text": f", carteira recomendada para a política {rule['policy']}; {policies['bands_label_pt']}.",
        "notes": notes,
    }


def letter_view(inp: Inputs, block: dict, portfolio: recommend.Portfolio | None, rule: dict, dates: dict,
                class_checks: list[dict]) -> dict:
    """Titles, highlights, the position table, the allocation table and the notes, as the strings the page prints.

    A performance cell is the display of a publishable engine fact, a sum of the engine's legs or "n.d."; amounts and
    weights of the position come from integer cents."""
    returns, params = inp.returns, inp.params
    status = block["status"]
    shown = {} if status == "withheld" else {f["id"]: f for f in returns["facts"] if f["publishable"] and not f["id"].startswith("scenario:")}
    month, position_day, issue_day = dates["month_pt"], short_date(dates["position"]), short_date(dates["issue"])
    net = portfolio.net_worth if portfolio else None
    legs = returns["legs"]

    def value_of(leg: dict) -> int | None:
        stated = status != "withheld" and leg["closing"] is not None and leg["status"] in STATED
        return recommend.cents(leg["closing"]) if stated else None

    def total(group: list[dict]) -> int | None:
        values = [value_of(leg) for leg in group]
        return None if not group or any(v is None for v in values) else sum(values)

    invested = total([leg for leg in legs if leg["scope"] == "invested"])
    idle = total([leg for leg in legs if leg["scope"] == "cash"])
    position = None if status == "withheld" else position_table(inp, status, rule, dates, net, shown, value_of, total)
    measured_part = position.pop("measured_part") if position else None
    view = {"title": f"Relatório de Performance · {capital(month)}",
            "client_line": f"{inp.statement['client']} · Conta {inp.statement['account']} · Perfil {inp.profile['class']}",
            "issue_date": long_date(dates["issue"]),
            "highlights": highlights(returns, status, shown, dates, net, invested, measured_part, idle),
            "overview_heading": "Overview da Carteira",
            "position": position,
            "scenario": {"heading": "Cenário Econômico e Implicações para a Carteira",
                         "table_title": "Projeções da XP para a Economia Brasileira",
                         "highlight_year": str(dates["position"].year), "report_date": short_date(inp.report["date"]),
                         "source": f"Fonte: XP, “{inp.report['title']}”, publicado em {long_date(inp.report['date'])}. (P): projeção.",
                         "actuals": ({"year": inp.macro_actuals["year"],
                                      "date": short_date(date.fromisoformat(inp.macro_actuals["source"]["published"]))}
                                     if inp.macro_actuals else None)},
            "recommendations": {"heading": "Recomendações e Ponderações", "columns": ["#", "Movimento", "Valor", "Destino", "Racional"],
                                "before_heading": "Antes da execução", "watch_heading": "Em acompanhamento"},
            "allocation": None}
    if rule["status"] in ("proposal", "no_proposal") and net:
        view["allocation"] = allocation_table(rule, params, net, portfolio.idle, position_day, class_checks)

    dated = "posição, pesos e propostas" if rule["status"] == "proposal" else "posição e pesos" if net else "posição"
    covers = f"Mês de {month}" if status == "withheld" else f"Abertura em {short_date(dates['opening'])}; {dated} em {position_day}"
    # The issue date is the information cutoff, except where the source no longer holds what it showed then: a
    # restatement after the cutoff must be disclosed without implying it was available on the issue date.
    refiled = [] if status == "withheld" else [leg["holding"] for leg in legs if leg["closing"] is not None
                                               and any(n.get("code") == "refiled_after_cutoff" for n in leg.get("notes", []))]
    if refiled:
        cut = (f"carta emitida em {issue_day}; "
               f"{'a cota de uma aplicação foi reapresentada' if len(refiled) == 1 else f'as cotas de {len(refiled)} fundos foram reapresentadas'} "
               "depois dessa data. O cálculo usa os valores revisados porque a fonte não preserva os anteriores")
    else:
        cut = f"carta emitida em {issue_day}, com as informações disponíveis até essa data"
    notes_pt = [f"Datas. {covers}; {cut}."]
    if rule["status"] == "proposal":
        text = "Propostas. Sugestões do assessor para avaliação do cliente, não ordens; dependem da sua aprovação e da conferência do assessor."
        # The amount to invest counts a holding the statement does not show as settled: the dependency is said
        # where the proposal is, not only where the result is. A settlement the case approves as a premise is stated
        # as the treatment, with nothing to confirm; the client then reads it in the overview, not again in a note.
        moved = shown.get("reclassified:cash")
        matured = [p for p in portfolio.positions if p.idle and p.wrapper != "cash"]
        pending, one = any(not p.settled for p in matured), len(matured) == 1
        applies = moved and any(p["kind"] == "apply_balance" for p in rule["proposals"])
        held = "de um título vencido" if one else "de títulos vencidos"
        if applies:
            text += f" O valor a aplicar conta com {moved['display']} {held}, {'tratado' if one else 'tratados'} como saldo disponível" + (
                "; o assessor confirma a liquidação antes de qualquer operação." if pending else ", pelo valor aprovado.")
        notes_pt.append(text)
    # The engine's sentences that state no figure of the result are its premises and caveats: whole and in order, here
    # (E-15). The ones that do are the overview's facts, which the writer words (DEC-42).
    premises = [w["text"] for w in returns.get("wording", []) if not w.get("uses")]
    if status != "withheld" and premises:
        notes_pt.append("Premissas do cálculo. " + " ".join(premises))
    # Keep the original calculation disclosures intact for the advisor and the trace.
    # The client sees the actual interval, scope, caveats and conditions without internal case wording.
    view["client_notes"] = [f"{covers}. {cut[:1].upper() + cut[1:]}."]
    if status != "withheld":
        cash = [leg for leg in legs if leg["scope"] == "cash"]
        if cash and all(value_of(leg) is not None and leg.get("return_pct") == 0 for leg in cash):
            view["client_notes"].append("Saldo disponível sem remuneração.")
        if returns.get("flows", {}).get("status") == "assumed_none":
            view["client_notes"].append("Simulação sem movimentações no período, pois o histórico não está disponível.")
        if returns.get("restatement"):
            view["client_notes"].append("Posições recalculadas com as quantidades do extrato e as cotações das datas indicadas.")
    if rule["status"] == "proposal":
        if applies and pending:
            view["client_notes"].append(f"O saldo inclui {moved['display']} {held}. O assessor deve confirmar a liquidação antes de aplicar.")
        for proposal in rule["proposals"]:
            if sum(recommend.cents(leg["amount"]) for leg in proposal["legs"]) != recommend.cents(proposal["amount"]):
                raise InputError("letter: allocations differ from the approved proposal")
        def classification(proposal):
            stock = params["stocks"].get(proposal.get("holding"), {})
            if stock.get("research") == "none" and stock.get("research_label_pt"):
                action = "venda" if proposal["kind"] == "sell" else "redução"
                return (f"Na XP, {proposal['holding']} consta como “{stock['research_label_pt']}”, sem opinião de investimento. "
                        f"A sugestão de {action} é da assessoria.")

        view["recommendations"]["plans"] = [
            {"balance": proposal["kind"] == "apply_balance", "classification": classification(proposal),
             "keep": amount(recommend.cents(proposal["keep"])) if proposal.get("keep") else None,
             "legs": [{"instrument": leg["instrument"] or "Saldo disponível até a definição do produto",
              "objective": objective_pt(leg, params), "rate_pt": leg.get("rate_pt") or "",
              "rate": (leg.get("rate_pt") or "") + (", resgate no mesmo dia" if leg["instrument"] and not leg["until"]
                                                   and leg.get("liquidity") == "D+0" else ""),
              "amount": amount(recommend.cents(leg["amount"]))}
                       for leg in proposal["legs"]]} for proposal in rule["proposals"]]
    view["notes"] = notes_pt
    return view
