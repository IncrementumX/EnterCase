"""Load the case and check that the inputs describe one client and reporting period.

facts.py calls load to run the returns engine in a fresh folder and record source
hashes. It calls check_identity and letter_dates before applying the rule.
"""

from __future__ import annotations

import csv
import hashlib
import json
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

import recommend
from letter_format import PT_MONTHS, short_date

RETURNS = Path(__file__).resolve().parent.parent / "returns"
DEFAULT_CASE = RETURNS / "cases" / "albert_2025-04"
RETURNS_SCHEMA = "enter-returns/1"


class InputError(Exception):
    """An input is missing, unreadable or inconsistent with another: the run stops and writes nothing."""


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(path: Path, what: str) -> Path:
    if not path.is_file():
        raise InputError(f"{what} not found: {path}")
    return path


def read_json(path: Path, what: str) -> dict:
    try:
        return json.loads(require(path, what).read_text(encoding="utf-8"))
    except ValueError as exc:
        raise InputError(f"{what} is not valid JSON: {path} ({exc})") from exc


def read_profile(path: Path) -> dict:
    text = require(path, "Risk profile").read_text(encoding="utf-8")
    profile_class = re.search(r"Classificação do Perfil de Investimento:\s*(\w+)", text)
    who = re.search(r"Perfil de Risco do Cliente:\s*([^\r\n]+)", text)
    goal = re.search(r"O foco do investidor é ([^.]+)\.", text)
    products = re.findall(r"^[a-z]\.\s+(.+?):\s*$", text, flags=re.M)
    if not (profile_class and who and goal and products):
        raise InputError(f"Risk profile not in the expected layout (class, client, goal and products): {path}")
    return {"class": profile_class.group(1), "name_in_file": who.group(1).strip(),
            "goal": goal.group(1).strip(), "compatible_products": products}


def editorial_of(text: str) -> str | None:
    """XP's editorial, the qualitative view beside the projections (DEC-49): the page that heading opens, below the running
    header and without the page number. None when no page has it, when more than one does, or when the page ends in the
    middle of a sentence, because the text would then go on to a page that nothing here tells apart."""
    found = []
    for page in text.split("\f"):
        lines = [line.strip() for line in page.splitlines() if line.strip()]
        start = next((i for i, line in enumerate(lines[:2]) if re.match(r"editorial\b", line, re.I)), None)
        if start is not None:
            found.append(lines[start:-1] if lines[-1].isdigit() else lines[start:])
    if len(found) != 1 or len(found[0]) < 2 or not re.search(r"[.!?][”\"')]*$", found[0][-1]):
        return None
    heading, *body = found[0]
    return f"{heading}\n{' '.join(body)}"


def read_report(path: Path) -> dict:
    """The report is its own piece (DEC-28): its publication date gates the whole run."""
    try:
        text = require(path, "Macro report").read_text(encoding="utf-8-sig")
    except UnicodeError as exc:
        raise InputError(f"Macro report must be UTF-8: {path}") from exc
    m = re.match(r"\s*(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})", text, re.I)
    if not m or m.group(2).lower() not in PT_MONTHS:
        raise InputError(f"Macro report without a publication date on its first line: {path}")
    try:
        published = date(int(m.group(3)), PT_MONTHS.index(m.group(2).lower()) + 1, int(m.group(1)))
    except ValueError as exc:
        raise InputError(f"Macro report with an invalid publication date: {path}") from exc
    title = re.search(r"Brasil Macro Mensal\s*\n\s*([^\r\n]+)", text)
    return {"date": published, "title": title.group(1).strip() if title else "Brasil Macro Mensal", "editorial": editorial_of(text)}


def run_engine(case_dir: Path, out_dir: Path) -> dict:
    """Run the returns engine in its own process, with a new output folder per run. When it stops (exit 1), its reason
    stops this run too.

    The engine joins --case to its own cases/ folder; an absolute path replaces that folder, so any case folder
    can be given."""
    shutil.rmtree(out_dir, ignore_errors=True)
    result = subprocess.run([sys.executable, "-B", str(RETURNS / "run.py"), "--case", str(case_dir.resolve()), "--out", str(out_dir)],
                            capture_output=True, text=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        shutil.rmtree(out_dir, ignore_errors=True)  # the engine writes nothing on a stop; make sure of it
        reason = (result.stderr.strip().splitlines() or ["no message"])[-1].removeprefix("Run stopped: ")
        raise InputError(f"the returns engine stopped: {reason}")
    return read_json(out_dir / "facts.json", "Returns engine output")


def read_stored_statement(case_dir: Path) -> tuple[dict, dict[str, dict]]:
    """The statement as the engine stores it: the header, and one row per holding by its printed name."""
    statement = read_json(case_dir / "statement.json", "Stored statement header")
    with require(case_dir / "holdings.csv", "Stored statement rows").open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    names = [row.get("holding", "") for row in rows]
    if not rows or len(set(names)) != len(names):
        raise InputError(f"Stored statement rows empty or with a repeated holding: {case_dir / 'holdings.csv'}")
    return statement, {row["holding"]: row for row in rows}


@dataclass
class Inputs:
    returns: dict  # the engine's facts.json of this run
    case: dict  # the engine's case.json
    statement: dict  # stored statement header
    rows: dict[str, dict]  # stored statement rows by holding
    profile: dict
    report: dict
    params: dict
    sources: dict  # name -> {"file", "sha256"}
    report_path: Path
    macro_actuals: dict | None
    actuals_path: Path | None


def load(case_dir: Path, returns_dir: Path, profile_txt: Path | None, report_txt: Path | None, params_json: Path) -> Inputs:
    case = read_json(case_dir / "case.json", "Case file")
    named = case.get("statement", {})
    # The profile's criteria are the client's data, typed in the case from the profile until it is read as data (DEC-33).
    criteria = case.get("profile_criteria") or {}
    if not (criteria.get("products") and criteria.get("min_rating") and criteria.get("investor") in recommend.INVESTOR_LEVEL
            and ("stock" not in criteria["products"] or isinstance(criteria.get("stocks_pay_dividends"), bool))):
        raise InputError("the case states no complete profile_criteria (products, min_rating, investor and, with stocks, "
                         f"stocks_pay_dividends): {case_dir / 'case.json'}")

    def resolve(given: Path | None, key: str, what: str) -> Path:
        if given is not None:
            return given
        if not named.get(key):
            raise InputError(f"{what} not given and not named by the case ({case_dir / 'case.json'})")
        return (case_dir / named[key]).resolve()

    profile_txt = resolve(profile_txt, "profile", "Risk profile")
    report_txt = resolve(report_txt, "report", "Macro report")
    actuals_path = (case_dir / named["macro_actuals"]).resolve() if named.get("macro_actuals") else None
    macro_actuals = read_json(actuals_path, "Macro actuals") if actuals_path else None
    profile = read_profile(profile_txt)
    # The case was reviewed with one profile file: another file under the same account is another case.
    reviewed = named.get("profile_sha256_lf")
    if reviewed and hashlib.sha256(profile_txt.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != reviewed:
        raise InputError(f"the risk profile given ({profile_txt.name}) is not the file the case was reviewed with (sha256)")
    reviewed_actuals = named.get("macro_actuals_sha256_lf")
    if actuals_path and (not reviewed_actuals or hashlib.sha256(actuals_path.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != reviewed_actuals):
        raise InputError(f"the macro actuals given ({actuals_path.name}) are not the file the case was reviewed with (sha256)")
    report = read_report(report_txt)
    params = read_json(params_json, "House parameters")
    statement, rows = read_stored_statement(case_dir)
    returns = run_engine(case_dir, returns_dir)
    files = {"returns": returns_dir / "facts.json", "case": case_dir / "case.json", "statement": case_dir / "statement.json",
             "holdings": case_dir / "holdings.csv", "profile": profile_txt, "report": report_txt, "house_params": params_json}
    if actuals_path:
        files["macro_actuals"] = actuals_path
    return Inputs(returns, case, statement, rows, profile, report, params,
                  {name: {"file": path.name, "sha256": sha256(path)} for name, path in files.items()}, report_txt.resolve(),
                  macro_actuals, actuals_path)


# ---- checks on what was read ----------------------------------------------------------------------------

def same_person(profile_name: str, statement_name: str) -> bool:
    """The case's profile names the client by first name only ("Albert"), so a one-word name is matched to the
    statement's first name and flagged; a longer name must be the statement's full name."""
    a, b = profile_name.casefold().split(), statement_name.casefold().split()
    return a == b[:1] if len(a) == 1 else a == b


def check_identity(inp: Inputs) -> None:
    """One client, one account and one statement date across the engine's document, the stored statement and the
    case; the same holdings and printed amounts in the document and in the stored rows."""
    returns, statement, case = inp.returns, inp.statement, inp.case
    if returns.get("schema") != RETURNS_SCHEMA:
        raise InputError(f"returns document with schema {returns.get('schema')!r}, expected {RETURNS_SCHEMA!r}")
    for key, pairs in (("client", (returns.get("client"), statement.get("client"))),
                       ("account", (returns.get("account"), statement.get("account"), case.get("account"))),
                       ("statement date", (returns.get("snapshot"), statement.get("snapshot"), case.get("snapshot")))):
        if len(set(pairs)) != 1 or not pairs[0]:
            raise InputError(f"identity: the {key} differs between the returns document, the stored statement and the case "
                             f"({', '.join(str(p) for p in pairs)})")
    if not str(statement.get("advisor", "")).strip():
        raise InputError("identity: the statement names no advisor to sign the letter")
    legs = {leg["holding"]: leg for leg in returns["legs"]}
    if len(legs) != len(returns["legs"]) or set(legs) != set(inp.rows):
        odd = sorted(set(legs) ^ set(inp.rows))
        raise InputError(f"origin: the returns document and the stored statement list different holdings ({', '.join(odd) or 'a repeated name'})")
    for name, leg in legs.items():
        if recommend.cents(leg["reported"]) != recommend.cents(float(inp.rows[name]["reported_value_brl"])):
            raise InputError(f"origin: {name} is printed as {inp.rows[name]['reported_value_brl']} in the stored statement and as "
                             f"{leg['reported']} in the returns document")
    if not same_person(inp.profile["name_in_file"], statement["client"]):
        raise InputError(f"identity: profile of {inp.profile['name_in_file']} does not match the statement of {statement['client']}")


def letter_dates(inp: Inputs) -> dict:
    """The three dates of the letter (DEC-36), checked against each other and against the report."""
    returns = inp.returns
    try:
        opening, position = (date.fromisoformat(returns["period"][key]) for key in ("start", "end"))
        issue = date.fromisoformat(returns["snapshot"])
        cutoff = datetime.fromisoformat(returns["cutoff"])
    except (KeyError, TypeError, ValueError) as exc:
        raise InputError(f"period: the returns document lacks a readable period, statement date or cutoff ({exc})") from exc
    if not opening < position <= issue:
        raise InputError(f"period: expected opening < position date <= statement date, got {opening}, {position}, {issue}")
    if cutoff.date() != issue:
        raise InputError(f"cutoff: the information cutoff ({cutoff.isoformat()}) is not on the statement date ({issue})")
    if inp.report["date"] > issue:
        raise InputError(f"cutoff: report published on {short_date(inp.report['date'])}, after the statement of {short_date(issue)}")
    month = returns["period"].get("label_pt")
    if not month:
        # The engine checks that the dates cover a month only when the case names it. Naming the month here would
        # put a month's heading and "no mês" on a shorter interval.
        raise InputError(f"period: the returns document covers {short_date(opening)} to {short_date(position)} without a month label; "
                         "the monthly letter reports a whole month, named by the case")
    return {"opening": opening, "position": position, "issue": issue, "cutoff": cutoff, "month_pt": month}
