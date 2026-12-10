#!/usr/bin/env python3
"""
build_plan.py: the last step of Plan Your 2027.

Drops the plan into the page template and writes one self-contained HTML file. Fonts, styles,
script and data are all inside it, so it opens offline with a double-click. The template is never
rewritten, so every team gets the same layout.

The page is a scenario planner. It carries the 2026 model, the plan's inputs and the same math as
plan.py, so every input is a slider and every number recalculates in the browser. The sentences in
words.json describe the plan as it was built; once a slider moves, the page writes its own.

    python build_plan.py plan.json --out Plan-Your-2027-Team.html
    python build_plan.py plan.json --words words.json --out Plan-Your-2027-Team.html

plan.json comes from plan.py and already holds default sentences, so the page is complete without
a words file. words.json replaces the sentences that need judgment:

    {
      "headline": ["The plan adds up on closings.", "Zillow is still too big a share."],
      "findings": [{"status": "off", "text": "..."}, {"status": "hold", "text": "..."}, {"status": "on", "text": "..."}],
      "risks": [{"key": "concentration", "title": "...", "text": "..."}]
    }

Three checks protect the owner:
  1. A headline cannot say the plan adds up while a gap check is off. The build stops.
  2. Each risk must name a key from the RISKS list plan.py printed. Its tag and size come from the plan, never from the sentence.
  3. Every number in the sentences must be in the plan data. Strays are listed.
Standard library only.
"""
import argparse
import json
import os
import re
import sys

SLOT = "/*REPORT_DATA*/"
STATUSES = {"on", "off", "hold", "quiet"}
ALWAYS = {"1", "2", "3", "5", "6", "10", "12", "25", "30", "50", "100", "2026", "2027"}
NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
GOOD = re.compile(r"\b(adds up|on track|works|solid|holds|is sound|in good shape|no gaps?)\b", re.I)
BANNED = [("operator", "Say AI Implementer, never Operator."), ("industry standard", 'Never say "industry standard". Say "the standard".')]


def norm(token):
    t = token.replace(",", "")
    if "." in t:
        t = t.rstrip("0").rstrip(".")
    return t


def numbers_in(text):
    return {norm(m) for m in NUMBER.findall(text or "")}


def clean(text, notes):
    """House style: no em dashes or en dashes in the sentences."""
    if not isinstance(text, str):
        return text
    out = re.sub(r"(?<=\d)\s*\u2013\s*(?=\d)", " to ", text)
    out = out.replace(" \u2014 ", ", ").replace("\u2014", ", ").replace(" \u2013 ", ", ").replace("\u2013", "-")
    if out != text:
        notes.append("Dashes were replaced in: %s" % text[:60])
    return " ".join(out.split())


def apply_words(report, plan, words, notes, problems):
    checks = plan.get("checks") or []
    ranked = {r["key"]: r for r in plan.get("risks_ranked") or []}
    if "headline" in words:
        hl = words["headline"]
        hl = [hl] if isinstance(hl, str) else hl
        hl = [clean(x, notes) for x in hl if isinstance(x, str) and x.strip()][:2]
        if not hl:
            problems.append("headline must be one or two short sentences.")
        else:
            offs = [c["test"] for c in checks if c["status"] == "off"]
            for sentence in hl:
                if offs and GOOD.search(sentence) and not re.search(r"\b(not|except|but|yet|until|on closings)\b", sentence, re.I):
                    problems.append('The headline "%s" says the plan adds up, but these gap checks are off: %s. Rewrite it from the GAP CHECK plan.py printed.'
                                    % (sentence, ", ".join(offs)))
                if len(sentence) > 60:
                    notes.append("Headline line is long (%d characters). Two short sentences read best: %s" % (len(sentence), sentence))
            report["headline"] = hl
    if "findings" in words:
        out = []
        for f in (words["findings"] or [])[:3]:
            if not isinstance(f, dict) or not str(f.get("text") or "").strip():
                problems.append("each finding needs a status and a text.")
                continue
            status = str(f.get("status") or "").lower().replace("watch", "hold")
            if status not in STATUSES:
                problems.append("finding status must be one of on, off, hold, quiet. Got: %r" % f.get("status"))
                continue
            item = {"status": status, "text": clean(f["text"], notes)}
            if f.get("chip"):
                item["chip"] = str(f["chip"])
            out.append(item)
        if out:
            report["findings"] = out
    if "risks" in words:
        out = []
        for r in (words["risks"] or [])[:3]:
            key = str((r or {}).get("key") or "")
            if key not in ranked:
                problems.append('The risk "%s" has key "%s". Use a key from the RISKS list plan.py printed: %s.'
                                % ((r or {}).get("title", ""), key, ", ".join(ranked)))
                continue
            if not str(r.get("title") or "").strip():
                problems.append("each risk needs a key, a title and a text.")
                continue
            out.append({"key": key, "title": clean(r["title"], notes), "text": clean(str(r.get("text") or ranked[key]["text"]), notes),
                        "tag": ranked[key]["tag"], "size": ranked[key]["size"]})
        if out:
            if len(out) < 3:
                notes.append("Only %d risks were written. The page is titled Top 3 Risks: write three." % len(out))
            report["risks"] = out
    for key, patch in (words.get("sections") or {}).items():
        if key not in ("goal", "sources", "gapcheck", "months", "budget", "watch"):
            problems.append("unknown section in words: %s. Use one of: goal, sources, gapcheck, months, budget, watch." % key)
            continue
        for field in ("finding", "note"):
            if isinstance(patch, dict) and patch.get(field):
                report[key][field] = clean(patch[field], notes)


def spoken(report):
    text = " ".join(report.get("headline") or [])
    text += " " + " ".join(f.get("text", "") for f in report.get("findings") or [])
    text += " " + " ".join(r.get("title", "") + " " + r.get("text", "") for r in report.get("risks") or [])
    for key in ("goal", "sources", "gapcheck", "months", "budget", "watch"):
        sec = report.get(key) or {}
        text += " " + str(sec.get("finding") or "") + " " + str(sec.get("note") or "")
    return text


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description="Fill the Plan Your 2027 template.")
    ap.add_argument("plan", help="the JSON file written by plan.py")
    ap.add_argument("--words", help="optional JSON file with the headline, findings and risks")
    ap.add_argument("--out", default="Plan-Your-2027.html", help="where to write the plan")
    ap.add_argument("--template", default=os.path.join(here, "..", "assets", "plan-template.html"))
    args = ap.parse_args()
    if not os.path.exists(args.plan):
        sys.stderr.write("BUILD STOPPED. There is no plan file at %s. Run plan.py first.\n" % os.path.abspath(args.plan))
        sys.exit(2)
    with open(args.plan, encoding="utf-8") as f:
        plan = json.load(f)
    report = plan.get("report")
    if not isinstance(report, dict) or not isinstance(plan.get("model"), dict) or not isinstance(plan.get("inputs"), dict):
        sys.exit("That file has no plan in it. Run plan.py first and pass the file it writes.")
    allowed = numbers_in(json.dumps(plan, ensure_ascii=False)) | ALWAYS
    notes, problems = [], []
    if args.words:
        with open(args.words, encoding="utf-8") as f:
            words = json.load(f)
        apply_words(report, plan, words, notes, problems)
    said = spoken(report)
    for word, rule in BANNED:
        if re.search(r"\b%s\b" % word, said, re.I):
            problems.append(rule)
    if problems:
        sys.stderr.write("BUILD STOPPED. Fix these in the words file and run again:\n")
        for p in problems:
            sys.stderr.write("  - %s\n" % p)
        sys.exit(1)
    strays = sorted(numbers_in(said) - allowed, key=lambda t: float(t))
    with open(args.template, encoding="utf-8") as f:
        template = f.read()
    if SLOT not in template:
        sys.exit("The template has no data slot. Use the plan-template.html that ships with the skill.")
    words_out = None
    if args.words:
        words_out = {"headline": report["headline"], "findings": report["findings"], "risks": report["risks"],
                     "sections": {k: {"finding": report[k]["finding"], "note": report[k]["note"]} for k in (words.get("sections") or {})}}
    payload = json.dumps({"model": plan["model"], "inputs": plan["inputs"], "words": words_out}, ensure_ascii=False).replace("</", "<\\/").replace("<!--", "<\\!--")
    page = template.replace(SLOT, payload)
    out_dir = os.path.dirname(os.path.abspath(args.out))
    if out_dir and not os.path.isdir(out_dir):
        os.makedirs(out_dir)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(page)
    print("BUILT %s (%d KB)" % (os.path.abspath(args.out), round(len(page.encode("utf-8")) / 1024)))
    print("One self-contained file. It opens offline, with nothing fetched from the web.")
    print("It is interactive. Tell them: move the sliders, save a scenario or three, then download the plan file for the monthly check-in.")
    if report.get("estimated"):
        print("ESTIMATED: this plan carries ballpark numbers. Each one is marked on the page, with a note to rerun once the reports exist.")
    if strays:
        print("\nCHECK THESE NUMBERS. They are in the sentences but not in the plan data:")
        print("  %s" % ", ".join(strays))
        print("  Fix the sentence or take the number out, then build again. Never leave a figure the data does not support.")
    for n in notes:
        print("NOTE: %s" % n)
    if report.get("sample"):
        print("This plan is marked as a sample with made-up numbers.")
    print("\nA person should check every number against the team's books before anyone acts on it.")


if __name__ == "__main__":
    main()
