"""Full calculation for one case: statement, prices, returns, facts and reconciliation.

    python returns/run.py                       # from the workflow folder: the Enter exercise
    python returns/run.py --case albert_2025-04 --out <folder>

Reads cases/<case>/ (case.json, statement.json, holdings.csv, prices.csv) and writes to runs/returns/<case>/:
    facts.json          machine-readable facts, scenarios, flags and publication status
    by_holding.csv      one row per holding with both month-end values, gain, return and contribution
    scenarios.csv       labelled totals under each proposed treatment
    reconciliation.md   the advisor's reading of the same run, in Portuguese
    writer_block.txt    human-readable copy of the permitted wording and exclusions

Local files only. When the case names a statement PDF, it is read again and the run stops if the
file is missing or the stored rows differ. A run that succeeds says nothing about publication: read `publication.status`.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import engine  # noqa: E402
import facts as facts_module  # noqa: E402
import ingest  # noqa: E402
from facts import EXPOSURES_PT, WRAPPERS_PT, brl, pct, pp  # noqa: E402

PUBLICATION_PT = {"total": "total publicável", "partial": "parcial publicável, total bloqueado", "withheld": "nada publicável"}
IN_BASE = engine.PUBLISHABLE


def read_observations(path: Path) -> list[engine.Observation]:
    stamp = lambda text: datetime.fromisoformat(text) if text else None  # noqa: E731
    with path.open(encoding="utf-8", newline="") as handle:
        return [engine.Observation(r["instrument_id"], datetime.fromisoformat(r["observed_on"]).date(), Decimal(r["value"]), r["unit"],
                                   r["basis"], r["source"], stamp(r["published_at"]), stamp(r["revised_at"]), r["rights_state"])
                for r in csv.DictReader(handle)]


def load_case(case_dir: Path) -> tuple[dict, dict, list[dict], engine.PriceTable, str]:
    """Case inputs, with the statement re-read from its PDF when the case names one."""
    case = json.loads((case_dir / "case.json").read_text(encoding="utf-8"))
    statement, rows = ingest.load(case_dir)
    fresh = ingest.from_case(case_dir, case)
    if fresh is None:
        reread = "linhas do extrato usadas como estão gravadas; o caso não aponta um PDF"
    elif fresh != (statement, rows):
        raise ValueError("stored holdings.csv or statement.json differ from the statement PDF; run ingest.py and review the difference")
    else:
        reread = "PDF do extrato lido de novo; as linhas gravadas conferem"
    return case, statement, rows, engine.PriceTable(read_observations(case_dir / "prices.csv")), reread


def reconciliation(document: dict, case: dict, reread: str) -> str:
    """The same run for a human reader: scope, dates, coverage, evidence, assumptions, publication status."""
    covered, status = document["covered"], document["publication"]["status"]
    money = lambda value: brl(Decimal(str(value)))  # noqa: E731
    percent = lambda value, **kw: pct(Decimal(str(value)), **kw)  # noqa: E731
    lines = [
        "---", f"date: {document['snapshot']}", "---", "",
        f"# Conciliação da rentabilidade | conta {document['account']}", "",
        f"- **Período:** {document['period']['start']} a {document['period']['end']} ({document['period']['label_pt']}).",
        f"- **Extrato:** posição de {document['snapshot']}; informação usada até {document['cutoff']}.",
        f"- **Situação:** {PUBLICATION_PT[status]}.",
        f"- **Movimentações:** {document['flows'].get('basis_pt', document['flows']['status'])}",
        f"- **Leitura do extrato:** {reread}.", "",
    ]
    if document["publication"]["stops"]:
        lines += ["## Por que nada é publicado", ""] + [f"- `{s['reason']}`: {s['detail']}" for s in document["publication"]["stops"]] + [""]
    if covered:
        lines += [
            "## O que os dados sustentam", "",
            f"A parcela coberta soma {money(covered['reported'])} no extrato, "
            f"{next(f['display'] for f in document['facts'] if f['id'] == 'covered_coverage')} do valor investido de {money(document['statement']['invested'])}. "
            f"Ela valia {money(covered['opening'])} na abertura e {money(covered['closing'])} no fechamento: "
            f"variação de {money(covered['gain'])}, rentabilidade de {percent(covered['return_pct'])}.", "",
            "| Posição | Invólucro | Exposição | Extrato | Âncora | Abertura | Fechamento | Ganho | Retorno | Peso inicial | Contribuição |",
            "| --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
        ]
        for leg in document["legs"]:
            if leg["status"] not in IN_BASE or leg["scope"] != "invested":
                continue
            lines.append(f"| {leg['holding']} | {WRAPPERS_PT[leg['wrapper']]} | {EXPOSURES_PT[leg['exposure']]} | {money(leg['reported'])} | "
                         f"{leg['anchor_day'] or '-'} | {money(leg['opening'])} | {money(leg['closing'])} | {money(leg['gain'])} | "
                         f"{percent(leg['return_pct'])} | {percent(leg['weight_open_pct'], signed=False)} | {pp(Decimal(str(leg['contribution_pp'])))} |")
        lines += ["", "| Grupo | Abertura | Ganho | Retorno | Peso inicial | Contribuição |", "| --- | ---: | ---: | ---: | ---: | ---: |"]
        for attribute, names in (("wrapper", WRAPPERS_PT), ("exposure", EXPOSURES_PT)):
            for group in document[f"by_{attribute}"]:
                lines.append(f"| {names[group[attribute]]} ({'invólucro' if attribute == 'wrapper' else 'exposição'}) | {money(group['opening'])} | "
                             f"{money(group['gain'])} | {percent(group['return_pct'])} | {percent(group['weight_open_pct'], signed=False)} | "
                             f"{pp(Decimal(str(group['contribution_pp'])))} |")
        total_contribution = sum(leg["contribution_pp"] for leg in document["legs"] if leg["contribution_pp"] is not None)
        lines += ["", f"Conferência: as contribuições somam {total_contribution:.6f} p.p. e a rentabilidade é {covered['return_pct']:.6f}%.", ""]
        if document["account_view"]:
            whole = document["account_view"]
            lines += [f"Com o saldo disponível, o patrimônio valia {money(whole['opening'])} na abertura e {money(whole['closing'])} no fechamento: "
                      f"variação de {money(whole['gain'])}, rentabilidade de {percent(whole['return_pct'])}.", ""]
    if document["publication"]["blocked"]:
        lines += ["## O que está bloqueado e o que libera", ""]
        for item in document["publication"]["blocked"]:
            lines.append(f"**{item['what_pt']}**")
            for why in item["why"]:
                holding = f"{why['holding']} ({money(why['reported_brl'])}): " if "holding" in why else ""
                detail = f" ({why['detail']})" if why.get("detail") else ""
                lines.append(f"- {holding}{why['reason_pt']}{detail}. {why.get('release_pt', '')}".rstrip())
            lines.append("")
    if document["scenarios"]:
        lines += ["## Cenários rotulados (não publicáveis sem aprovação)", "",
                  "| Cenário | Aprovado | Investido | Patrimônio | Ganho investido |", "| --- | --- | ---: | ---: | ---: |"]
        for scenario in document["scenarios"]:
            invested, account = scenario["invested"], scenario["account"]
            lines.append(f"| {scenario['label_pt']} | {'sim' if scenario['approved'] else 'não'} | "
                         f"{percent(invested['return_pct']) if invested else 'incompleto'} | {percent(account['return_pct']) if account else 'incompleto'} | "
                         f"{money(invested['gain']) if invested else ''} |")
        lines.append("")
    lines += ["## Fontes e datas de publicação", "", "| Posição | Situação | Início | Fim | Âncora | Publicação da âncora | Fonte | Observações |",
              "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    for leg in document["legs"]:
        evidence = leg["evidence"]
        cells = [f"{evidence[k]['value']} em {evidence[k]['day']}" if evidence else "" for k in ("start", "end", "anchor")]
        reason = "" if leg["status"] != "unresolved" else f"{leg['reason_pt']} ({leg['detail']})"
        decision = f" ({leg['approved_by']})" if leg["approved_by"] else ""
        if rename := leg.get("rename"):
            decision += f" · {rename['current_ticker']} desde {rename['effective']}"
        lines.append(f"| {leg['holding']} | {facts_module.STATUS_PT[leg['status']]}{decision} | {cells[0]} | {cells[1]} | {cells[2]} | "
                     f"{evidence['anchor']['published_at'] if evidence else ''} | {evidence['anchor']['source'] if evidence else ''} | "
                     f"{'; '.join([reason] + leg['notes_pt']).strip('; ')} |")
    lines += ["", "## Sinais do extrato e dos dados", "",
              "Gravidade: `block` impede a publicação; `review` impede até uma decisão registrada dispensar; `info` só informa.", "",
              "| Sinal | Posição | Gravidade | Dispensa | Detalhe técnico |", "| --- | --- | --- | --- | --- |"]
    for flag in document["flags"]:
        waiver = f"{flag['waived_by']} ({flag['waiver_status']})" if "waived_by" in flag else ""
        lines.append(f"| {flag['label_pt']} (`{flag['flag']}`) | {flag['holding']} | {flag['severity']} | {waiver} | {flag['detail']} |")
    lines += ["", "## Frases liberadas para a carta", ""] + [f"- {sentence['text']}" for sentence in document["wording"]] + [""]
    return "\n".join(lines)


def writer_block(document: dict) -> str:
    """The approved sentences and what is blocked, as text for a person to read. No prompt and no later step reads it."""
    period = document["period"]
    lines = [
        "RETURNS FACTS (computed by code; the model does no arithmetic)",
        f"Account {document['account']} | period {period['start']} to {period['end']} | publication status: {document['publication']['status']}",
        "Rules: state performance only with the sentences below, copied together, in order, unchanged. Do not add, round, combine or infer any other",
        "return, gain, contribution or comparison, for the portfolio or for any holding.",
        "",
        "Sentences approved for the letter (Portuguese):",
    ]
    lines += [f"- {sentence['text']}" for sentence in document["wording"]]
    blocked = [item["what_pt"] for item in document["publication"]["blocked"]]
    if blocked:
        lines += ["", "Not available, do not state or estimate: " + "; ".join(blocked) + "."]
    return "\n".join(lines) + "\n"


def write_outputs(out: Path, document: dict, case: dict, reread: str) -> None:
    out.mkdir(parents=True, exist_ok=True)
    text = lambda name, content: (out / name).write_text(content, encoding="utf-8", newline="\n")  # noqa: E731
    text("facts.json", json.dumps(document, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
    text("reconciliation.md", reconciliation(document, case, reread))
    text("writer_block.txt", writer_block(document))
    fixed = lambda value, places: "" if value is None else f"{value:.{places}f}"  # noqa: E731
    with (out / "by_holding.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["holding", "wrapper", "exposure", "scope", "status", "reported_brl", "anchor_day", "opening_brl", "closing_brl",
                         "gain_brl", "return_pct", "weight_open_pct", "contribution_pp", "instrument", "start_price", "end_price",
                         "anchor_price", "source", "anchor_published_at", "reason", "detail",
                         "statement_day", "statement_price", "units", "units_basis"])
        for leg in document["legs"]:
            evidence = leg["evidence"]
            writer.writerow([leg["holding"], leg["wrapper"], leg["exposure"], leg["scope"], leg["status"], fixed(leg["reported"], 2),
                             leg["anchor_day"] or "", fixed(leg["opening"], 2), fixed(leg["closing"], 2), fixed(leg["gain"], 2),
                             fixed(leg["return_pct"], 4), fixed(leg["weight_open_pct"], 4), fixed(leg["contribution_pp"], 4), leg["instrument"],
                             *(evidence[k]["value"] if evidence else "" for k in ("start", "end", "anchor")),
                             evidence["anchor"]["source"] if evidence else "", evidence["anchor"]["published_at"] if evidence else "",
                             leg["reason"], leg["detail"],
                             *((stated["day"], stated["value"], fixed(Decimal(stated["units"]), 4) if stated["units"] else "", stated["units_basis"])
                               if (stated := (evidence or {}).get("statement")) else ("", "", "", ""))])
    with (out / "scenarios.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["scenario", "label_pt", "approved", "invested_opening_brl", "invested_gain_brl", "invested_return_pct",
                         "account_opening_brl", "account_gain_brl", "account_return_pct", "unpriced"])
        for scenario in document["scenarios"]:
            invested, account = scenario["invested"] or {}, scenario["account"] or {}
            writer.writerow([scenario["id"], scenario["label_pt"], scenario["approved"], fixed(invested.get("opening"), 2),
                             fixed(invested.get("gain"), 2), fixed(invested.get("return_pct"), 4), fixed(account.get("opening"), 2),
                             fixed(account.get("gain"), 2), fixed(account.get("return_pct"), 4), "; ".join(scenario["unpriced"])])


def run(case_dir: Path) -> tuple[dict, dict, str]:
    case, statement, rows, table, reread = load_case(case_dir)
    result = engine.evaluate(case, statement, rows, table)
    return facts_module.build(result, case, table), case, reread


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--case", default="albert_2025-04", help="folder name under cases/")
    parser.add_argument("--out", type=Path, help="output folder (default: runs/returns/<case>/)")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        document, case, reread = run(HERE / "cases" / args.case)
    except (OSError, ValueError, LookupError, ArithmeticError, ImportError) as error:
        parser.exit(1, f"Run stopped: {error}\n")
    target = args.out or HERE.parent / "runs" / "returns" / args.case
    write_outputs(target, document, case, reread)
    covered = document["covered"]
    print(f"{document['client']} | account {document['account']} | {document['period']['start']} to {document['period']['end']} | cutoff {document['cutoff']}")
    print(f"publication: {document['publication']['status']}")
    if covered:
        print(f"covered: {covered['holdings']} holdings, {covered['coverage_pct']:.2f}% of invested | "
              f"{covered['opening']:,.2f} -> {covered['closing']:,.2f} | gain {covered['gain']:+,.2f} | return {covered['return_pct']:+.4f}%")
    for item in document["unresolved"]:
        print(f"unresolved: {item['holding']} ({item['reported']:,.2f}) {item['reason']}")
    for scenario in document["scenarios"]:
        invested, account = scenario["invested"], scenario["account"]
        print(f"scenario {scenario['id']:<12} invested {invested['return_pct']:+.4f}% " if invested else f"scenario {scenario['id']:<12} invested incomplete ",
              f"| account {account['return_pct']:+.4f}%" if account else "| account incomplete", "| approved" if scenario["approved"] else "| proposed")
    print(f"outputs: {target}")
