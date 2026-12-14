#!/usr/bin/env python3
"""
redact.py: the privacy check that runs on every file before it is saved.

Two jobs.

    python redact.py scrub example.txt --names roster.json --keep "Owner Name" --out example.clean.txt
        Swaps every name but the owner's, and every address, phone number, email address,
        dollar amount and long number, for a placeholder. Use it on a Good Work example or
        a How We Sound sample before it goes in the Brain File.

    python redact.py check FILE [FILE ...]
        Refuses (exit 1) and names the line when a file still holds a password, an account
        or Social Security number, an email address or a phone number. In a Brain File it
        also refuses a dollar amount inside a Good Work example or a voice sample.
        One hit stops the save.

roster.json is a list of names, or a Brain File (its people are used).
Standard library only.
"""
import argparse
import json
import re
import sys

EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
PHONE = re.compile(r"(?<!\d)(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?!\d)")
DOLLAR = re.compile(r"\$\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:[kKmM]\b|million\b|thousand\b))?")
SSN = re.compile(r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)")
LONGNUM = re.compile(r"(?<![\d.#A-Za-z])\d(?:[ -]?\d){7,}(?![\dA-Za-z])")
ADDRESS = re.compile(r"\b\d{1,6}\s+(?:[NSEW]\.?\s+)?(?:[A-Z][A-Za-z]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Way|Boulevard|Blvd|Circle|Cir|Place|Pl|Trail|Terrace)\b")
SECRET = re.compile(r"\b(?:password|passcode|passwd|pwd|pin|login|routing(?: number)?|account (?:number|no\.?|#)|acct\.?(?: number| no\.?| #)?|api key|secret key)\b\s*(?:is|[:=#])\s*\S+", re.I)

ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+)?")

PLACEHOLDERS = [(EMAIL, "[Email]"), (SSN, "[Number]"), (PHONE, "[Phone]"), (DOLLAR, "[Amount]"), (ADDRESS, "[Address]"), (LONGNUM, "[Number]")]
# Keys in a Brain File that hold a web address or a Drive id, not a private detail.
SKIP_KEYS = {"website", "logo_url", "files", "id", "hex", "written"}
STRICT_PATHS = ("good_work", "candidates", "voice")


def find_secrets(text):
    hits = []
    for kind, rx in (("a password or login", SECRET), ("a Social Security number", SSN), ("an account or card number", LONGNUM),
                     ("an email address", EMAIL), ("a phone number", PHONE)):
        for m in rx.finditer(ISO_DATE.sub(" ", text or "")):
            hits.append((kind, m.group(0)))
    return hits


def find_details(text):
    """What a saved example may never hold."""
    hits = find_secrets(text)
    for kind, rx in (("a dollar amount", DOLLAR), ("a street address", ADDRESS)):
        for m in rx.finditer(text or ""):
            hits.append((kind, m.group(0)))
    return hits


def scrub(text, names=(), keep=()):
    out = text
    for rx, word in PLACEHOLDERS:
        out = rx.sub(word, out)
    keepers = {k.lower() for k in keep}
    for k in list(keepers):
        keepers.update(k.split())
    parts = set()
    for n in names:
        parts.add(n)
        for bit in n.split():
            if len(bit) > 2:
                parts.add(bit)
    for n in sorted(parts, key=len, reverse=True):
        if n.lower() in keepers:
            continue
        out = re.sub(r"\b%s\b" % re.escape(n), "[Name]", out)
    out = re.sub(r"(\[Name\])(\s+\[Name\])+", r"\1", out)
    return out


def strings(node, path=""):
    if isinstance(node, dict):
        for k, v in node.items():
            if k in SKIP_KEYS:
                continue
            for item in strings(v, path + "/" + k):
                yield item
    elif isinstance(node, list):
        for i, v in enumerate(node):
            for item in strings(v, "%s[%d]" % (path, i)):
                yield item
    elif isinstance(node, str):
        yield path, node


def check_text(name, text):
    problems = []
    text = re.sub(r"data:[^)\"']+", "", text)
    data = None
    if name.lower().endswith(".json"):
        try:
            data = json.loads(text)
        except ValueError:
            data = None
    if isinstance(data, dict) and data.get("kind") == "brain-file":
        for path, value in strings(data):
            strict = any(path.startswith("/" + p) for p in STRICT_PATHS)
            for kind, match in (find_details(value) if strict else find_secrets(value)):
                problems.append("%s: %s at %s" % (name, kind, path))
        return problems
    for n, line in enumerate(text.splitlines(), 1):
        for kind, match in find_secrets(line):
            problems.append("%s line %d: %s" % (name, n, kind))
    return problems


def names_from(path):
    data = json.load(open(path, encoding="utf-8"))
    if isinstance(data, dict):
        return [p["name"] for p in data.get("people", [])]
    return [str(n) for n in data]


def main():
    ap = argparse.ArgumentParser(description="Swap private details for placeholders, or refuse a file that still holds one.")
    sub = ap.add_subparsers(dest="cmd")
    s = sub.add_parser("scrub"); s.add_argument("file"); s.add_argument("--names"); s.add_argument("--keep", action="append", default=[])
    s.add_argument("--out")
    c = sub.add_parser("check"); c.add_argument("files", nargs="+")
    args = ap.parse_args()
    if args.cmd == "scrub":
        text = open(args.file, encoding="utf-8").read()
        clean = scrub(text, names_from(args.names) if args.names else [], args.keep)
        left = find_details(clean)
        if left:
            sys.stderr.write("STOP: still holds %s after the scrub. Fix by hand.\n" % ", ".join(sorted({k for k, _m in left})))
            sys.exit(1)
        if args.out:
            open(args.out, "w", encoding="utf-8").write(clean)
            print("Wrote %s. Read it once: a first name the roster did not hold can slip through." % args.out)
        else:
            print(clean)
    elif args.cmd == "check":
        bad = []
        for f in args.files:
            bad += check_text(f, open(f, encoding="utf-8").read())
        if bad:
            for b in bad:
                sys.stderr.write("STOP: %s\n" % b)
            sys.stderr.write("Nothing may be saved until these are gone. The match itself is not printed on purpose.\n")
            sys.exit(1)
        print("Privacy check passed: %d file%s." % (len(args.files), "" if len(args.files) == 1 else "s"))
    else:
        ap.print_help()
        sys.exit(2)


if __name__ == "__main__":
    main()
