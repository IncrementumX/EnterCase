"""Last-month profitability reconciliation: brokerage statement PDF + price CSV -> conciliacao.csv.

Run from the workflow folder (all arguments optional; defaults point at the case inputs):

    python returns/readers/profitability.py `
        --pdf <statement.pdf> --prices <prices.csv> --out <conciliacao.csv>

Method
- The statement is a wide table printed as page pairs: a left page (asset name, position, ...) and a
  right page (dates, prices, quantities, ...). Rows are linked across the pair by their vertical
  position on the page, and the link is then tested with arithmetic identities that span both pages.
- An asset is covered only when the price CSV has both its current and its prior-month price.
  Covered: final value = statement position; initial value = position x prior / current (the price
  change of the interval applied to the reported position; holdings assumed unchanged in the month).
  The statement position is used instead of quantity x price so that every row ties to the statement
  totals and so that the rule does not depend on a quantity column; the quantity-based gain is
  reported in a total row for comparison.
- Anything else is "no_prior_price"/"no_current_price": left out of the gain and shown in the
  uncovered amounts. Unknown values are never replaced by zero.
- CSV assets that are not in the statement are listed as "csv_only_ignored" and never summed.
- A second, separate measure answers "how much since I bought?": amount applied (quantity x average
  price, or the applied value the statement prints) against the statement position, by asset class and
  for the whole invested amount. It spans different purchase dates and is not a monthly return.

Output rows: row_type = asset | total | check | csv_only_ignored. The workflow uses read_statement through returns/ingest.py.
"""

from __future__ import annotations

import argparse
import csv
import re
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
CASE_DIR = HERE.parents[2]
DEFAULT_PDF = CASE_DIR / "inputs" / "XP - Albert_s portfolio.pdf"
DEFAULT_PRICES = CASE_DIR / "inputs" / "profitability_calc_wip.csv"
DEFAULT_OUT = HERE.parents[1] / "runs" / "returns" / "conciliacao.csv"

# Statement column headers -> normalized field. A text line equal to one of these opens a table.
FIELDS = {
    "Posição": "position",
    "Posição a mercado": "position",
    "% Alocação": "allocation_pct",
    "Rentabilidade (%)": "return_pct",
    "Rentabilidade": "return_pct",
    "Preço médio": "avg_price",
    "Último preço (R$)": "last_price",
    "Qtd. total": "quantity",
    "Valor aplicado": "applied",
    "Valor líquido": "net_value",
    "Data do investimento": "invested_on",
    "Data da cota": "quote_date",
    "Data aplicação": "applied_on",
    "Data vencimento": "maturity",
    "Taxa a mercado": "rate",
}
DATE_FIELDS = {"invested_on", "quote_date", "applied_on", "maturity"}
TEXT_FIELDS = {"rate"}
RIGHT_PAGE_MARKER = "invested_on"  # first column of every right-hand page
SUMMARY_LABELS = {"equity": "patrimônio", "invested": "Total investido", "cash": "Saldo Disponível"}

COORD_TOL = 1.0  # points; headers of one table sit within 0.2pt of each other
CENT = Decimal("0.01")
RETURN_TOL = Decimal("0.051")  # p.p.; statement returns are printed with one or two decimals
ALLOCATION_TOL = Decimal("0.0051")  # p.p.; allocations are printed with two decimals
LINK_POSITION_TOL = Decimal("0.001")  # relative; quantity x price vs position when linking pages
STALE_QUOTE_DAYS = 31

COLUMNS = [
    "row_type", "asset_class", "asset", "source", "page_link_evidence", "quantity", "prior_price",
    "current_price", "statement_position", "initial_value", "final_value", "change_pct", "gain_brl",
    "contribution_pp_covered_base", "coverage", "denominator", "divergences",
]


def parse_number(text: str) -> Decimal:
    """Parse a number written in either convention ('R$386,858.82', 'R$ 30.000,00', '43,5%').

    The statement mixes both, so the decimal mark is inferred: a final ',' or '.' followed by one or
    two digits. A separator with no such decimal tail ('1,234') is ambiguous and raises.
    """
    match = re.fullmatch(r"(-?)([\d.,]*?)(?:[.,](\d{1,2}))?", re.sub(r"[^\d.,-]", "", text))
    if not match or not match[2] or (match[3] is None and re.search(r"[.,]", match[2])):
        raise ValueError(f"cannot parse number unambiguously: {text!r}")
    return Decimal(f"{match[1]}{re.sub(r'[.,]', '', match[2])}.{match[3] or '0'}")


def parse_date(text: str) -> date:
    return datetime.strptime(text, "%d/%m/%Y").date()


# ---------------------------------------------------------------------------------------------
# Statement PDF
# ---------------------------------------------------------------------------------------------

def _clusters(items, key):
    """Group items whose key values lie within COORD_TOL of the group's first item."""
    groups = []
    for item in sorted(items, key=key):
        if groups and key(item) - key(groups[-1][0]) <= COORD_TOL:
            groups[-1].append(item)
        else:
            groups.append([item])
    return groups


def _parse_page(page):
    """Return (tables, loose_lines). A table is a list of complete rows: {'y', 'name', field: value}."""
    lines = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            text = "".join(span["text"] for span in line["spans"]).strip()
            if text:
                lines.append({"x0": line["bbox"][0], "y": line["bbox"][1], "x1": line["bbox"][2], "text": text})
    header_rows = _clusters([ln for ln in lines if ln["text"] in FIELDS], key=lambda ln: ln["y"])
    body = [ln for ln in lines if ln["text"] not in FIELDS]
    tables, used = [], set()
    for index, headers in enumerate(header_rows):
        top = headers[0]["y"]
        bottom = header_rows[index + 1][0]["y"] if index + 1 < len(header_rows) else float("inf")
        first_x = min(h["x0"] for h in headers)
        rows = []
        for group in _clusters([ln for ln in body if top + COORD_TOL < ln["y"] < bottom - COORD_TOL], key=lambda ln: ln["y"]):
            row = {"y": group[0]["y"], "name": None, "name_x": None}
            for ln in group:
                if ln["x0"] < first_x - COORD_TOL:
                    row.update(name=ln["text"], name_x=ln["x0"])
                for header in headers:
                    if abs(ln["x0"] - header["x0"]) <= COORD_TOL:
                        row[FIELDS[header["text"]]] = ln["text"]
            # Only a row with a cell under every header is data; titles and subtotals stay loose.
            if all(FIELDS[h["text"]] in row for h in headers):
                rows.append(row)
                used.update(id(ln) for ln in group)
        tables.append(rows)
    return tables, [ln for ln in body if id(ln) not in used]


def _typed(row):
    out = {}
    for field, value in row.items():
        if field in ("y", "name", "name_x") or field in TEXT_FIELDS:
            out[field] = value
        elif field in DATE_FIELDS:
            out[field] = parse_date(value)
        else:
            out[field] = parse_number(value)
    return out


def cross_checks(row) -> dict[str, bool]:
    """Arithmetic identities between statement fields; a check is skipped when a field is absent."""
    has = lambda *fields: all(f in row for f in fields)  # noqa: E731
    checks = {}
    if has("avg_price", "last_price", "return_pct"):
        implied = (row["last_price"] / row["avg_price"] - 1) * 100
        checks["return = last price / average price - 1"] = abs(implied - row["return_pct"]) <= RETURN_TOL
    if has("quantity", "last_price", "position"):
        gap = abs(row["quantity"] * row["last_price"] - row["position"])
        checks["quantity x last price = position"] = gap <= LINK_POSITION_TOL * row["position"]
    if has("applied", "position", "return_pct"):
        implied = (row["position"] / row["applied"] - 1) * 100
        checks["return = position / applied - 1"] = abs(implied - row["return_pct"]) <= RETURN_TOL
    if has("net_value", "applied", "position"):
        # Net value is position minus tax: never above it, and equal to it when there is no gain.
        taxed_only_on_gain = row["position"] > row["applied"] or row["net_value"] == row["position"]
        checks["net value <= position, equal when no gain"] = row["net_value"] <= row["position"] and taxed_only_on_gain
    return checks


def _link_rows(left_rows, right_rows, pool, pages):
    """Join the two halves of a table by vertical position and test the join arithmetically.

    `pool` is every data row of the right-hand page: the arithmetic must single out the row that the
    vertical position picked, otherwise the link is reported as not proven.
    """
    if len(left_rows) != len(right_rows):
        raise ValueError(f"pages {pages}: tables have {len(left_rows)} and {len(right_rows)} rows")
    linked = []
    for left in left_rows:
        matches = [r for r in right_rows if abs(r["y"] - left["y"]) <= COORD_TOL]
        if len(matches) != 1:
            raise ValueError(f"pages {pages}: row at y={left['y']:.1f} has {len(matches)} counterparts")
        merged = {**matches[0], **left}
        n_checks = len(cross_checks(merged))
        passing = [r for r in pool if all(cross_checks({**r, **left}).values())]
        if n_checks == 0:
            evidence = "same vertical position only (no arithmetic spans both pages)"
        elif passing == matches:
            evidence = f"same vertical position; {n_checks} arithmetic checks hold only for this pairing among the {len(pool)} rows of the right-hand page"
        else:
            evidence = f"same vertical position; ARITHMETIC NOT UNIQUE ({len(passing)} of {len(pool)} rows pass)"
        merged.update(pages=pages, evidence=evidence)
        linked.append(merged)
    return linked


def read_statement(pdf_path: Path) -> dict:
    """Rebuild the portfolio: summary totals, sections with subtotals, and one record per position."""
    import fitz  # PyMuPDF; imported here so the calculation can be tested without it

    with fitz.open(pdf_path) as doc:
        pages = [_parse_page(page) for page in doc]
    typed = [([[_typed(r) for r in table] for table in tables], loose) for tables, loose in pages]
    is_right = lambda tables: any(RIGHT_PAGE_MARKER in row for table in tables for row in table)  # noqa: E731
    left_pages = [i for i, (tables, _) in enumerate(typed) if tables and not is_right(tables)]
    right_pages = [i for i, (tables, _) in enumerate(typed) if tables and is_right(tables)]
    if len(left_pages) != len(right_pages):
        raise ValueError(f"{len(left_pages)} left pages but {len(right_pages)} right pages")

    all_loose = [dict(ln, page=i + 1) for i, (_, loose) in enumerate(typed) for ln in loose]
    statement = {"file": Path(pdf_path).name, "positions": [], "sections": []}
    for key, label in SUMMARY_LABELS.items():
        anchor = next(ln for ln in all_loose if label in ln["text"])
        # The amount is the right-aligned line printed directly under its label.
        below = [ln for ln in all_loose if ln["page"] == anchor["page"] and ln["y"] > anchor["y"] and abs(ln["x1"] - anchor["x1"]) <= COORD_TOL]
        statement[key] = parse_number(min(below, key=lambda ln: ln["y"])["text"])
        statement[f"{key}_page"] = anchor["page"]
    stamp = next(m for ln in all_loose if (m := re.search(r"(\d{2}/\d{2}/\d{4}), \d{2}:\d{2}", ln["text"])))
    statement["date"] = parse_date(stamp[1])

    section = None
    for left_i, right_i in zip(left_pages, right_pages):
        (left_tables, left_loose), (right_tables, right_loose) = typed[left_i], typed[right_i]
        if len(left_tables) != len(right_tables):
            raise ValueError(f"pages {left_i + 1}/{right_i + 1}: different number of tables")
        # Section titles and section allocations are the loose lines printed in the asset-name column.
        name_x = next(row["name_x"] for table in left_tables for row in table)
        margin = [ln for ln in left_loose if abs(ln["x0"] - name_x) <= COORD_TOL]
        events = [(rows[0]["y"], "table", k) for k, rows in enumerate(left_tables) if rows]
        events += [(ln["y"], "margin", ln) for ln in margin]
        for _, kind, item in sorted(events, key=lambda e: e[0]):
            if kind == "table":
                pages = f"p{left_i + 1}+p{right_i + 1}"
                pool = [row for table in right_tables for row in table]
                for row in _link_rows(left_tables[item], right_tables[item], pool, pages):
                    statement["positions"].append(dict(row, asset_class=section["name"], asset=row["name"]))
            elif item["text"].endswith("%"):
                section["allocation_pct"] = parse_number(item["text"])
            else:
                # A section title on the left page has its subtotal at the same height on the right page.
                subtotal = [ln for ln in right_loose if abs(ln["y"] - item["y"]) <= COORD_TOL and ln["text"].startswith("R$")]
                section = {"name": item["text"], "pages": f"p{left_i + 1}+p{right_i + 1}",
                           "subtotal": parse_number(subtotal[0]["text"]) if subtotal else None}
                statement["sections"].append(section)
    return statement


def read_prices(csv_path: Path) -> dict[str, dict]:
    """Price CSV -> {asset: {asset_class, current, prior, line}}; a blank price stays None."""
    prices = {}
    with open(csv_path, newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        for record in reader:
            asset = record["Asset"].strip()
            if asset in prices:
                raise ValueError(f"{csv_path}: asset {asset} appears twice")
            number = lambda text: Decimal(text) if text and text.strip() else None  # noqa: E731
            prices[asset] = {"asset_class": record["Asset class"], "line": reader.line_num,
                             "current": number(record["Current price"]), "prior": number(record["Last month price"])}
    return prices


# ---------------------------------------------------------------------------------------------
# Reconciliation
# ---------------------------------------------------------------------------------------------

def _fixed(value, step: Decimal) -> str:
    if value is None:
        return ""
    return str(Decimal(value).quantize(step, ROUND_HALF_UP) + 0)  # "+ 0" turns -0.00 into 0.00


def _money(value) -> str:
    return _fixed(value, CENT)


def _pct(value) -> str:
    return _fixed(value, Decimal("0.0001"))


def _statement_divergences(position, statement) -> list[str]:
    """Internal inconsistencies of one statement row, checked to the cent / printed precision."""
    notes = []
    has = lambda *fields: all(position.get(f) is not None for f in fields)  # noqa: E731
    if has("quantity", "last_price", "position"):
        gap = position["position"] - position["quantity"] * position["last_price"]
        if abs(gap) >= CENT:
            notes.append(f"statement position - quantity x last price = {_money(gap)}")
    if has("allocation_pct", "position"):
        implied = position["position"] / statement["invested"] * 100
        if abs(implied - position["allocation_pct"]) > ALLOCATION_TOL:
            notes.append(f"allocation {position['allocation_pct']}% but position / total invested = {_pct(implied)}%")
    for label, passed in cross_checks(position).items():
        if not passed:
            notes.append(f"statement identity fails: {label}")
    if "NOT UNIQUE" in position.get("evidence", ""):
        notes.append("page link not proven by arithmetic")
    as_of = statement.get("date")
    if as_of and has("quote_date") and (as_of - position["quote_date"]).days > STALE_QUOTE_DAYS:
        notes.append(f"quote date {position['quote_date']:%d/%m/%Y} is {(as_of - position['quote_date']).days} days before statement date {as_of:%d/%m/%Y}")
    if as_of and has("maturity") and position["maturity"] < as_of:
        notes.append(f"maturity {position['maturity']:%d/%m/%Y} is before statement date {as_of:%d/%m/%Y}")
    if has("invested_on", "applied_on") and position["invested_on"] != position["applied_on"]:
        notes.append(f"investment date {position['invested_on']:%d/%m/%Y} differs from application date {position['applied_on']:%d/%m/%Y}")
    return notes


def applied_amount(position):
    """What the client put into a position, from the statement: applied value, or quantity x average price."""
    if position.get("applied") is not None:
        return position["applied"]
    if position.get("quantity") is not None and position.get("avg_price") is not None:
        return position["quantity"] * position["avg_price"]
    return None


def since_purchase_totals(positions) -> list[dict]:
    """Applied amount vs statement position per asset class and overall; blank when any amount is unknown."""
    note = "since purchase, over different purchase dates: not a monthly or annualised return; no dividends, redemptions or taxes"
    groups = {}
    for position in positions:
        groups.setdefault(position["asset_class"], []).append(position)
    rows = []
    for label, members in [*groups.items(), ("all invested positions", list(positions))]:
        unknown = [m["asset"] for m in members if applied_amount(m) is None]
        row = {"row_type": "total", "asset": f"Since purchase, applied vs position: {label}",
               "final_value": sum((m["position"] for m in members), Decimal(0)),
               "denominator": "amount applied (applied value, or quantity x average price)", "notes": [note]}
        if unknown:
            row["notes"] = [f"not computable: no applied amount for {', '.join(unknown)}"]
        elif members:
            applied = sum((applied_amount(m) for m in members), Decimal(0))
            row.update(initial_value=applied, gain_brl=row["final_value"] - applied,
                       change_pct=(row["final_value"] / applied - 1) * 100 if applied else None)
        rows.append(row)
    return rows


def reconcile(statement: dict, prices: dict[str, dict], prices_file: str = "prices.csv") -> list[dict]:
    """One row per portfolio asset (cash included), then totals, checks and ignored CSV assets."""
    invested, equity, cash = statement["invested"], statement["equity"], statement["cash"]
    cash_position = {"asset_class": "Cash", "asset": "Saldo Disponível", "position": cash,
                     "pages": f"p{statement.get('cash_page', '?')} summary", "evidence": "summary block (single page)"}
    rows = []
    for position in [*statement["positions"], cash_position]:
        quote = prices.get(position["asset"])
        notes = [] if position is cash_position else _statement_divergences(position, statement)
        row = {"row_type": "asset", "asset_class": position["asset_class"], "asset": position["asset"],
               "source": f"{statement['file']} {position['pages']}", "page_link_evidence": position["evidence"],
               "quantity": position.get("quantity"), "statement_position": position["position"],
               "final_value": position["position"], "coverage": "no_prior_price",
               "denominator": "none: excluded from the gain, counted in the uncovered amounts"}
        if position is cash_position:
            notes.append("prior balance and any remuneration of cash are not in the inputs")
        if quote:
            row.update(source=f"{row['source']} | {prices_file} line {quote['line']}",
                       prior_price=quote["prior"], current_price=quote["current"])
            last = position.get("last_price")
            if last is not None and quote["current"] is not None and last != quote["current"]:
                notes.append(f"CSV current price {quote['current']} differs from statement last price {last}")
            if quote["current"] is None or quote["current"] <= 0:
                row["coverage"] = "no_current_price"
            elif quote["prior"] is not None and quote["prior"] > 0:
                row["coverage"] = "covered"
                row["initial_value"] = position["position"] * quote["prior"] / quote["current"]
                row["gain_brl"] = position["position"] - row["initial_value"]
                row["change_pct"] = (quote["current"] / quote["prior"] - 1) * 100
        row["notes"] = notes
        rows.append(row)

    covered = [r for r in rows if r["coverage"] == "covered"]
    base = sum((r["initial_value"] for r in covered), Decimal(0))
    gain = sum((r["gain_brl"] for r in covered), Decimal(0))
    covered_value = sum((r["final_value"] for r in covered), Decimal(0))
    base_label = f"covered initial value {_money(base)} (sum of position x prior / current price)"
    for r in covered:
        r["contribution_pp_covered_base"] = r["gain_brl"] / base * 100
        r["denominator"] = base_label

    def total(label, **cells):
        return {"row_type": "total", "asset": label, **cells}

    share = lambda amount, whole: amount / whole * 100 if whole else None  # noqa: E731
    covered_invested = sum((r["final_value"] for r in covered if r["asset_class"] != "Cash"), Decimal(0))
    quantity_gain = sum((r["quantity"] * (r["current_price"] - r["prior_price"]) for r in covered if r["quantity"] is not None), Decimal(0))
    totals = [
        total("Covered portion: return of the interval", initial_value=base, final_value=covered_value,
              change_pct=share(gain, base), gain_brl=gain, contribution_pp_covered_base=share(gain, base),
              denominator=base_label if covered else "no covered asset: return not computable",
              notes=["price return only: no dividends, flows, costs or taxes in the inputs; the CSV interval has no dates"]),
        total("Covered share of total invested", final_value=covered_invested, change_pct=share(covered_invested, invested),
              denominator=f"statement total invested {_money(invested)}"),
        total("Uncovered share of total invested", final_value=invested - covered_invested,
              change_pct=share(invested - covered_invested, invested), denominator=f"statement total invested {_money(invested)}",
              notes=["return unknown, not assumed zero"]),
        total("Covered share of equity", final_value=covered_value, change_pct=share(covered_value, equity),
              denominator=f"statement equity {_money(equity)}"),
        total("Uncovered share of equity (includes cash)", final_value=equity - covered_value,
              change_pct=share(equity - covered_value, equity), denominator=f"statement equity {_money(equity)}",
              notes=["return unknown, not assumed zero"]),
        total("Known gain over total equity: PARTIAL, not the portfolio return", gain_brl=gain, change_pct=share(gain, equity),
              denominator=f"statement equity {_money(equity)} (end of interval)",
              notes=["only the covered assets' gain is in the numerator; the uncovered assets may have gained or lost"]),
        total("Covered gain on a quantity basis (quantity x price change), for comparison", gain_brl=quantity_gain,
              denominator="covered assets that report a quantity"),
    ]

    totals += since_purchase_totals(statement["positions"])

    def check(label, difference):
        return {"row_type": "check", "asset": label, "gain_brl": difference,
                "notes": [] if abs(difference) < CENT else ["DOES NOT TIE"]}

    positions_sum = sum((p["position"] for p in statement["positions"]), Decimal(0))
    checks = [check("Sum of positions - statement total invested", positions_sum - invested),
              check("Total invested + cash - statement equity", invested + cash - equity)]
    for section in statement.get("sections", []):
        members = [p for p in statement["positions"] if p["asset_class"] == section["name"]]
        section_sum = sum((p["position"] for p in members), Decimal(0))
        if section.get("subtotal") is not None:
            checks.append(check(f"Sum of positions - statement subtotal: {section['name']}", section_sum - section["subtotal"]))
        if section.get("allocation_pct") is not None:
            gap = section_sum / invested * 100 - section["allocation_pct"]
            row = check(f"Section share of total invested - statement allocation (p.p.): {section['name']}", gap)
            row["notes"] = [] if abs(gap) <= ALLOCATION_TOL else ["DOES NOT TIE"]
            checks.append(row)

    held = {p["asset"] for p in statement["positions"]}
    ignored = [{"row_type": "csv_only_ignored", "asset_class": q["asset_class"], "asset": asset,
                "source": f"{prices_file} line {q['line']}", "prior_price": q["prior"], "current_price": q["current"],
                "coverage": "not_in_portfolio", "denominator": "none: ignored, never summed"}
               for asset, q in prices.items() if asset not in held]
    return rows + totals + checks + ignored


def write_rows(rows: list[dict], out_path: Path) -> None:
    money_columns = {"statement_position", "initial_value", "final_value", "gain_brl"}
    pct_columns = {"change_pct", "contribution_pp_covered_base"}
    with open(out_path, "w", newline="\n", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(COLUMNS)
        for row in rows:
            cells = dict(row, divergences="; ".join(row.get("notes", [])))
            line = []
            for column in COLUMNS:
                value = cells.get(column)
                if column in money_columns:
                    value = _money(value)
                elif column in pct_columns:
                    value = _pct(value)
                elif column == "quantity" and value is not None and value == value.to_integral_value():
                    value = int(value)
                line.append("" if value is None else str(value))
            writer.writerow(line)


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pdf", type=Path, default=DEFAULT_PDF, help="brokerage statement PDF")
    parser.add_argument("--prices", type=Path, default=DEFAULT_PRICES, help="CSV with current and last-month prices")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="reconciliation CSV to write")
    args = parser.parse_args(argv)
    rows = reconcile(read_statement(args.pdf), read_prices(args.prices), prices_file=args.prices.name)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    write_rows(rows, args.out)
    headline = next(r for r in rows if r["row_type"] == "total")
    print(f"{args.out}: {sum(r['row_type'] == 'asset' for r in rows)} assets; covered gain "
          f"{_money(headline['gain_brl'])} on base {_money(headline['initial_value'])} = {_pct(headline['change_pct'])}%")


if __name__ == "__main__":
    main()
