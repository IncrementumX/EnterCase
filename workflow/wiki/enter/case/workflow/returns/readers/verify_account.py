"""Independent re-computation of Albert's account from the original case inputs.

Reads the portfolio statement PDF and the unfinished price CSV directly (no shared code with any
other routine in the case), reconciles the statement against itself and computes the only return the
inputs support: the price change of the listed stocks between the CSV's two undated prices.

Run from the worktree root:
    python wiki/enter/case/workflow/returns/readers/verify_account.py

Requires Python 3.12+ and PyMuPDF (`fitz`). Exit code 1 when an integrity check FAILs (extraction or
arithmetic cannot be trusted); WARN marks a data condition that limits what a letter may claim.

Layout fact the extraction depends on: the statement is one wide table exported as two halves.
Pages 1-3 hold the left columns (asset, position, allocation, return) and pages 4-6 the right columns
(dates, prices, quantity) of the same rows. Rows are paired by vertical position, never by reading
order, and every pairing is then confirmed by a second, arithmetic piece of evidence.
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path

CASE_DIR = Path(__file__).resolve().parents[3]
DEFAULT_PDF = CASE_DIR / "enunciado" / "Input" / "XP - Albert_s portfolio.pdf"
DEFAULT_CSV = CASE_DIR / "enunciado" / "Input" / "profitability_calc_wip.csv"
DEFAULT_OUT = Path(__file__).resolve().parent / "account_by_asset.csv"

CLASS_HEADINGS = {"Ações": "stocks", "Fundos de Investimentos": "funds", "Renda Fixa": "fixed_income"}
ROW_Y_TOLERANCE = 2.0  # points; rows of the two halves sit at identical y in the source file
LEFT_COLUMNS = (250, 380, 510)  # x boundaries: label | position | allocation | return
RIGHT_COLUMNS = (180, 310, 440)  # x boundaries: date | col 2 | col 3 | col 4
CENT = 0.005
STALE_QUOTE_DAYS = 35  # a fund quote older than this cannot support a "last month" statement


class AmbiguousNumber(ValueError):
    """A figure whose decimal separator cannot be determined; never guessed."""


def parse_number(text: str) -> float:
    """Parse a figure written in either pt-BR or en-US convention.

    The statement mixes both ("R$386,858.82" and "R$ 30.000,00"), so the convention is decided per
    figure: with two separators the last one is the decimal mark; with one, it is decimal only when
    followed by one or two digits. A single separator followed by three digits is ambiguous
    (1.234 can be one thousand or one point two) and raises instead of guessing.
    """
    cleaned = re.sub(r"[R$%\s]", "", text)
    if not re.fullmatch(r"[+-]?[\d.,]+", cleaned):
        raise ValueError(f"not a number: {text!r}")
    separators = [c for c in cleaned if c in ".,"]
    if not separators:
        return float(cleaned)
    if len(set(separators)) == 2:
        decimal_mark = separators[-1]
        thousands_mark = "," if decimal_mark == "." else "."
        return float(cleaned.replace(thousands_mark, "").replace(decimal_mark, "."))
    mark = separators[0]
    tail = cleaned.rsplit(mark, 1)[1]
    if len(separators) == 1 and len(tail) in (1, 2):
        return float(cleaned.replace(mark, "."))
    if len(tail) == 3 and len(separators) > 1:
        return float(cleaned.replace(mark, ""))
    raise AmbiguousNumber(f"cannot tell decimal from thousands separator in {text!r}")


def parse_date(text: str) -> date:
    return datetime.strptime(text.strip(), "%d/%m/%Y").date()


# ---------------------------------------------------------------------------------------------
# Extraction
# ---------------------------------------------------------------------------------------------


def page_rows(page) -> list[tuple[float, list[tuple[float, str]]]]:
    """Words of a page grouped into visual rows: [(y, [(x, word), ...]), ...] sorted top-down."""
    rows: list[tuple[float, list[tuple[float, str]]]] = []
    for x0, y0, _x1, _y1, word, *_ in sorted(page.get_text("words"), key=lambda w: (w[1], w[0])):
        if rows and abs(rows[-1][0] - y0) <= ROW_Y_TOLERANCE:
            rows[-1][1].append((x0, word))
        else:
            rows.append((y0, [(x0, word)]))
    return [(y, sorted(words)) for y, words in rows]


def split_columns(words: list[tuple[float, str]], bounds: tuple[int, ...]) -> list[str]:
    cells = [[] for _ in range(len(bounds) + 1)]
    for x, word in words:
        cells[sum(x >= b for b in bounds)].append(word)
    return [" ".join(cell) for cell in cells]


@dataclass
class Asset:
    asset_class: str
    name: str
    left_page: int
    row_y: float
    position: float
    allocation_pct: float
    reported_return_pct: float | None = None
    right: dict[str, str] = field(default_factory=dict)  # header -> raw cell text from pages 4-6


@dataclass
class Statement:
    client_name: str
    account: str
    snapshot: date
    advisor: str
    net_worth: float
    invested: float
    cash: float
    class_totals: dict[str, float]
    class_allocation_pct: dict[str, float]
    assets: list[Asset]
    page_count: int


def read_statement(pdf_path: Path) -> Statement:
    import fitz  # PyMuPDF; imported here so the parsers above stay importable without it

    fitz.TOOLS.mupdf_display_errors(False)  # the Canva export has a harmless structure-tree defect
    doc = fitz.open(pdf_path)
    if len(doc) % 2:
        raise ValueError(f"expected an even page count (left and right halves), got {len(doc)}")
    half = len(doc) // 2

    # Header fields are bound by position, not reading order: the PDF's text stream lists the three
    # header amounts in a different order from the one printed on the page.
    left_head, right_head = page_rows(doc[0]), page_rows(doc[half])
    client = account = None
    net_worth = invested = cash = None
    advisor = ""
    for index, (_y, words) in enumerate(left_head):
        line = " ".join(w for _, w in words)
        found = re.search(r"^(.+?), este é o seu patrimônio", line)
        if found:
            client = found.group(1).strip()
            label_x = sorted([
                (next(x for x, w in words if w.startswith("patrim")), "net_worth"),
                (next(x for x, w in words if w == "Total"), "invested"),
                (next(x for x, w in words if w == "Saldo"), "cash"),
            ])
            amounts = [parse_number(w) for _x, w in left_head[index + 1][1] if w.startswith("R$")]
            if len(amounts) != 3:
                raise ValueError(f"expected three header amounts, found {len(amounts)}")
            header = {name: amount for (_x, name), amount in zip(label_x, amounts)}
            net_worth, invested, cash = header["net_worth"], header["invested"], header["cash"]
            break
    for index, (_y, words) in enumerate(right_head):
        line = " ".join(w for _, w in words)
        found = re.search(r"Conta:\s*(\d+)\s*\|\s*(\d{2}/\d{2}/\d{4})", line)
        if found:
            account = found
        if "Nome do assessor" in line:
            name_x = next(x for x, w in words if w == "Nome")
            advisor = " ".join(w for x, w in right_head[index + 1][1] if x >= name_x - 1)
    if not (client and account and net_worth is not None):
        raise ValueError("client name, account/date or header amounts not found; refuse to continue")

    assets: list[Asset] = []
    class_totals: dict[str, float] = {}
    class_alloc: dict[str, float] = {}
    current_class: str | None = None
    for page_index in range(half):
        left_rows = page_rows(doc[page_index])
        right_rows = page_rows(doc[page_index + half])
        right_header: list[str] = []
        right_by_y: dict[float, list[str]] = {}
        for y, words in right_rows:
            cells = split_columns(words, RIGHT_COLUMNS)
            if cells[0].startswith("Data do"):
                right_header = cells
            right_by_y[y] = right_header + cells  # header names travel with the row they govern

        def right_at(y: float) -> list[tuple[float, list[tuple[float, str]]]]:
            return [(ry, w) for ry, w in right_rows if abs(ry - y) <= ROW_Y_TOLERANCE]

        pending_alloc_for: str | None = None
        for y, words in left_rows:
            label, position, allocation, reported = split_columns(words, LEFT_COLUMNS)
            if label in CLASS_HEADINGS:
                current_class = CLASS_HEADINGS[label]
                pending_alloc_for = current_class
                same_row = right_at(y)
                if same_row:
                    class_totals[current_class] = parse_number(" ".join(w for _, w in same_row[0][1]))
                continue
            if pending_alloc_for and re.fullmatch(r"[\d.,]+%", label):
                class_alloc[pending_alloc_for] = parse_number(label)
                pending_alloc_for = None
                continue
            if current_class is None or not position.startswith("R$"):
                continue  # statement header (totals read above), column header or page furniture
            asset = Asset(current_class, label, page_index + 1, y, parse_number(position), parse_number(allocation))
            # Fixed income shows "Valor aplicado" in the fourth column, not a return.
            if reported and current_class != "fixed_income":
                asset.reported_return_pct = parse_number(reported)
            elif reported:
                asset.right["Valor aplicado"] = reported
            matches = [cells for ry, cells in right_by_y.items() if abs(ry - y) <= ROW_Y_TOLERANCE]
            if len(matches) != 1:
                raise ValueError(f"{label!r}: expected exactly one right-half row at y={y:.0f}, found {len(matches)}")
            names, values = matches[0][:4], matches[0][4:]
            asset.right.update({n: v for n, v in zip(names, values) if n})
            assets.append(asset)

    return Statement(
        client_name=client,
        account=account.group(1),
        snapshot=parse_date(account.group(2)),
        advisor=advisor,
        net_worth=net_worth,
        invested=invested,
        cash=cash,
        class_totals=class_totals,
        class_allocation_pct=class_alloc,
        assets=assets,
        page_count=len(doc),
    )


def read_prices(csv_path: Path) -> dict[str, tuple[float, float]]:
    """ticker -> (current price, last month price). The file carries no dates."""
    with csv_path.open(encoding="utf-8-sig", newline="") as handle:
        return {
            row["Asset"].strip(): (float(row["Current price"]), float(row["Last month price"]))
            for row in csv.DictReader(handle)
        }


# ---------------------------------------------------------------------------------------------
# Reconciliation and return
# ---------------------------------------------------------------------------------------------


@dataclass
class Check:
    code: str
    status: str  # PASS | WARN | FAIL
    detail: str


def print_tolerance(decimals: int = 2) -> float:
    """Half a unit of the last printed decimal, in percentage points, plus float slack."""
    return 0.5 * 10 ** (-decimals) + 1e-9


def reconcile(st: Statement, prices: dict[str, tuple[float, float]]) -> tuple[list[Check], list[dict]]:
    checks: list[Check] = []

    def add(code: str, ok: bool, detail: str, fail_status: str = "FAIL") -> None:
        checks.append(Check(code, "PASS" if ok else fail_status, detail))

    add("A1 net worth = invested + cash", abs(st.net_worth - (st.invested + st.cash)) <= CENT,
        f"{st.net_worth:,.2f} vs {st.invested:,.2f} + {st.cash:,.2f}")
    add("A2 class totals sum to invested", abs(sum(st.class_totals.values()) - st.invested) <= CENT,
        f"{sum(st.class_totals.values()):,.2f} vs {st.invested:,.2f}")
    for cls, total in st.class_totals.items():
        members = sum(a.position for a in st.assets if a.asset_class == cls)
        add(f"A3 positions sum to class total [{cls}]", abs(members - total) <= CENT, f"{members:,.2f} vs {total:,.2f}")
        share = 100 * total / st.invested
        add(f"A4 class allocation uses invested as denominator [{cls}]",
            abs(share - st.class_allocation_pct[cls]) <= print_tolerance(),
            f"computed {share:.3f}% vs printed {st.class_allocation_pct[cls]:.2f}%")

    rows: list[dict] = []
    held_tickers = set()
    for a in st.assets:
        share = 100 * a.position / st.invested
        add(f"A4 allocation [{a.name}]", abs(share - a.allocation_pct) <= print_tolerance(),
            f"computed {share:.3f}% vs printed {a.allocation_pct:.2f}%")
        row = {
            "asset_class": a.asset_class, "asset": a.name, "pages": f"{a.left_page}+{a.left_page + st.page_count // 2}",
            "position_brl": a.position, "allocation_pct_of_invested": a.allocation_pct,
            "reported_return_since_purchase_pct": a.reported_return_pct,
            "quantity": None, "price_start": None, "price_end": None, "value_start": None, "value_end": None,
            "gain_brl": None, "price_change_pct": None, "contribution_pp_of_covered": None,
            "covered": False, "pairing_evidence": "", "notes": "",
        }
        if a.asset_class == "stocks":
            held_tickers.add(a.name)
            quantity = int(parse_number(a.right["Qtd. total"]))
            average = parse_number(a.right["Preço médio"])
            last = parse_number(a.right["Último preço (R$)"])
            implied = 100 * (last / average - 1)
            decimals = len(str(a.reported_return_pct).split(".")[1]) if a.reported_return_pct is not None else 2
            pairing_ok = abs(implied - a.reported_return_pct) <= print_tolerance(min(decimals, 2))
            add(f"A6 page pairing confirmed by last/average price [{a.name}]", pairing_ok,
                f"last/average-1 = {implied:.2f}% vs printed {a.reported_return_pct}%")
            rounding_bound = quantity * CENT + CENT
            gap = a.position - quantity * last
            add(f"A5 position = quantity x last price [{a.name}]", abs(gap) <= rounding_bound,
                f"gap R$ {gap:+.2f} ({100 * gap / a.position:+.3f}% of position); price-rounding bound R$ {rounding_bound:.2f}",
                fail_status="WARN")
            row.update(quantity=quantity, price_end=last, pairing_evidence=f"last/avg-1={implied:.2f}%")
            if a.name in prices:
                csv_now, csv_before = prices[a.name]
                add(f"A7 CSV current price = statement last price [{a.name}]", abs(csv_now - last) <= 1e-9,
                    f"CSV {csv_now} vs statement {last}")
                row.update(
                    price_start=csv_before, value_start=quantity * csv_before, value_end=quantity * last,
                    gain_brl=quantity * (last - csv_before), price_change_pct=100 * (last / csv_before - 1), covered=True,
                )
            else:
                row["notes"] = "no start price in CSV; not covered"
        elif a.asset_class == "funds":
            applied = parse_number(a.right["Valor aplicado"])
            implied = 100 * (a.position / applied - 1)
            add(f"A6 page pairing confirmed by position/applied [{a.name}]",
                abs(implied - a.reported_return_pct) <= print_tolerance(),
                f"position/applied-1 = {implied:.2f}% vs printed {a.reported_return_pct}%")
            quote_date = parse_date(a.right["Data da cota"])
            age = (st.snapshot - quote_date).days
            add(f"A8 fund quote date supports the snapshot [{a.name}]", 0 <= age <= STALE_QUOTE_DAYS,
                f"quote dated {quote_date:%d/%m/%Y}, {age} days before the {st.snapshot:%d/%m/%Y} snapshot",
                fail_status="WARN")
            row.update(pairing_evidence=f"position/applied-1={implied:.2f}%",
                       notes=f"no monthly price; quote date {quote_date:%d/%m/%Y}; not covered")
        else:
            maturity = parse_date(a.right["Data vencimento"])
            applied_on = parse_date(a.right["Data aplicação"])
            invested_on = parse_date(a.right["Data do investimento"])
            add(f"A8 fixed-income maturity after snapshot [{a.name}]", maturity > st.snapshot,
                f"matures {maturity:%d/%m/%Y}, snapshot {st.snapshot:%d/%m/%Y}", fail_status="WARN")
            add(f"A8 investment date = application date [{a.name}]", invested_on == applied_on,
                f"'Data do investimento' {invested_on:%d/%m/%Y} vs 'Data aplicação' {applied_on:%d/%m/%Y}",
                fail_status="WARN")
            label_month = re.search(r"(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)/(\d{4})", a.name)
            months = "JAN FEV MAR ABR MAI JUN JUL AGO SET OUT NOV DEZ".split()
            label_matches = bool(label_month) and (months.index(label_month.group(1)) + 1, int(label_month.group(2))) == (maturity.month, maturity.year)
            add(f"A6 page pairing confirmed by maturity in the asset label [{a.name}]", label_matches,
                f"label {label_month.group(0) if label_month else 'n/a'} vs maturity {maturity:%m/%Y}")
            row.update(pairing_evidence="label month = maturity month",
                       notes=f"rate {a.right.get('Taxa a mercado', '?')}; matured {maturity:%d/%m/%Y}; not covered")
        rows.append(row)

    foreign = sorted(set(prices) - held_tickers)
    add("A7 CSV tickers outside the portfolio are excluded", True,
        f"{len(foreign)} of {len(prices)} CSV rows are not held: {', '.join(foreign)}")

    covered = [r for r in rows if r["covered"]]
    start_total = sum(r["value_start"] for r in covered)
    for r in covered:
        r["contribution_pp_of_covered"] = 100 * r["gain_brl"] / start_total
    return checks, rows


def summarize(st: Statement, rows: list[dict]) -> dict:
    covered = [r for r in rows if r["covered"]]
    value_start = sum(r["value_start"] for r in covered)
    value_end = sum(r["value_end"] for r in covered)
    gain = sum(r["gain_brl"] for r in covered)
    covered_position = sum(r["position_brl"] for r in covered)
    return {
        "covered_assets": len(covered), "total_assets": len(rows),
        "value_start": value_start, "value_end": value_end, "gain_sum": gain,
        "aggregate_delta": value_end - value_start,
        "return_covered_pct": 100 * gain / value_start,
        "covered_position_reported": covered_position,
        "reported_vs_recomputed_end": covered_position - value_end,
        "coverage_of_invested_pct": 100 * covered_position / st.invested,
        "coverage_of_net_worth_pct": 100 * covered_position / st.net_worth,
        "cash_share_of_net_worth_pct": 100 * st.cash / st.net_worth,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--pdf", type=Path, default=DEFAULT_PDF)
    parser.add_argument("--csv", type=Path, default=DEFAULT_CSV)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="per-asset table (CSV)")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    st = read_statement(args.pdf)
    prices = read_prices(args.csv)
    checks, rows = reconcile(st, prices)
    summary = summarize(st, rows)
    identity_gap = summary["gain_sum"] - summary["aggregate_delta"]
    checks.append(Check("A9 sum of per-asset gains = change in aggregate value",
                        "PASS" if abs(identity_gap) <= CENT else "FAIL", f"gap R$ {identity_gap:+.4f}"))

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        for r in rows:
            writer.writerow({k: (round(v, 4) if isinstance(v, float) else v) for k, v in r.items()})

    print(f"Client {st.client_name} | account {st.account} | snapshot {st.snapshot:%d/%m/%Y} | advisor {st.advisor}")
    print(f"Net worth {st.net_worth:,.2f} = invested {st.invested:,.2f} + cash {st.cash:,.2f} | pages {st.page_count}")
    print()
    for r in rows:
        if r["covered"]:
            print(f"  {r['asset']:<8} qty {r['quantity']:>5}  {r['price_start']:>6.2f} -> {r['price_end']:>6.2f}  "
                  f"{r['price_change_pct']:+7.2f}%  gain R$ {r['gain_brl']:>+10,.2f}  contrib {r['contribution_pp_of_covered']:+6.2f} pp")
        else:
            print(f"  {r['asset'][:44]:<44} R$ {r['position_brl']:>10,.2f}  NOT COVERED ({r['notes']})")
    print()
    print(f"Covered: {summary['covered_assets']} of {summary['total_assets']} assets | "
          f"{summary['coverage_of_invested_pct']:.2f}% of invested | {summary['coverage_of_net_worth_pct']:.2f}% of net worth")
    print(f"Covered value {summary['value_start']:,.2f} -> {summary['value_end']:,.2f} | gain R$ {summary['gain_sum']:+,.2f} | "
          f"partial return {summary['return_covered_pct']:+.3f}% (denominator: covered start value; period undated)")
    print(f"Reported covered positions {summary['covered_position_reported']:,.2f} vs quantity x price {summary['value_end']:,.2f} "
          f"(gap R$ {summary['reported_vs_recomputed_end']:+.2f})")
    print()
    for c in checks:
        print(f"  [{c.status}] {c.code}: {c.detail}")
    counts = {s: sum(c.status == s for c in checks) for s in ("PASS", "WARN", "FAIL")}
    print(f"\nChecks: {counts['PASS']} PASS, {counts['WARN']} WARN, {counts['FAIL']} FAIL | table: {args.out}")
    return 1 if counts["FAIL"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
