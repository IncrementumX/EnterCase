"""Read a brokerage statement PDF into inspectable rows and reconcile the statement with itself.

    python wiki/enter/case/workflow/returns/ingest.py --case albert_2025-04

Writes the case's holdings.csv (one row per position, cash included) and statement.json (header,
totals and reconciliation checks). run.py reads those two files; when the case names a PDF it reads
the PDF again and stops if the stored rows no longer match.

The two readers in returns/readers are independent (one
pairs the page halves by word position and works in floats, the other by text lines and works in
Decimal); a statement is accepted only when both return the same positions, totals and date. The
reconciliation checks are verify_account's A1 to A8. Requires PyMuPDF.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
from decimal import Decimal
from pathlib import Path

if __package__:
    from .readers import profitability as by_lines, verify_account as by_position
else:  # Direct CLI or imported by run.py from the returns directory.
    from readers import profitability as by_lines, verify_account as by_position

HERE = Path(__file__).resolve().parent

WRAPPERS = {"stocks": "stock", "funds": "fund", "fixed_income": "fixed_income"}
CASH_LABEL = "Saldo Disponível"
# Reconciliation warnings from verify_account -> the flag a case may waive by decision.
FLAG_BY_CHECK = {
    "A5 position = quantity x last price": "quantity_price_gap",
    "A8 fund quote date supports the snapshot": "stale_quote_date",
    "A8 fixed-income maturity after snapshot": "matured_fixed_income",
    "A8 investment date = application date": "date_mismatch",
}
HOLDING_COLUMNS = ["holding", "wrapper", "scope", "reported_value_brl", "allocation_pct", "quantity", "last_price_brl",
                   "applied_brl", "quote_date", "application_date", "maturity_date", "market_rate", "pages"]
PRINT_ROUNDING_BRL = Decimal("0.005")


def read(pdf: Path, control_csv: Path | None = None) -> tuple[dict, list[dict]]:
    """Statement header with checks, and holdings rows. Raises when the two readers disagree."""
    import fitz

    first = by_position.read_statement(pdf)
    second = by_lines.read_statement(pdf)
    positions = {p["asset"]: p for p in second["positions"]}
    same = (len(first.assets) == len(positions) == len({a.name for a in first.assets})
            and all(a.name in positions and abs(Decimal(str(a.position)) - positions[a.name]["position"]) == 0 for a in first.assets)
            and first.snapshot == second["date"]
            and Decimal(str(first.invested)) == second["invested"] and Decimal(str(first.cash)) == second["cash"])
    if not same:
        raise ValueError("the two independent statement readers disagree; refuse to continue")
    with fitz.open(pdf) as document:
        text = "\n".join(page.get_text() for page in document)
    stamp = re.search(r"Conta:\s*(\d+)\s*\|\s*(\d{2}/\d{2}/\d{4}),\s*(\d{2}:\d{2})", text)
    if not stamp or stamp[1] != first.account:
        raise ValueError("account and timestamp line not found or inconsistent")

    prices = by_position.read_prices(control_csv) if control_csv else {}
    checks = []
    for check in by_position.reconcile(first, prices)[0]:
        if check.code.startswith("A7") and not control_csv:
            continue
        holding = re.search(r"\[(.+)\]$", check.code)
        name = check.code[: holding.start()].strip() if holding else check.code
        flag = FLAG_BY_CHECK.get(name, "statement_integrity" if check.status == "FAIL" else "statement_warning")
        checks.append({"check": name, "holding": holding[1] if holding else "", "status": check.status,
                       "flag": "" if check.status == "PASS" else flag, "detail": check.detail})

    iso = lambda value: value.isoformat() if value else ""  # noqa: E731
    plain = lambda value: "" if value is None else str(value)  # noqa: E731
    rows = []
    for asset in first.assets:
        p = positions[asset.name]
        rows.append({
            "holding": asset.name, "wrapper": WRAPPERS[asset.asset_class], "scope": "invested",
            "reported_value_brl": plain(p["position"]), "allocation_pct": plain(p.get("allocation_pct")),
            "quantity": plain(p.get("quantity")), "last_price_brl": plain(p.get("last_price")), "applied_brl": plain(p.get("applied")),
            "quote_date": iso(p.get("quote_date")), "application_date": iso(p.get("applied_on")),
            "maturity_date": iso(p.get("maturity")), "market_rate": p.get("rate", ""), "pages": p["pages"],
        })
        if p.get("quantity") is not None and p.get("last_price") is not None:
            gap = p["position"] - p["quantity"] * p["last_price"]
            for check in checks:
                if check["holding"] == asset.name and check["check"].startswith("A5"):
                    check.update(gap_brl=str(gap), print_bound_brl=str((p["quantity"] + 1) * PRINT_ROUNDING_BRL),
                                 gap_pct_of_position=f"{100 * gap / p['position']:.4f}")
    rows.append({**dict.fromkeys(HOLDING_COLUMNS, ""), "holding": CASH_LABEL, "wrapper": "cash", "scope": "cash",
                 "reported_value_brl": str(second["cash"]), "pages": f"p{second['cash_page']}"})
    statement = {
        "client": first.client_name, "account": first.account, "snapshot": first.snapshot.isoformat(),
        "printed_time": stamp[3], "advisor": first.advisor, "source_file": pdf.name,
        "total_brl": str(second["equity"]), "invested_brl": str(second["invested"]), "cash_brl": str(second["cash"]),
        "class_totals_brl": {WRAPPERS[name]: str(Decimal(str(total))) for name, total in first.class_totals.items()},
        "readers": "verify_account.read_statement and profitability.read_statement agree on positions, totals and date",
        "checks": checks,
    }
    return statement, rows


def write(case_dir: Path, statement: dict, rows: list[dict]) -> None:
    with (case_dir / "holdings.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=HOLDING_COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    (case_dir / "statement.json").write_text(json.dumps(statement, ensure_ascii=False, indent=2) + "\n",
                                             encoding="utf-8", newline="\n")


def load(case_dir: Path) -> tuple[dict, list[dict]]:
    with (case_dir / "holdings.csv").open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    return json.loads((case_dir / "statement.json").read_text(encoding="utf-8")), rows


def from_case(case_dir: Path, case: dict) -> tuple[dict, list[dict]] | None:
    """Fresh read of the PDF a case points to, or None when the case names none. A named file that is missing is an error."""
    source = case.get("statement", {})
    if not source.get("pdf"):
        return None
    pdf = (case_dir / source["pdf"]).resolve()
    if not pdf.is_file():
        raise FileNotFoundError(f"the case names a statement PDF that is not on disk: {source['pdf']}")
    control = (case_dir / source["control_csv"]).resolve() if source.get("control_csv") else None
    return read(pdf, control)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--case", required=True, help="folder name under cases/")
    folder = HERE / "cases" / parser.parse_args().case
    fresh = from_case(folder, json.loads((folder / "case.json").read_text(encoding="utf-8")))
    if fresh is None:
        parser.exit(1, "the case names no statement PDF\n")
    write(folder, *fresh)
    warnings = [c for c in fresh[0]["checks"] if c["status"] != "PASS"]
    print(f"{len(fresh[1])} rows -> cases/{folder.name}/holdings.csv; {len(fresh[0]['checks'])} checks, {len(warnings)} not PASS")
    for check in warnings:
        print(f"  [{check['status']}] {check['check']} {check['holding']}: {check['detail']}")
