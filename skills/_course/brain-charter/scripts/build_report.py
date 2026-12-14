#!/usr/bin/env python3
"""
build_report.py: the last step of Brain Charter.

Drops the Brain File into the page template and writes one self-contained HTML file.
The template is never rewritten, so every team gets the same layout.

    python build_report.py brain.json --out Brain-Charter-Team-Name.html
    python build_report.py brain.json --words words.json --out Brain-Charter-Team-Name.html

Everything on the page is counted from the Brain File. words.json is optional and holds the
one thing that needs judgment, the headline:

    { "headline": ["Most of how you work is written down.", "The biggest hole is Recruiting."] }

Two short sentences. Every number in them must be a number in the Brain File, or the script
warns. Leave words.json out and the script writes a plain headline from the counts.
Standard library only.
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import brain_file as bf  # noqa: E402
import render_docs as rd  # noqa: E402

SLOT = "/*REPORT_DATA*/"
NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
# Which pages each source feeds. Used to count what an unread source would fill.
FEEDS = {
    "ai_office": ["who_we_are", "money", "lead_sources"],
    "tools": [],
    "website": ["who_we_are", "team_and_roles", "marketing", "recruiting"],
    "crm": ["team_and_roles", "lead_sources", "listings", "transactions"],
    "calendar": bf.PAGE_KEYS[2:],
    "drive": bf.PAGE_KEYS[2:],
    "sent_mail": ["owners_desk"],
}
HOW = {
    "ai_office": "Save About My Business and the Week 1 and Week 2 team files in AI Office.",
    "website": "Give the website address, or save its main pages as PDFs in the inbox folder.",
    "crm": "Drop a roster export from Sisu or your CRM in AI Office / Brain Charter / inbox. Connecting it is the Week 4 step.",
    "calendar": "Run on the owner's account, or share the owner's calendar with the AI Implementer.",
    "drive": "Drop your SOPs, checklists and role sheets in AI Office / Brain Charter / inbox.",
    "sent_mail": "Run the Mail Pass on the owner's account. Only the owner can say yes to their own mail.",
}


def luminance(hexcode):
    m = re.match(r"^#?([0-9a-fA-F]{6})$", hexcode or "")
    if not m:
        return None
    vals = []
    for i in (0, 2, 4):
        c = int(m.group(1)[i:i + 2], 16) / 255.0
        vals.append(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * vals[0] + 0.7152 * vals[1] + 0.0722 * vals[2]


def contrast(a, b):
    la, lb = luminance(a), luminance(b)
    if la is None or lb is None:
        return 0
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def detail(brain, line):
    t = rd.tag(brain, line)[1:-1]
    return t.split(": ", 1)[1] if ": " in t and line["status"] in ("found", "guessed", "missing", "conflict") else t


def page_marks(brain, page):
    marks = []
    for line in page["lines"].values():
        marks.append(1 if line["status"] in bf.FULL_POINT else 0.5 if line["status"] == "guessed" else 0)
    if "slot" in page:
        g = bf.picked(brain, page["slot"])
        marks.append(0 if not g else 1 if g["status"] == "picked" else 0.5)
    return marks


def moves(brain):
    """Count, for each thing the team could do, how many open boxes it would fill. Top three."""
    read = {s["kind"] for s in brain["sources"] if s.get("status") == "read"}
    out = []
    for kind in bf.SOURCE_ORDER:
        if kind in read or kind == "tools":
            continue
        n = sum(1 for p in brain["pages"] if p["key"] in FEEDS[kind] for l in p["lines"].values() if l["status"] in ("missing", "guessed"))
        if n:
            out.append((n, "Let me read %s." % bf.SOURCE_NAMES[kind],
                        "%d open or guessed %s on the pages it feeds. %s" % (n, "box sits" if n == 1 else "boxes sit", HOW[kind])))
    for p in brain["pages"]:
        n = sum(1 for l in p["lines"].values() if l["status"] in ("guessed", "missing", "conflict"))
        if n:
            wk = p.get("week") or 3
            when = "Say \"fix the brain\" and it opens here." if wk <= 3 else "It opens Week %d as a two minute card." % wk
            out.append((n, "Fix the %s page." % p["name"].split(" (")[0], "%d %s still guessed or blank. %s" % (n, "line is" if n == 1 else "lines are", when)))
    empty = [name for key, name, _pg, _wk in bf.SLOTS if not bf.picked(brain, key)]
    if empty:
        out.append((len(empty), "Pick the next Good Work example.",
                    "%d of %d slots are empty: %s. Each one fills in the week that part is taught." % (len(empty), len(bf.SLOTS), ", ".join(empty))))
    unsigned = [p["name"].split(" (")[0] for p in brain["pages"] if not p.get("signed")]
    if unsigned:
        out.append((0.5 * len(unsigned), "Sign the pages that are right.", "%d not signed yet: %s." % (len(unsigned), ", ".join(unsigned))))
    out.sort(key=lambda m: -m[0])
    return [{"title": t, "text": x} for _n, t, x in out[:3]] or [{"title": "Nothing to raise.", "text": "Every box is filled and every page is signed."}]


def facts_numbers(node):
    out = set()
    if isinstance(node, dict):
        for v in node.values():
            out |= facts_numbers(v)
    elif isinstance(node, list):
        for v in node:
            out |= facts_numbers(v)
    else:
        out |= {m.replace(",", "") for m in NUMBER.findall(str(node))}
    return out


def build(brain, words):
    brain = bf.rescore(brain)
    c = bf.counts(brain)
    draft = brain["run"].get("draft_counts") or c
    fixes = []
    agreed = 0
    for p, box, line in bf.all_lines(brain):
        label = dict(rd.box_labels(p))[box]
        if line["status"] == "corrected" and line.get("was") in ("guessed", "missing", "conflict"):
            if line.get("was") == "guessed":
                fixes.append({"where": "%s, %s" % (p["name"].split(" (")[0], label), "before": line.get("was_text", ""), "after": line["text"]})
        if line["status"] == "not_yet" and line.get("was") == "guessed":
            fixes.append({"where": "%s, %s" % (p["name"].split(" (")[0], label), "before": line.get("was_text", ""), "after": line["text"]})
        if line["status"] == "confirmed" and line.get("was") == "guessed":
            agreed += 1
    pages = []
    for p in brain["pages"]:
        labels = rd.box_labels(p)
        missing = [lab for k, lab in labels if p["lines"][k]["status"] in ("missing", "conflict")]
        missing += [lab + " (guessed)" for k, lab in labels if p["lines"][k]["status"] == "guessed"]
        foot = None
        if "slot" in p:
            name, _pg, week = rd.slot_info(p["slot"])
            g = bf.picked(brain, p["slot"])
            if not g:
                missing.append("Good Work Example")
            foot = "Where It Lives: %s.  Good Work Example: %s" % (
                ", ".join(p.get("where_it_lives") or []) or "no connected tool found",
                g["title"] if g else "none yet." + (" Comes in Week %d." % week if week and week > 3 else ""))
        pages.append({
            "key": p["key"], "name": p["name"], "points": ("%g" % p["points"]), "boxes": p["boxes"], "marks": page_marks(brain, p),
            "signed": p["signed"]["by"] if p.get("signed") else None, "missing": missing, "foot": foot,
            "lines": [{"label": lab, "text": p["lines"][k].get("text", ""), "status": p["lines"][k]["status"],
                       "detail": detail(brain, p["lines"][k])} for k, lab in labels],
        })
    lowest = min(brain["pages"], key=lambda p: (p["score"], bf.PAGE_KEYS.index(p["key"])))
    full = sum(1 for p in brain["pages"] for m in page_marks(brain, p) if m == 1)
    total = sum(p["boxes"] for p in brain["pages"])
    headline = (words or {}).get("headline") or [
        "%d of %d boxes are written down or confirmed." % (full, total),
        "The biggest hole is %s." % lowest["name"].split(" (")[0],
    ]
    notes = []
    for s in headline:
        for label, rx in bf.BANNED:
            if rx.search(s):
                bf.die("The headline holds %s. Reword it." % label)
        known = facts_numbers(brain) | {str(full), str(total), str(len(brain["pages"]))}
        for num in NUMBER.findall(s):
            if num.replace(",", "") not in known:
                notes.append("Check the headline: %s is not a number in the Brain File." % num)
    good = []
    for key, name, _pg, week in bf.SLOTS:
        g = bf.picked(brain, key)
        if g:
            good.append({"name": name, "title": g["title"], "starter": g["status"] == "starter", "copy_this": g.get("copy_this") or [],
                         "text": g["text"], "by": "Picked by %s, %s.%s" % (g["picked_by"], rd.nice_date(g["picked_on"]),
                                                                           (" From an email sent %s." % rd.nice_date(g["dated"])) if g.get("dated") else "")})
        else:
            good.append({"name": name, "text": "", "empty": "Empty." + (" Comes in Week %d." % week if week and week > 3 else " Not picked yet.")})
    good.sort(key=lambda s: 0 if s["text"] else 1)
    v = brain.get("voice") or {}
    voice = None
    if v.get("status") not in (None, "missing"):
        state = {"guessed": "Drafted from sent mail. Not confirmed yet.", "confirmed": "Confirmed by %s, %s." % (v.get("by"), rd.nice_date(v.get("on"))),
                 "corrected": "Corrected by %s, %s: %s" % (v.get("by"), rd.nice_date(v.get("on")), "; ".join(v.get("corrections") or []))}[v["status"]]
        voice = {"state": state + " The Morning Brief note is written this way.",
                 "rows": [[lab, "; ".join(v.get(k) or []) or "none found"] for lab, k in
                          (("Tone", "tone"), ("Openers", "openers"), ("Sign-Offs", "signoffs"), ("Words We Use", "words_used"), ("Words Never Seen", "words_never_seen"))],
                 "samples": v.get("samples") or []}
    b = brain.get("brand") or {}
    brand = None
    if b.get("status") not in (None, "missing"):
        colors = [c for c in b.get("colors") or [] if luminance(c.get("hex")) is not None]
        accent = next((c["hex"] for c in colors if contrast(c["hex"], "#f1f0eb") >= 4.5), None)
        state = {"guessed": "Read from the website. Not confirmed yet.", "confirmed": "Confirmed by %s, %s. This page is drawn in your main color as the preview." % (b.get("by"), rd.nice_date(b.get("on"))),
                 "corrected": "Corrected by %s, %s: %s" % (b.get("by"), rd.nice_date(b.get("on")), "; ".join(b.get("corrections") or []))}[b["status"]]
        brand = {"colors": colors, "fonts": ", ".join(b.get("fonts") or []) or "none found", "logo": b.get("logo_url") or "none found",
                 "state": state, "accent": accent, "accent_ok": bool(accent) and b["status"] != "corrected"}
    rules = {"always": [], "only_when": [], "leave_out": [], "ask_first": []}
    for r in brain["owner_rules"]:
        rules.setdefault(r.get("group", "always"), []).append(r["text"])
    nobody = []
    for k, name, _w, _s in bf.PARTS:
        line = bf.page_of(brain, k)["lines"]["in_charge"]
        short = name.split(" (")[0]
        if line["status"] in ("found", "confirmed", "corrected"):
            rules["ask_first"].append("%s: %s" % (short, line["text"]))
        elif line["status"] == "not_yet":
            rules["ask_first"].append("%s: nobody yet, so it comes to the owner" % short)
            nobody.append("%s. Said by %s, %s." % (short, line.get("by"), rd.nice_date(line.get("on"))))
        else:
            rules["ask_first"].append("%s: not confirmed yet" % short)
    kept = [l for l in brain["lines_never_cross"] if l["status"] != "struck"]
    proposed = any(l["status"] == "proposed" for l in kept)
    still = {}
    for p, box, line in bf.all_lines(brain):
        if line["status"] in ("guessed", "missing", "conflict"):
            wk = p.get("week") or 3
            when = "Next \"Fix The Brain\" Run" if wk <= 3 else "Week %d" % wk
            still.setdefault((wk, when), []).append({"page": p["name"].split(" (")[0], "label": dict(rd.box_labels(p))[box],
                                                     "text": line.get("text", ""), "status": line["status"]})
    sources = []
    seen = set()
    for s in brain["sources"]:
        seen.add(s["kind"])
        amount = "%s items" % s["items"] if s.get("items") is not None else ""
        if s.get("scope"):
            amount = (amount + ". " if amount else "") + s["scope"]
        sources.append({"name": s["name"], "status": {"read": "Read", "not_connected": "Not connected", "failed": "Failed, skipped",
                                                      "skipped": "Skipped"}.get(s["status"], s["status"]),
                        "amount": amount or "Nothing", "skipped": str(s.get("skipped_private", 0))})
    for kind in bf.SOURCE_ORDER:
        if kind not in seen:
            sources.append({"name": bf.SOURCE_NAMES[kind], "status": "Not read", "amount": "Nothing", "skipped": "0"})
    notices = ["%s: %s" % (rd.src_name(brain, r["source"]), " ".join(x for x in (r.get("where"), r.get("kind")) if x)) for r in brain["ignored_instructions"]]
    notices += ["%s flagged and never repeated. %s" % (r.get("kind", "A secret"), r.get("where", "")) for r in brain["flags"]]
    check = [{"what": "Person", "value": "%s, %s" % (p["name"], p.get("role") or "role not found"),
              "from": rd.src_name(brain, p.get("source")) + (", " + p["where"] if p.get("where") else "")} for p in brain["people"]]
    for p, box, line in bf.all_lines(brain):
        if p["key"] != "team_and_roles" and line.get("text") and NUMBER.search(line["text"]):
            check.append({"what": "%s, %s" % (p["name"].split(" (")[0], dict(rd.box_labels(p))[box]), "value": line["text"], "from": rd.tag(brain, line)[1:-1]})
    who = bf.page_of(brain, "who_we_are")["lines"]
    money = bf.page_of(brain, "money")["lines"]["in_charge"]
    good_answer = [
        "What you do: %s" % (who["what_we_do"]["text"] or "(not written down yet, so a good answer says it does not know)"),
        "Who works here: %s" % (("%d people, by name and role, starting with %s." % (len(brain["people"]), ", ".join(
            "%s (%s)" % (p["name"], p.get("role") or "role not found") for p in brain["people"][:3]))) if brain["people"] else "(no roster yet)"),
        "Who runs Money: %s" % (money["text"] if money["status"] in bf.FULL_POINT else "(not confirmed yet, so a good answer says so)"),
    ]
    g = brain["gate"]
    return {
        "team": brain["team"]["name"], "owner": brain["team"].get("owner"), "sample": bool(brain.get("sample")),
        "confirmed": rd.nice_date(brain["run"].get("last_confirm")) if brain["run"].get("last_confirm") else None,
        "stamp": "Brain Charter. Built %s. Draft only: nothing was sent or changed." % rd.nice_date(bf.today_of(brain)),
        "asked": brain["run"].get("questions_asked", 0), "cap": bf.CAP,
        "headline": headline, "gate": g,
        "count": {"guessed": draft.get("guessed", 0), "fixed": len(fixes), "agreed": agreed, "fixes": fixes,
                  "none": "No fixes yet. Every guessed line is waiting for you."},
        "pages": pages, "tags": dict(c, all=sum(c.values())),
        "ai_roster": [{"name": r["name"], "job": r.get("job", ""), "in_charge": r.get("in_charge", "Nobody yet"), "runs_when": r.get("runs_when", ""),
                       "status": r.get("status", ""), "last_checked": rd.nice_date(r.get("last_checked"))} for r in brain["ai_employees"]],
        "good_work": good, "voice": voice, "brand": brand, "rules": rules,
        "lines": {"state": "Proposed. Not confirmed yet." if proposed else "Kept by the owner. Every AI employee reads these before it writes anything.",
                  "items": [l["text"] for l in kept]},
        "still": [{"when": when, "items": items} for (_wk, when), items in sorted(still.items())],
        "nobody": nobody, "sources": sources, "notices": notices, "moves": moves(brain),
        "context_test": {"ask": "What does our business do, who works here, and who runs Money?", "good": good_answer,
                         "bad": "If the answer is vague or wrong, the three Docs are not linked in the Project yet, or a line above needs fixing. Week 8 repeats this test."},
        "check": check, "baseline": brain.get("baseline"),
    }, notes


def main():
    ap = argparse.ArgumentParser(description="Build the Brain Charter report from the Brain File.")
    ap.add_argument("brain")
    ap.add_argument("--words")
    ap.add_argument("--out", required=True)
    ap.add_argument("--template", default=os.path.join(bf.ASSETS, "report-template.html"))
    args = ap.parse_args()
    brain = bf.load(args.brain)
    words = bf.read_json(args.words) if args.words else None
    data, notes = build(brain, words)
    template = open(args.template, encoding="utf-8").read()
    if SLOT not in template:
        bf.die("The template has no %s slot. Use the one in assets/." % SLOT)
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    for label, rx in bf.BANNED:
        if rx.search(payload):
            bf.die("The report holds %s. Fix the line in the Brain File." % label)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(template.replace(SLOT, payload))
    for n in notes:
        print("WARNING: " + n)
    g = data["gate"]
    print("Wrote %s (%d KB)." % (args.out, os.path.getsize(args.out) // 1024))
    print("Say these four lines and no more:")
    print("  Ready For Morning Brief: %d of %d." % (g["passed"], g["of"]))
    print("  I guessed %d lines. You fixed %d." % (data["count"]["guessed"], data["count"]["fixed"]))
    print("  The biggest hole: %s" % data["headline"][-1])
    print("  Next: link the three Docs into the AI Office Project, then set up the weekday Morning Brief.")


if __name__ == "__main__":
    main()
