"""Turn an engine result into the facts document: typed facts, blocked items and client wording.

The document is what leaves the calculation. Each fact carries account, metric, scope, period,
unit, the unrounded value and the one display string a letter may use. `publishable` is decided
here from the publication status, never by the writer. Human-facing strings are Portuguese because
the letter and the advisor's reconciliation are.
"""

from __future__ import annotations

import dataclasses
from datetime import date, datetime
from decimal import ROUND_HALF_EVEN, Decimal

from engine import PUBLISHABLE, Leg, Observation, PriceTable

COVERAGE_DECIMALS = 1
REASONS_PT = {
    "missing_provenance": "falta a fonte ou unidade da cotação",
    "version_unverified": "a versão da cota na data de corte não está disponível",
    "invalid_publication": "publicação anterior à data observada",
    "invalid_revision": "retificação sem fuso ou anterior à entrega",
    "invalid_amount": "posição sem base positiva",
    "missing_price": "não há preço com data sob o identificador desta posição",
    "late_publication": "o preço só foi publicado depois da data de corte",
    "duplicate_quote": "há duas cotações para a mesma data",
    "invalid_price": "a cotação não é um número positivo",
    "unobserved_price": "a mudança de código exige cotações observadas da ação",
    "missing_rights_state": "falta o estado de direitos da ação sucessora para conferir eventos societários",
    "unknown_availability": "não se sabe quando a cotação foi publicada",
    "unit_mismatch": "as cotações estão em unidades diferentes",
    "corporate_event_in_window": "houve evento societário entre as datas",
    "no_pricing_rule": "o caso não associa um instrumento a esta posição",
    "unresolved_by_case": "os insumos não definem como a posição rendeu",
    "identity_candidate_material": "a identidade do fundo é incerta e a alternativa muda o resultado",
    "proxy_without_override": "o caso aponta um índice de referência ou uma taxa modelada, que não é o preço desta posição",
}
NOTES_PT = {
    "anchor_before_snapshot": "valor do extrato associado à cotação de {day}, a última pública no corte",
    "refiled_after_cutoff": "informe reapresentado depois do corte; a fonte não guarda o valor da primeira entrega",
    "no_ex_event": "sem evento ex detectado nas três observações do estado de direitos. O retorno de preço exclui os proventos pagos",
    "carried": "sem retorno observado; o valor do extrato é repetido nas duas datas",
    "reclassified_cash": "título vencido e não reaplicado, contado como disponível",
    "restated": "valor do extrato atualizado para a data-base pelas mesmas quantidades e cotas",
    "candidate_identity": "identidade do fundo é candidata; o fundo alternativo muda o ganho em R$ {effect_brl}",
}
FLAGS_PT = {
    "quantity_price_gap": "quantidade × preço difere da posição",
    "stale_quote_date": "data de cota antiga no extrato",
    "matured_fixed_income": "renda fixa com vencimento anterior ao extrato",
    "date_mismatch": "datas divergentes na mesma linha",
    "statement_integrity": "extrato não fecha",
    "statement_warning": "alerta de leitura do extrato",
    "statement_total_mismatch": "linhas não somam os totais",
    "duplicate_holding": "posição repetida",
    "applied_after_opening": "aplicação feita depois da abertura do mês",
    "statement_price_vs_market": "preço impresso difere do mercado na data do extrato",
    "statement_prices_match_other_date": "preços impressos coincidem com outra data",
}
STATUS_PT = {"observed": "preço público datado", "approved": "premissa aprovada", "assumed": "premissa proposta", "unresolved": "sem número"}
WRAPPERS_PT = {"stock": "Ações", "fund": "Fundos", "fixed_income": "Renda fixa", "cash": "Saldo disponível"}
EXPOSURES_PT = {"equity": "Renda variável", "post_fixed_credit": "Crédito e pós-fixado", "multimarket": "Multimercado",
                "inflation_linked": "Renda fixa atrelada à inflação", "cash": "Caixa", "unclassified": "Sem classificação"}


def _grouped(value: Decimal, decimals: int) -> str:
    quantized = abs(value).quantize(Decimal(1).scaleb(-decimals), ROUND_HALF_EVEN)
    whole, _, fraction = f"{quantized:f}".partition(".")
    groups = []
    while whole:
        groups.append(whole[-3:])
        whole = whole[:-3]
    return ".".join(reversed(groups)) + (f",{fraction}" if fraction else "")


def _sign(value: Decimal, decimals: int, signed: bool) -> str:
    rounded = value.quantize(Decimal(1).scaleb(-decimals), ROUND_HALF_EVEN)
    return "−" if rounded < 0 else "+" if signed and rounded > 0 else ""


def pct(value: Decimal, *, signed: bool = True, decimals: int = 2) -> str:
    return f"{_sign(value, decimals, signed)}{_grouped(value, decimals)}%"


def brl(value: Decimal, *, signed: bool = False) -> str:
    return f"{_sign(value, 2, signed)}R$ {_grouped(value, 2)}"


def pp(value: Decimal) -> str:
    return f"{_sign(value, 2, True)}{_grouped(value, 2)} p.p."


def note_pt(note: dict) -> str:
    return NOTES_PT[note["code"]].format(**note)


def plain(value):
    """JSON-ready copy: Decimal to float, dates to ISO text, legs to rows."""
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, Leg):
        row = dataclasses.asdict(value)
        if value.rename is None:
            del row["rename"]
        row.update(gain=value.gain, return_pct=value.return_pct, notes_pt=[note_pt(note) for note in value.notes],
                   reason_pt=REASONS_PT.get(value.reason, value.reason))
        return plain(row)
    if isinstance(value, dict):
        return {key: plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(item) for item in value]
    return value


def _share(part: Decimal | None, base: Decimal | None) -> float | None:
    return None if part is None or not base else float(100 * part / base)


def _leg_rows(legs: list[Leg], invested_base: Decimal | None, account_base: Decimal | None = None, *, base_statuses=PUBLISHABLE,
              compact: bool = False) -> list[dict]:
    """Leg rows with weight and contribution on the invested base (cash excluded) and, when given, on the account base."""
    rows = []
    for leg in legs:
        row = plain(leg)
        inside = leg.scope == "invested" and leg.status in base_statuses
        row["weight_open_pct"] = _share(leg.opening, invested_base) if inside else None
        row["contribution_pp"] = _share(leg.gain, invested_base) if inside else None
        if account_base is not None:
            row["contribution_pp_account"] = _share(leg.gain, account_base)
        if compact:
            for key in ("evidence", "notes", "detail"):
                del row[key]
        rows.append(row)
    return rows


def build(result: dict, case: dict, table: PriceTable) -> dict:
    """Facts document for one evaluated account."""
    status = result["publication"]["status"]
    account, period = result["account"], result["period"]
    covered, whole = result["covered"], result["account_view"]
    live = status in {"partial", "total"}
    account_base = whole["opening"] if status == "total" and whole and whole["opening"] > 0 else None
    facts = []

    def fact(identifier, metric, scope, unit, value, display, label, *, publishable, decimals=2, on=None):
        facts.append({"id": identifier, "account": account, "metric": metric, "scope": scope, "unit": unit,
                      "period_start": on or period["start"], "period_end": on or period["end"], "value": float(value),
                      "display": display, "decimals": decimals, "label_pt": label, "publishable": publishable})

    def attribution(key, scope, label, gain):
        fact(f"gain:{key}", "gain_brl", scope, "brl", gain, brl(gain), f"resultado de {label}", publishable=live)
        if account_base is not None:
            points = 100 * gain / account_base
            fact(f"contribution_account:{key}", "contribution_pp_account", scope, "pp", points, pp(points),
                 f"contribuição de {label} sobre o patrimônio inicial", publishable=True)

    moved = result["statement"].get("reclassified_to_cash", 0)
    for scope, key, label in (("invested", "invested", "valor investido em aplicações vigentes" if moved else "valor investido no extrato"),
                              ("cash", "cash", "disponível, com o título vencido e não reaplicado" if moved else "saldo disponível no extrato"),
                              ("account", "total", "patrimônio no extrato")):
        fact(f"reported:{scope}", "reported_brl", scope, "brl", result["statement"][key], brl(result["statement"][key]), label,
             publishable=live, on=result["snapshot"])
    if moved:
        # The amount the account view counts, which a decision may set apart from the printed one (net of tax at maturity).
        carried = sum((leg.opening for leg in result["legs"] if leg.opening is not None
                       and any(n["code"] == "reclassified_cash" for n in leg.notes)), Decimal(0))
        fact("reclassified:cash", "carried_brl", "cash", "brl", carried, brl(carried),
             "títulos vencidos e não reaplicados, contados como disponível pelo valor aprovado", publishable=live, on=result["snapshot"])
        if not whole:
            # Without an account view the letter still names the available money. It names what that view would count,
            # the printed balance plus the amount above, so one page never carries two balances.
            printed = sum((leg.reported for leg in result["legs"] if any(n["code"] == "reclassified_cash" for n in leg.notes)), Decimal(0))
            counted = result["statement"]["cash"] - printed + carried
            fact("counted:cash", "carried_brl", "cash", "brl", counted, brl(counted),
                 "disponível, com o título vencido e não reaplicado pelo valor aprovado", publishable=live, on=result["snapshot"])

    main_scope = "invested" if status == "total" else "covered_invested"
    subject = "do valor investido" if status == "total" else "da parcela coberta"
    by_premise = any(leg.status == "approved" for leg in result["legs"] if leg.scope == "invested")
    if covered:
        precision = COVERAGE_DECIMALS
        while 0 < covered["coverage_pct"] < 100 and round(covered["coverage_pct"], precision) in (0, 100):
            precision += 1
        fact("covered_coverage", "coverage_pct", main_scope, "pct", covered["coverage_pct"],
             pct(covered["coverage_pct"], signed=False, decimals=precision),
             "parcela do valor investido com preço público datado" + (" ou premissa aprovada" if by_premise else ""),
             publishable=live, decimals=precision)
        for name, key, metric, unit, show, label in (
                ("return", "return_pct", "return_pct", "pct", pct, "rentabilidade"), ("gain", "gain", "gain_brl", "brl", brl, "ganho"),
                ("opening", "opening", "opening_brl", "brl", brl, "valor de abertura"),
                ("closing", "closing", "closing_brl", "brl", brl, "valor de fechamento")):
            fact(f"covered_{name}", metric, main_scope, unit, covered[key], show(covered[key]), f"{label} {subject}", publishable=live)
        for leg in result["legs"]:
            if leg.scope == "invested" and leg.status == "observed":  # a holding valued by a premise has no return of its own to state
                label = leg.rename["current_ticker"] if leg.rename else leg.holding
                attribution(leg.holding, f"holding:{leg.holding}", label, leg.gain)
                fact(f"return:{leg.holding}", "return_pct", f"holding:{leg.holding}", "pct", leg.return_pct, pct(leg.return_pct),
                     f"rentabilidade de {label}", publishable=live)
                fact(f"contribution:{leg.holding}", "contribution_pp", f"holding:{leg.holding}", "pp",
                     100 * leg.gain / covered["opening"], pp(100 * leg.gain / covered["opening"]),
                     f"contribuição de {label} para a rentabilidade {subject}", publishable=live)
        for attribute, names in (("wrapper", WRAPPERS_PT), ("exposure", EXPOSURES_PT)):
            for group in result[f"by_{attribute}"]:
                name = group[attribute]
                if any(leg.status == "approved" and leg.scope == "invested" and getattr(leg, attribute) == name
                       for leg in result["legs"]):
                    continue  # A group must not repackage an assumed return into a standalone fact.
                attribution(f"{attribute}:{name}", f"{attribute}:{name}", names.get(name, name), group["gain"])
                fact(f"return:{attribute}:{name}", "return_pct", f"{attribute}:{name}", "pct", group["return_pct"], pct(group["return_pct"]),
                     f"rentabilidade de {names.get(name, name)} (posições cobertas)", publishable=live)
                fact(f"contribution:{attribute}:{name}", "contribution_pp", f"{attribute}:{name}", "pp", group["contribution_pp"],
                     pp(group["contribution_pp"]), f"contribuição de {names.get(name, name)} para a rentabilidade {subject}",
                     publishable=live)
        if result["unresolved"]:
            left_out = sum(u["reported"] for u in result["unresolved"])
            fact("left_out_reported", "reported_brl", "unresolved_invested", "brl", left_out, brl(left_out),
                 "valor de extrato das posições fora da parcela coberta", publishable=live, on=result["snapshot"])
    if whole:
        fact("account_return", "return_pct", "account", "pct", whole["return_pct"], pct(whole["return_pct"]),
             "rentabilidade do patrimônio, com o saldo disponível", publishable=status == "total")
        fact("account_gain", "gain_brl", "account", "brl", whole["gain"], brl(whole["gain"]),
             "ganho do patrimônio, com o saldo disponível", publishable=status == "total")

    start, end = date.fromisoformat(period["start"]), date.fromisoformat(period["end"])
    cutoff = datetime.fromisoformat(result["cutoff"]) if result["cutoff"] else None
    benchmarks = []
    for instrument, label in case.get("benchmarks", {}).items():
        first, last = table.lookup(instrument, start, cutoff), table.lookup(instrument, end, cutoff)
        if isinstance(first, Observation) and isinstance(last, Observation) and first.unit == last.unit and {first.basis, last.basis} <= {"observed", "derived"}:
            change = 100 * (last.value / first.value - 1)
            benchmarks.append({"instrument": instrument, "label": label, "return_pct": float(change), "source": last.source})
            fact(f"benchmark:{instrument}", "return_pct", f"benchmark:{instrument}", "pct", change, pct(change),
                 f"variação do {label} no período", publishable=live)

    valued = PUBLISHABLE | {"assumed"}
    scenarios = []
    for scenario in result["scenarios"]:
        row = {key: scenario[key] for key in ("id", "label_pt", "overrides", "approved", "unpriced")}
        for view in ("invested", "account"):
            row[view] = plain(scenario[view])
            if scenario[view]:
                # A scenario is a sensitivity. An approved treatment reaches the letter through the base, never from here.
                fact(f"scenario:{scenario['id']}:{view}_return", "return_pct", f"scenario:{scenario['id']}:{view}", "pct",
                     scenario[view]["return_pct"], pct(scenario[view]["return_pct"]),
                     f"rentabilidade do {'valor investido' if view == 'invested' else 'patrimônio'} no cenário '{scenario['label_pt']}'",
                     publishable=False)
        row["legs"] = _leg_rows(scenario["legs"], scenario["invested"]["opening"] if scenario["invested"] else None,
                                scenario["account"]["opening"] if scenario["account"] else None, base_statuses=valued, compact=True)
        scenarios.append(row)

    overrides = case.get("overrides", {})
    blocked = []
    if status != "total":
        reasons = [{"holding": u["holding"], "reported_brl": float(u["reported"]), "reason": u["reason"],
                    "reason_pt": REASONS_PT.get(u["reason"], u["reason"]), "detail": u["detail"],
                    "release_pt": "Libera com a evidência que falta" + (
                        " ou com a aprovação de um dos tratamentos propostos: " + "; ".join(overrides[name]["label_pt"] for name in u["proposed_overrides"])
                        if u["proposed_overrides"] else "") + "."}
                   for u in result["unresolved"]]
        blocked.append({"what": "invested_return", "what_pt": "Rentabilidade total do valor investido",
                        "why": reasons or [{"reason_pt": "; ".join(stop["detail"] for stop in result["stops"])}]})
    if not whole or status != "total":
        cash_legs = [leg for leg in result["legs"] if leg.scope == "cash" and leg.status not in PUBLISHABLE]
        blocked.append({"what": "account_return", "what_pt": "Rentabilidade do patrimônio, com o saldo disponível",
                        "why": [{"holding": leg.holding, "reported_brl": float(leg.reported), "reason": leg.reason or leg.status,
                                 "reason_pt": REASONS_PT.get(leg.reason, "o tratamento do saldo é uma premissa ainda não aprovada"),
                                 "detail": leg.detail,
                                 "release_pt": "Libera com o extrato da conta mostrando o rendimento creditado, ou com a aprovação de um tratamento para o saldo."}
                                for leg in cash_legs] + ([{"reason_pt": "depende do total do valor investido"}] if status != "total" else [])})

    flags = [{**flag, "label_pt": FLAGS_PT.get(flag["flag"], flag["flag"])} for flag in result["flags"]]
    return {
        "schema": result["schema"], "case": result["case"], "account": account, "client": result["client"],
        "period": period, "snapshot": result["snapshot"], "cutoff": result["cutoff"], "reading": result["reading"],
        "flows": result["flows"], "restatement": result.get("restatement"), "statement": plain(result["statement"]),
        "publication": {"status": status, "stops": result["stops"], "blocked": blocked},
        "covered": plain(covered), "account_view": plain(whole),
        "by_wrapper": plain(result["by_wrapper"]), "by_exposure": plain(result["by_exposure"]),
        "legs": _leg_rows(result["legs"], covered["opening"] if covered else None, account_base),
        "unresolved": plain(result["unresolved"]), "scenarios": scenarios, "benchmarks": benchmarks,
        "flags": flags, "facts": facts, "wording": wording(status, facts, result, benchmarks, overrides),
    }


def wording(status: str, facts: list[dict], result: dict, benchmarks: list[dict], overrides: dict) -> list[dict]:
    """Sentences a letter may use as they are. Each lists the facts it states.

    Besides the figure, they say what it leaves out (holdings and the available balance) and what it
    rests on (approved premises, the absence of flows when that is assumed): the reader of the letter
    sees nothing else of the calculation.
    """
    show = {f["id"]: f["display"] for f in facts}
    label = result["period"]["label_pt"] or f"entre {result['period']['start']} e {result['period']['end']}"
    if status == "withheld":
        return [{"text": "A rentabilidade do mês não pôde ser apurada com os dados disponíveis e por isso não é informada nesta carta.",
                 "uses": []}]
    moved = [leg for leg in result["legs"] if any(n["code"] == "reclassified_cash" for n in leg.notes)]
    premises = [overrides[leg.override]["label_pt"] for leg in result["legs"] if leg.status == "approved" and leg not in moved
                and (leg.scope == "invested" or "account_return" in show)]
    by_premise = any(leg.status == "approved" for leg in result["legs"] if leg.scope == "invested")
    movement = "uma variação de" if result["covered"]["gain"] <= 0 else "um ganho de"
    sentences = []
    if status == "total":
        sentences.append({"text": f"Em {label}, o valor investido da sua carteira rendeu {show['covered_return']}, "
                                  f"{movement} {show['covered_gain']}.", "uses": ["covered_return", "covered_gain"]})
        if "account_return" in show:
            lead = "Contando também o saldo disponível, o" if any(leg.scope == "cash" and leg.closing for leg in result["legs"]) else "O"
            sentences.append({"text": f"{lead} patrimônio rendeu {show['account_return']}.",
                              "uses": ["account_return"]})
    else:
        left_out = result["unresolved"]
        one = len(left_out) == 1
        names = ", ".join(u["holding"] for u in left_out)
        basis = "que tem preço público com data" + (" ou tratamento aprovado" if by_premise else "")
        sentences.append({"text": f"Em {label}, a parte da sua carteira {basis} ({show['covered_coverage']} do valor "
                                  f"investido) rendeu {show['covered_return']}, {movement} {show['covered_gain']}.",
                          "uses": ["covered_coverage", "covered_return", "covered_gain"]})
        sentences.append({"text": f"{'Ficou' if one else 'Ficaram'} fora dessa conta {len(left_out)} {'posição, que soma' if one else 'posições, que somam'} "
                                  f"{show['left_out_reported']} ({names}): para {'ela' if one else 'elas'} não há preço ou taxa com data que sustente um número.",
                          "uses": ["left_out_reported"]})
    if moved and "reclassified:cash" in show:
        labels = {(case_rule or {}).get("label_pt") for case_rule in result.get("reclassify_rules", [])} - {None}
        lead = "; ".join(sorted(labels)) or "Há títulos vencidos que não aparecem reaplicados nos documentos"
        sentences.append({"text": f"{lead}: {show['reclassified:cash']} contam como saldo disponível, parado, sem remuneração.",
                          "uses": ["reclassified:cash"]})
    if "account_return" not in show and result["statement"]["cash"] > 0:
        cash = "counted:cash" if "counted:cash" in show else "reported:cash"
        sentences.append({"text": f"O saldo disponível de {show[cash]} {'também ' if status != 'total' else ''}não entra nessa conta.",
                          "uses": [cash]})
    if premises:
        sentences.append({"text": f"Essa conta usa {'uma premissa aprovada' if len(premises) == 1 else 'premissas aprovadas'}: "
                                  f"{'; '.join(premises)}.", "uses": []})
    if result.get("restatement"):
        base = date.fromisoformat(str(result["snapshot"])[:10]).strftime("%d/%m/%Y")
        sentences.append({"text": "Esta é uma simulação. O extrato traz preços e cotas de uma data anterior; levamos as posições a "
                                  f"{base} pelas mesmas quantidades e cotas e usamos os preços do mês para medir a variação.", "uses": []})
    elif any(f.get("waiver_status") == "exercise" for f in result["flags"]):
        sentences.append({"text": "Esta é uma simulação. O extrato contém datas e preços antigos. Usamos os valores informados como referência e os preços do mês para estimar a variação.", "uses": []})
    if any(n["code"] == "refiled_after_cutoff" for leg in result["legs"] if leg.status in PUBLISHABLE for n in leg.notes):
        sentences.append({"text": "Alguns fundos reapresentaram dados depois da emissão. Usamos as cotas disponíveis hoje para as datas indicadas.", "uses": []})
    if result["flows"]["status"] == "assumed_none":
        sentences.append({"text": "A estimativa supõe posições constantes, sem compras, vendas, aportes ou saques até a emissão do extrato.",
                          "uses": []})
    # Price return is a method choice, true whether or not the absence of flows is confirmed.
    if any(leg.wrapper == "stock" and leg.status in PUBLISHABLE for leg in result["legs"]):
        sentences.append({"text": "Proventos em dinheiro não entram no retorno das ações.", "uses": []})
    if benchmarks:  # each index with data: one without it does not silence the other
        moves = [f"o {b['label']}{' variou' if i == 0 else ','} {show['benchmark:' + b['instrument']]}" for i, b in enumerate(benchmarks)]
        sentences.append({"text": f"No mesmo período, {' e '.join(moves)}.", "uses": [f"benchmark:{b['instrument']}" for b in benchmarks]})
    return sentences
