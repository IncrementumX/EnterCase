"""Format the letter's amounts, weights, dates and lists in Brazilian Portuguese.

The package, paragraphs and exhibits share these conventions. The input checks
also use the month names and short dates when reading and validating the report.
"""

from __future__ import annotations

from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal

PT_MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
             "outubro", "novembro", "dezembro"]
MINUS = "−"


def _grouped(value: Decimal, decimals: int) -> str:
    quantized = abs(value).quantize(Decimal(1).scaleb(-decimals), ROUND_HALF_EVEN)
    whole, _, fraction = f"{quantized:f}".partition(".")
    groups = []
    while whole:
        groups.append(whole[-3:])
        whole = whole[:-3]
    return ".".join(reversed(groups)) + (f",{fraction}" if fraction else "")


def amount(cents: int) -> str:
    """Reais without the currency sign, for a table column that carries the unit in its head."""
    return f"{MINUS if cents < 0 else ''}{_grouped(Decimal(cents) / 100, 2)}"


def brl(cents: int) -> str:
    return f"{MINUS if cents < 0 else ''}R$ {_grouped(Decimal(cents) / 100, 2)}"


def share(part: int, base: int) -> str:
    """A weight as the letter prints it. From integer cents, so the same pair always prints the same text."""
    return f"{_grouped(Decimal(100 * part) / Decimal(base), 2)}%"


def _signed(value: float, unit: str) -> str:
    """A change as the returns engine prints one: two decimals, a sign unless it rounds to zero."""
    number = Decimal(str(value)).quantize(Decimal("0.01"), ROUND_HALF_EVEN)
    return f"{MINUS if number < 0 else '+' if number > 0 else ''}{_grouped(number, 2)}{unit}"


def cdi_share(change: float, benchmark: float) -> str:
    """A share of the CDI reads for a gain over a CDI that rose, as printed. Otherwise it is empty, and points state the distance."""
    return f"{round(100 * change / benchmark)}%" if round(benchmark, 2) > 0 and change >= 0 else ""


def signed_pct(value: float) -> str:
    return _signed(value, "%")


def signed_pp(value: float) -> str:
    return _signed(value, " p.p.")


def pct_target(value: float) -> str:
    """A policy weight as XP prints it: 27,5% and 5%, not 5,00%."""
    return f"{value:.1f}".rstrip("0").rstrip(".").replace(".", ",") + "%"


def long_date(d: date) -> str:
    return f"{d.day} de {PT_MONTHS[d.month - 1]} de {d.year}"


def short_date(d: date) -> str:
    return f"{d:%d/%m/%Y}"


def join_pt(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " e " + items[-1]
