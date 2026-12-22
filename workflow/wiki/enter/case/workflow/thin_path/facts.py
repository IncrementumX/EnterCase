"""Build the facts package of the thin path: everything the letter may state, already formatted.

Run from the repository root (every input defaults to the case of the exercise; only --out is required):

    python -X utf8 wiki/enter/case/workflow/thin_path/facts.py --out tmp/enter-thin/facts.json

case_inputs runs the returns engine, verifies identity and checks the dates. The opening and closing
dates bound the reported month. Positions, weights and proposals use the close. The statement date
is both the issue date and the information cutoff (DEC-36).

returns_contract supplies the engine's sentences and facts and reconciles closing values before the
recommendation rule runs. letter_text gathers what the writer words the letter from (DEC-42): per section the figures
as markers, the proposals table, the rule's conditions. letter_view builds the exhibits and the notes. letter_format
supplies the Brazilian Portuguese display conventions.

The full package (--out) holds the sources, every marker with its source for the trace, the rule and the exhibits.
writer_input.json feeds the graph's context and validation nodes. It supplies the month's
situation, which picks the writer's prompt, and per section the facts and markers. Positions, the statement's
warnings, the advisor's list and every source stay out of it.

Stops with exit code 2 and one line naming the reason (an input missing or unreadable, the engine stopped, an
identity or a date that does not match); no facts file is written then, so a stale package can never feed a run.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # explicit, so python -I works too
sys.path.insert(0, str(HERE.parent / "macro_v5"))
import recommend  # noqa: E402
from cache import CacheError, DEFAULT_CACHE, load_or_extract  # noqa: E402
from case_inputs import DEFAULT_CASE, InputError, Inputs, check_identity, letter_dates, load  # noqa: E402
from letter_format import long_date, short_date  # noqa: E402
from letter_text import (allocation_facts, condition_facts, holding_keys, overview_facts, portfolio_facts, proposal_facts,  # noqa: E402
                         proposals_table, scenario_links)
from letter_view import letter_view  # noqa: E402
from returns_contract import holding_name, performance_block, position_of  # noqa: E402

# The engine groups holdings by economic exposure for the return; the rule classes them by XP's policy.
# Where the two disagree the class is a question for the advisor (E-08), never a silent choice.
EXPOSURE_CLASS = {"equity": "br_equity", "multimarket": "multimarket", "post_fixed_credit": "post_fixed",
                  "inflation_linked": "inflation"}


def build(inp: Inputs, macro_cache: Path = DEFAULT_CACHE) -> dict:
    check_identity(inp)
    dates = letter_dates(inp)
    returns, params, profile, statement = inp.returns, inp.params, inp.profile, inp.statement
    block = performance_block(returns)
    portfolio, position = position_of(inp, block["status"], dates)
    first_name = statement["client"].split()[0]
    position_day, issue_day = short_date(dates["position"]), short_date(dates["issue"])

    # Only an explicit reviewed commitment can activate the rule's existing cash reserve input.
    expenses = inp.case.get("known_expenses_brl")
    if expenses is not None:
        if (type(expenses) not in (int, float) or not 0 <= expenses < float("inf")
                or Decimal(str(expenses)).as_tuple().exponent < -2):
            raise InputError("known_expenses_brl must be a non-negative BRL amount in whole cents")
    if portfolio is not None:
        rule = recommend.recommend(portfolio, profile["class"], params, inp.case["profile_criteria"], cash_reserve=expenses)
    else:
        rule = recommend.not_run(f"no complete position on {position_day}: {position['reason']}", [])
    src_returns = f"returns engine, case {returns.get('case')}"
    src_position = f"{src_returns}: closing values of {position_day}, in cents"
    src_statement = f"statement of {issue_day}, as stored in the case"
    src_rule = (f"recommend.py on house_params.json and the case's profile criteria: XP {rule['policy'] or 'unmapped'} policy, "
                f"XP's published bands, {params['instruments']['source_pt']}")

    def marker(value: str, label: str, source: str) -> dict:
        return {"value": value, "label": label, "source": source}

    # ---- what the writer words the letter from (DEC-42): per section, the facts and the markers that carry each figure.
    # The situation picks the writer's prompt: with proposals, without them, or a month not wholly measured.
    letter_markers = {
        "first_name": marker(first_name, "Client's first name; code opens the letter with it", src_statement),
        "advisor": marker(statement["advisor"], "Advisor's name; code signs the letter with it", src_statement),
        "month": marker(dates["month_pt"], "The month the letter reports", src_returns),
        "position_date": marker(position_day, "Date of every position, weight and proposal amount in the letter: the last day of the month reported", src_returns),
        "profile": marker(profile["class"], "Client's investment profile", "risk profile"),
        "report_month": marker(long_date(inp.report["date"]).split(" de ")[1], "Month of the macro forecast", "macro report"),
        "report_date": marker(long_date(inp.report["date"]), "Publication date of XP's macro report", "macro report"),
        # The year the letter speaks of, whenever it is read: it picks XP's projections and names them in the scenario.
        "letter_year": marker(str(dates["position"].year), "Year of the position date: the year whose XP projections the scenario states", src_returns),
    }
    situation = "partial" if block["status"] != "total" else "proposal" if rule["status"] == "proposal" else "no_proposal"
    # The classes the advisor must confirm before sending. A class set by an override carries its own evidence (Brave in
    # alternatives, DEC-40): allocation class and return benchmark differ there on purpose, so it is not a question.
    exposures = {leg["holding"]: leg["exposure"] for leg in returns["legs"]}
    class_checks = [{"holding": h["name"], "rule_class": h["class"], "engine_exposure": exposures[h["name"]], "value": h["value"]}
                    for h in rule["holdings"] if h["class"] != "cash" and not h["class_source"]
                    and EXPOSURE_CLASS.get(exposures[h["name"]]) != h["class"]]
    # The page comes first: the prose is worded from the rows it prints.
    view = letter_view(inp, block, portfolio, rule, dates, class_checks)
    table = proposals_table(rule)
    # Identity belongs to the complete, validated statement, before any ranking or field selection.
    holding_refs = holding_keys({leg["holding"]: holding_name(leg) for leg in returns["legs"]})
    overview = overview_facts(returns, block, portfolio, dates["month_pt"])
    positions = portfolio_facts(view["position"], holding_refs, params["classes"])
    before, monitoring = condition_facts(rule, params, portfolio, holding_refs, positions["markers"])
    links = scenario_links(params, rule, portfolio, overview)
    if monitoring:
        monitoring["link"] = f"Carteira recomendada da XP: {params['instruments']['page_url']}"
    writer = {
        "situation": situation,
        "letter": {"markers": {name: {"value": m["value"], "label": m["label"]} for name, m in letter_markers.items()}},
        "overview": {**overview, "full_month": block["status"] == "total",
                     "fixed": block["sentences"] if block["status"] == "withheld" else []},
        "portfolio": positions,
        "scenario": {"report_title": inp.report["title"], "editorial": inp.report["editorial"], "links": links},
        "proposals": {"intro": table["intro"], "none": table["none"],
                      "allocation": allocation_facts(rule, params, portfolio), "items": proposal_facts(rule, params, portfolio, table)},
        "before_execution": before,
        "monitoring": monitoring,
    }
    if inp.macro_actuals:
        # The graph pins this input by digest. Source files and URLs stay out of the model payload.
        writer["scenario"]["actuals"] = {"year": inp.macro_actuals["year"], "rows": inp.macro_actuals["rows"],
                                         "published": inp.macro_actuals["source"]["published"]}
    # One catalog for the trace: every marker the writer may use, with its source. A name means one value everywhere,
    # and the first section that states it gives its label and source.
    engine = re.compile(r"(?:invested|net_worth)_(?:return|gain|result)|portfolio_result|(?:cdi|ibov)_(?:return|move)"
                        r"|(?:holding|class)_\w+_(?:return|result|against|contribution)")
    sections = [("position", overview["markers"]), ("position", positions["markers"]), *[("scenario", link["markers"]) for link in links.values()],
                *[("rule", item["markers"]) for item in writer["proposals"]["items"]], *[("rule", item["markers"]) for item in before],
                *([("rule", monitoring["markers"])] if monitoring else [])]
    markers = dict(letter_markers)
    for section, entries in sections:
        for name, entry in entries.items():
            if name in markers:
                if markers[name]["value"] != entry["value"]:
                    raise InputError(f"marker {name} has two values: {markers[name]['value']} and {entry['value']}")
                continue
            source = src_position if section == "position" else src_rule
            markers[name] = {**entry, "source": src_returns if engine.fullmatch(name) else source}

    # ---- what the advisor must see before sending: the engine's signals
    signals: dict[tuple, list[str]] = {}
    for flag in returns.get("flags", []):
        waiver = f"waived by {flag['waived_by']} ({flag['waiver_status']})" if flag.get("waived_by") else "no waiver"
        signals.setdefault((flag["flag"], flag["severity"], waiver), []).append(flag.get("holding") or "statement")
    warnings = [f"{name} [{severity}, {waiver}]: {', '.join(holdings)}" for (name, severity, waiver), holdings in signals.items()]
    if len(profile["name_in_file"].split()) == 1:
        warnings.append(f"profile names the client by first name only ({profile['name_in_file']}); linked to the statement by it")

    macro = load_or_extract(inp.report_path, macro_cache, inp.sources["report"]["sha256"])
    if inp.actuals_path:
        macro["actuals"] = {"file": str(inp.actuals_path), "sha256": inp.sources["macro_actuals"]["sha256"]}

    return {
        "schema": "enter-thin-facts/16",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "case": returns.get("case"),
        "sources": inp.sources,
        "macro": macro,
        "identity": {"client": statement["client"], "first_name": first_name, "account": statement["account"],
                     "advisor": statement["advisor"]},
        "dates": {"opening": dates["opening"].isoformat(), "position": dates["position"].isoformat(), "issue": dates["issue"].isoformat(),
                  "cutoff": dates["cutoff"].isoformat(), "month_pt": dates["month_pt"]},
        "profile": {k: profile[k] for k in ("class", "goal", "compatible_products")},
        "report": {"title": inp.report["title"], "date": inp.report["date"].isoformat()},
        "publication": {"status": block["status"], "engine_status": returns["publication"].get("status"),
                        "contract_error": block["contract_error"],
                        "stops": returns["publication"].get("stops", []), "blocked": returns["publication"].get("blocked", [])},
        "performance": {"status": block["status"], "sentences": block["sentences"], "facts": block["facts"],
                        "source": f"{src_returns}: wording, whole and in order"},
        "markers": markers,
        "writer": writer,
        "recommendation": {"status": rule["status"], "reason": rule["reason"]},
        "position": position,
        "triggers": rule["triggers"],
        "letter": view,
        "statement_warnings": warnings,
        "class_checks": class_checks,
        "rule": {"known_expenses": expenses,
                 **{k: rule[k] for k in ("status", "reason", "policy", "classes", "holdings", "allocation_after", "allocation_alternative",
                                         "instruments", "limits", "proposals", "advisor_pending", "considerations")}},
    }


def writer_input(facts: dict) -> dict:
    """The writer's view of the package, which is also what the graph's Code node assembles the letter from: the
    situation, the profile and, per section, the facts and markers. Sources, positions, the statement's warnings and
    the advisor's list stay in the package."""
    return {"schema": "enter-thin-writer/12", "profile": facts["profile"], **facts["writer"]}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--case", type=Path, default=DEFAULT_CASE, help="case folder of the returns engine (case.json, statement.json, holdings.csv, prices.csv)")
    parser.add_argument("--profile", type=Path, help="risk profile (default: the file the case names)")
    parser.add_argument("--report", type=Path, help="macro report (default: the file the case names)")
    parser.add_argument("--params", type=Path, default=HERE / "house_params.json")
    parser.add_argument("--macro-cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    writer_out = args.out.with_name("writer_input.json")
    returns_dir = args.out.with_name("returns")

    def clear() -> None:  # nothing from an earlier run may feed this one, the engine's folder included
        for stale in (args.out, writer_out):
            stale.unlink(missing_ok=True)
        shutil.rmtree(returns_dir, ignore_errors=True)

    clear()
    try:
        inp = load(args.case, returns_dir, args.profile, args.report, args.params)
        facts = build(inp, args.macro_cache)
    except CacheError as exc:
        print(f"STOPPED: macro table review required: {exc}", file=sys.stderr)
        return 2
    except InputError as exc:
        print(f"STOPPED: {exc}", file=sys.stderr)
        return 2
    args.out.parent.mkdir(parents=True, exist_ok=True)
    # allow_nan=False: a NaN or an infinity must stop here, not reach the letter as text.
    args.out.write_text(json.dumps(facts, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    writer_out.write_text(json.dumps(writer_input(facts), ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    rec = facts["recommendation"]
    print(f"facts: returns {facts['publication']['status']}, position {'complete' if facts['position']['complete'] else 'incomplete'}, "
          f"{len(facts['markers'])} markers, situation {facts['writer']['situation']}, recommendation {rec['status']} ({len(facts['writer']['proposals']['items'])} proposals) "
          f"-> {args.out} (writer: {writer_out.name}; engine: {returns_dir.name}/)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
