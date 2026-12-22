"""Match typed claims and screen legacy letters. Only an atomic marker releases performance in Rivet.

The prose screen is a conservative diagnostic for archived and hand-written letters. An empty
finding list is not a release authorization. Source context supplies unsigned levels, never gains.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from collections.abc import Iterable
from decimal import Decimal, InvalidOperation
from pathlib import Path

CLAIM_KEYS = ("account", "metric", "scope", "period_start", "period_end", "unit")
# Words that make a sentence a statement about performance. "renda" (renda fixa) and "variável" are deliberately not among them.
PERFORMANCE = re.compile(
    r"\b(rentabilidade\w*|retorn\w*|rend(?:e|em|eu|eram|er|imento\w*)|valoriz\w+|desvaloriz\w+|ganh\w+|perd\w+|desempenho|performance|"
    r"contribu\w+|sub(?:iu|iram|ir)|sob(?:e|em)|ca(?:iu|íram|ir|i|em)|recu(?:ou|aram|a|am|o)|avanç\w+|alta de|em alta|queda de|em queda|"
    r"vari(?:ou|aram|a|am|ação|ações)|resultado\w*|fech(?:ou|aram|a|am)|cresc\w+|entreg\w+|acumul\w+|evolu\w+|oscil\w+|lucr\w+|"
    r"superou|patrimônio inteiro|carteira inteira|prejuízo\w*|do CDI|returns?|returned|gains?|gained)\b", re.I)
CASH = re.compile(r"\b(saldo dispon[ií]vel|saldo em conta|em caixa|caixa dispon[ií]vel|available (?:cash|balance))\b", re.I)
NUMBER = r"\d+(?:[.,]\d+)*"
# An amount in reais, a number with a unit of rate or change, or such a unit after a number written in words.
FIGURE = re.compile(
    rf"R\$\s*[+−-]?\s?{NUMBER}"
    rf"|(?<![\d.,])[+−-]?\s?{NUMBER}\s*(?:%|p\.\s?p\.|pp\b|pontos?[ -]percentua(?:l|is)|por cento|pontos?[ -]base|bps?\b|pb\b)"
    r"|\b[a-zà-ú]+ (?:vírgula [a-zà-ú]+ )?(?:por cento|pontos? percentua(?:l|is))", re.I)
BARE = re.compile(r"(?<!\w)\d+(?:[.,]\d+)*")
LEVEL = re.compile(r"\b(?:tem|alocad\w*|peso|representa\w*|corresponde\w*)\b", re.I)
MACRO = re.compile(r"^(?:a |o )?(?:selic|inflação|ipca|pib)\b", re.I)
SIGN = re.compile(r"(?:[+−–—↑↓(-]|[+-]\s*R\$)\s*$")  # a decimal number with no unit
SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-ZÀ-Ú])|\n+")  # an abbreviation ("aprox. 5%") does not end a sentence


def check_claim(document: dict, claim: dict) -> tuple[bool, str]:
    """Accept a structured claim only when one publishable fact says the same thing."""
    same_meaning = [f for f in document["facts"] if all(f[key] == claim.get(key) for key in CLAIM_KEYS)]
    if not same_meaning:
        return False, "no fact with this account, metric, scope, period and unit"
    fact = same_meaning[0]
    if not fact["publishable"]:
        return False, "the fact exists but is not publishable"
    try:
        value = Decimal(str(claim.get("value")))
    except InvalidOperation:
        return False, "the claim carries no numeric value"
    if not value.is_finite():
        return False, "the claim carries no numeric value"
    expected = Decimal(str(fact["value"]))
    quantum = Decimal(1).scaleb(-fact["decimals"])
    half_unit = quantum / 2
    if abs(expected) >= half_unit and (value < 0) != (expected < 0):
        return False, "sign differs from the fact"
    try:
        same_display = value.quantize(quantum) == expected.quantize(quantum)
    except InvalidOperation:
        same_display = False
    if not same_display:
        return False, f"value differs from the fact ({fact['display']})"
    return True, fact["id"]


def _flat(text: str) -> str:
    """Same text without emphasis marks and with single spaces; line breaks stay."""
    return re.sub(r"[ \t\u00a0]+", " ", text.replace("**", "").replace("\r\n", "\n"))


def _normal(figure: str) -> str:
    text = re.sub(r"\s+", "", figure).replace("-", "−").lower()
    text = re.sub(r"pontos?−?percentua(?:l|is)|pp$", "p.p.", text)
    text = re.sub(r"porcento", "%", text)
    return re.sub(r"pontos?−?base|bps?$|pb$", "bp", text).lstrip("+")


def _value(figure: str) -> tuple[str, Decimal] | None:
    """Unit and magnitude of a figure written the Brazilian way: 'R$ 1.234,56' is ("brl", 1234.56); None for a number in words."""
    text = _normal(figure)
    number = re.search(NUMBER, text)
    if not number:
        return None
    digits = number.group(0)
    if "," in digits:
        digits = digits.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d{1,3}(?:\.\d{3})+", digits):
        digits = digits.replace(".", "")
    try:
        magnitude = Decimal(digits)
    except InvalidOperation:
        return None
    unit = "brl" if text.startswith("r$") else "pp" if text.endswith("p.p.") else "bp" if text.endswith("bp") else "pct"
    return unit, magnitude


def performance_block(document: dict) -> str:
    """The complete disclosure, including exclusions, assumptions and any stop."""
    return " ".join(s["text"] for s in document["wording"])


def check_letter(document: dict, text: str, context: Iterable[str] = ()) -> list[dict]:
    """Screen legacy prose. Require the complete performance block whenever any part is used."""
    rest = _flat(unicodedata.normalize("NFKC", text)).replace("\\%", "%").replace("\\$", "$")
    block = _flat(performance_block(document))
    findings = []

    def flag(problem, figure="", sentence=""):
        findings.append({"problem": problem, "figure": figure, "sentence": sentence.strip()[:250]})

    rest = rest.replace(block, " ", 1)
    if any(_flat(s["text"]) in rest for s in document["wording"]):
        flag("incomplete_or_repeated_disclosure")
    facts = {_normal(f["display"]) for f in document["facts"]}
    reported = {f["scope"]: f["display"] for f in document["facts"] if f["metric"] == "reported_brl" and f["publishable"]}
    levels = {v for item in context if (v := _value(item)) is not None}
    for sentence in SENTENCE_END.split(rest):
        sentence = sentence.strip()
        if not sentence:
            continue
        if re.search(r"\d[\d.,]{64}", sentence):
            flag("invalid_number", sentence[:32], sentence)
            continue
        macro = MACRO.search(sentence) and not re.search(r"carteira|investid|patrimônio|saldo|ativos|superou", sentence, re.I)
        performance = PERFORMANCE.search(sentence) and not macro
        matches = list(FIGURE.finditer(sentence))
        amounts = {_normal(m[0]) for m in matches if m[0].lower().startswith("r$")}
        cash = CASH.search(sentence)
        if cash and amounts and _normal(reported.get("cash", "")) not in amounts:
            for amount in sorted(amounts):
                flag("cash_amount_mismatch", amount, sentence)
            continue
        if sentence in (f"Seu saldo disponível é de {reported.get('cash')}.",
                        f"Do patrimônio de {reported.get('account')}, {reported.get('cash')} estão em saldo disponível.") and reported:
            continue
        for match in matches:
            figure = _normal(match[0])
            signed = bool(SIGN.search(sentence[:match.start()])) or re.sub(r"R\$|\s", "", match[0], flags=re.I)[:1] in set("+−-")
            if not performance and not signed and (macro or LEVEL.search(sentence)) and not amounts and _value(figure) in levels:
                continue
            flag("fact_outside_approved_sentence" if figure in facts else
                 "unsupported_figure" if performance or signed else "figure_without_source", figure, sentence)
        rem = FIGURE.sub(" ", sentence)
        if macro:
            rem = re.sub(r"\b(?:19|20)\d\d\b", "", rem)
        numbers = BARE.findall(rem)
        for number in sorted(set(numbers)):
            flag("unlabelled_number", number, sentence)
        if performance and not matches and not numbers:
            flag("unapproved_performance", sentence=sentence)
    return findings


def writer_block(document: dict) -> str:
    """Prompt input for the letter writer. English instructions, Portuguese sentences to be used as they are."""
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--facts", type=Path, required=True)
    parser.add_argument("--letter", type=Path, required=True)
    parser.add_argument("--context", type=Path, nargs="*", default=[],
                        help="text files whose figures the letter may repeat outside performance (statement summary, macro block)")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    context = [match.group(0) for path in args.context for match in FIGURE.finditer(path.read_text(encoding="utf-8"))]
    problems = check_letter(json.loads(args.facts.read_text(encoding="utf-8")), args.letter.read_text(encoding="utf-8"), context)
    for problem in problems:
        print(f"BLOCK {problem['problem']}: {problem['figure']} | {problem['sentence'][:120]}")
    print("no screen finding; manual review still required" if not problems
          else f"{len(problems)} finding(s)")
    raise SystemExit(1 if problems else 0)
