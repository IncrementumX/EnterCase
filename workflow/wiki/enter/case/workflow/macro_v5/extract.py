"""Read XP's projections once per UTF-8 report. Only a complete, unambiguous table may leave this module."""

from __future__ import annotations

import argparse
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import unicodedata


class ReviewRequired(ValueError):
    """The report or a saved transcription needs human review."""


# Match the measure AND its basis. In particular, central government, target-adjusted
# and nominal balances are all distinct from the consolidated primary balance.
LABELS = {
    "growth": "Crescimento do PIB (var. real %)",
    "unemployment": "Taxa de desemprego (%, dessaz., fim de período)",
    "inflation": "IPCA (var. 12m %)",
    "interest_rates": "SELIC (% a.a, fim de período)",
    "exchange_rate": "Taxa de Câmbio (R$/US$, fim de período)",
    "primary_result": "Resultado primário do setor público (% PIB)",
    "gross_debt": "Dívida bruta - DBGG (% PIB)",
}


def signature(label: str) -> str:
    text = unicodedata.normalize("NFD", label.casefold())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"\s+", "", text)
    text = re.sub(r"(?<!\d)[.,]", "", text)
    return re.sub("bruta[–—−-]dbgg", "brutadbgg", text).replace("(%dopib)", "(%pib)")


KEYS = {signature(label): key for key, label in LABELS.items()}
MONTHS = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()
TITLE = re.compile(r"proje[çc][õo]es\s+xp\b\s*[:|]?\s*", re.I)
LABEL = re.compile(r"([^\W\d_][^()]*\([^()]*\))(?=$|[\s|*])")
# TXT reading order can put header fragments inside a row. Consume whole tokens:
# a bare year is never a decimal cell, and a missing value never shifts the rest.
TOKEN = re.compile(
    r"(?:(?P<year>[0-9]{4})(?P<flag>\s*(?:\(\s*[PpEe]\s*\)|[PpEe]))?"
    r"|(?P<currency>R\$\s*)?[-−–—]?[0-9]+,[0-9]+(?P<percent>%)?)(?=$|[\s|])"
)


def publication(lines: list[str]) -> tuple[str, int]:
    for number, line in enumerate(lines, 1):
        if not line.strip():
            continue
        match = re.fullmatch(r"([0-9]{1,2})\s+de\s+(\w+)\s+de\s+([0-9]{4})", line.strip(), re.I)
        if match:
            day, month, year = match.groups()
            try:
                date(int(year), MONTHS.index(month.casefold()) + 1, int(day))
            except ValueError as exc:
                raise ReviewRequired(f"invalid publication date on line {number}") from exc
            return match[0], number
        break
    raise ReviewRequired("expected a Portuguese publication date at the start of the report")


def years_of(columns: list[dict]) -> list[dict]:
    return [{"year": c["year"], "projected": c["projected"]} for c in columns]


def read_table(lines: list[str], start: int, end: int) -> dict:
    headers, rows = [[]], {}
    in_row = False
    key = None
    for i in range(start, end):
        line = lines[i]
        if i != start and re.match(r"\s*(?:Fonte\s*:|\*)", line, re.I):
            break
        if re.search(r"\|\s*\|", line):
            raise ReviewRequired(f"empty field on line {i + 1}")
        text = line.strip().strip("|").strip()
        if i == start:
            text = TITLE.sub("", text, count=1)
        label = LABEL.match(text)
        if label:
            in_row = True
            key = KEYS.get(signature(label[1]))
            if key in rows:
                raise ReviewRequired(f"duplicate {key} on line {i + 1}")
            if key:
                rows[key] = {"label": label[1], "line": i + 1, "cells": []}
            text = text[label.end():].strip().lstrip("|").strip()
        while text:
            token = TOKEN.match(text)
            if not token:
                if key is None and in_row:
                    break  # a different measure may use placeholders or thousands separators
                raise ReviewRequired(f"unexpected table content on line {i + 1}: {text[:50]!r}")
            if token["year"]:
                if headers[0] and token["year"] == headers[0][0]["year"]:
                    headers.append([])
                headers[-1].append({"year": token["year"], "projected": bool(token["flag"]),
                                    "line": i + 1, "raw": token[0]})
            elif key:
                if (token["percent"] and key == "exchange_rate") or (token["currency"] and key != "exchange_rate"):
                    raise ReviewRequired(f"wrong unit for {key} on line {i + 1}")
                rows[key]["cells"].append({"raw": token[0], "line": i + 1})
            elif not in_row:
                raise ReviewRequired(f"value before any indicator on line {i + 1}")
            text = text[token.end():].strip().lstrip("|").strip()

    where = f"table at line {start + 1}"
    missing = [key for key in LABELS if key not in rows]
    if missing:
        raise ReviewRequired(f"{where}: missing {', '.join(missing)}")
    columns = headers[0]
    if not columns or columns[0]["projected"] or not columns[-1]["projected"]:
        raise ReviewRequired(f"{where}: need realized years followed by explicit projections")
    for repeat in headers[1:]:
        if years_of(repeat) != years_of(columns):
            raise ReviewRequired(f"{where}: conflicting repeated header on line {repeat[0]['line']}")
    for left, right in zip(columns, columns[1:]):
        if int(right["year"]) != int(left["year"]) + 1 or (left["projected"] and not right["projected"]):
            raise ReviewRequired(f"{where}: inconsistent year or projection flag at {right['raw']} on line {right['line']}")
    for key, row in rows.items():
        if len(row["cells"]) != len(columns):
            raise ReviewRequired(f"{where}: {key} has {len(row['cells'])} cells for {len(columns)} columns")
    return {"title_line": start + 1, "columns": columns, "repeated_headers": headers[1:], "rows": rows}


def value(cell: dict) -> str:
    return re.sub("[−–—]", "-", cell["raw"].removeprefix("R$").strip().rstrip("%"))


def extract(raw: bytes) -> tuple[dict, dict]:
    """Return the client-free scenario and its separate line-level evidence."""
    lines = raw.decode("utf-8-sig").split("\n")
    published, date_line = publication(lines)
    starts = [i for i, line in enumerate(lines) if TITLE.match(line.strip().strip("|").strip())]
    if not starts:
        raise ReviewRequired("no Projeções XP table")
    copies = [read_table(lines, start, end) for start, end in zip(starts, starts[1:] + [len(lines)])]
    source = copies[0]
    years = years_of(source["columns"])
    for copy in copies[1:]:
        if years_of(copy["columns"]) != years:
            raise ReviewRequired(f"conflicting headers in table at line {copy['title_line']}")
        for key in LABELS:
            for year, left, right in zip(years, source["rows"][key]["cells"], copy["rows"][key]["cells"]):
                if value(left) != value(right):
                    raise ReviewRequired(f"conflicting {key} for {year['year']} on lines {left['line']} and {right['line']}")

    first = max(i for i, year in enumerate(years) if not year["projected"])
    rows = [{"key": key, "label": source["rows"][key]["label"],
             "values": [value(cell) for cell in source["rows"][key]["cells"][first:]]} for key in LABELS]
    table = {"published": published, "years": years[first:], "rows": rows}
    trace = {"sha256": hashlib.sha256(raw).hexdigest(), "published_line": date_line,
             "first_output_column": first + 1, "tables": copies}
    return table, trace


def unique_fields(pairs: list[tuple]) -> dict:
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ReviewRequired("duplicate JSON field in saved scenario")
    return fields


def validate(candidate: dict, expected: dict) -> None:
    """Check a saved scenario against a fresh extraction, including types and order."""
    if not isinstance(candidate, dict) or candidate.keys() != expected.keys():
        raise ReviewRequired("expected exactly published, years and rows")
    for field in expected:
        if json.dumps(candidate[field], sort_keys=True) != json.dumps(expected[field], sort_keys=True):
            raise ReviewRequired(f"saved {field} differ from the source")


def json_bytes(data: dict) -> bytes:
    """Canonical JSON bytes shared by direct output and the content-addressed cache."""
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def publish(folder: Path, files: dict[str, bytes]) -> None:
    """Publish the complete directory so an interrupted run cannot expose a partial scenario."""
    if folder.exists():
        raise FileExistsError(f"choose a new output directory: {folder}")
    folder.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=folder.parent) as temp:
        for name, data in files.items():
            (Path(temp) / f"{name}.json").write_bytes(data)
        Path(temp).rename(folder)


def save(folder: Path, table: dict, trace: dict) -> None:
    publish(folder, {"trace": json_bytes(trace), "scenario": json_bytes(table)})


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--out", type=Path, help="create a new directory with scenario.json and trace.json")
    mode.add_argument("--check", type=Path, help="verify a saved scenario against the report")
    args = parser.parse_args()
    try:
        table, trace = extract(args.report.read_bytes())
        if args.check:
            validate(json.loads(args.check.read_text(encoding="utf-8"), object_pairs_hook=unique_fields), table)
        elif args.out:
            save(args.out, table, {**trace, "file": args.report.name})
        else:
            print(json.dumps(table, ensure_ascii=False, indent=2))
    except (OSError, ValueError) as exc:
        print(f"REVIEW REQUIRED: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    sys.exit(main())
