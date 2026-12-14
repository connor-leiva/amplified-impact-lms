#!/usr/bin/env python3
"""
brain_file.py: the Brain File, the one JSON file every skill reads.

Brain Charter reads what a team already has and drafts the brain. This script is the
part that must never drift: it holds the tags, the merge rules, the question order,
the 24 question cap, the score and the Ready For Morning Brief gate. The assistant
reads sources and writes the words. It never does this file's counting.

Usage:
    python brain_file.py init --team "Team Name" --out brain.json [--owner NAME] [--today 2026-12-16]
    python brain_file.py set brain.json --seat owner --mail-pass sent_to_team --owner NAME ...
    python brain_file.py merge brain.json find-01-ai-office.json [more.json ...]
    python brain_file.py status brain.json            which sources are read, what is left
    python brain_file.py cards brain.json             the next card (JSON plus numbered text)
    python brain_file.py answer brain.json --id ID --pick guess|other|not_yet|skip|a|b ... --by NAME
    python brain_file.py person brain.json --add NAME --role ROLE | --remove NAME | --name NAME --role ROLE
    python brain_file.py sign brain.json --pages owners_desk,money --by NAME
    python brain_file.py score brain.json             page scores, the brain score, the gate
    python brain_file.py history brain.json           add this run's row (keeps the last 12)

Tags: found, guessed, conflict, missing, confirmed, corrected, not_yet.
Found means the team wrote it down, in a source dated inside the last 12 months.
Guessed means it was worked out from how they act. Only a person turns a guess into Confirmed.
Standard library only. Python 3.8 or later.
"""
import argparse
import datetime
import json
import os
import re
import sys

KIND = "brain-file"
VERSION = 1
CAP = 24
KEEP_HISTORY = 12
STATUSES = ("found", "guessed", "conflict", "missing", "confirmed", "corrected", "not_yet")
SETTLED = ("confirmed", "corrected", "not_yet")
FULL_POINT = ("found", "confirmed", "corrected", "not_yet")
# Sources that show how a team acts. A line from one of these is never Found.
BEHAVIOR_KINDS = ("calendar", "sent_mail", "inbox_mail")
SOURCE_ORDER = ["ai_office", "tools", "website", "crm", "calendar", "drive", "sent_mail"]
SOURCE_NAMES = {
    "ai_office": "AI Office files", "tools": "Connected tools and installed skills", "website": "Website",
    "crm": "Sisu and the CRM", "calendar": "Google Calendar", "drive": "Google Drive", "sent_mail": "Gmail sent mail",
}

PART_BOXES = [
    ("what_it_does", "What It Does"),
    ("how_often", "How Often"),
    ("in_charge", "Who's In Charge"),
    ("good_looks_like", "What Good Looks Like"),
]
WHO_BOXES = [
    ("what_we_do", "What We Do", "In one sentence, what does your business do?"),
    ("who_we_serve", "Who We Serve", "What property and deal types do you work most?"),
    ("where_we_work", "Where We Work", "Which state and areas do you work in?"),
    ("team_size", "Team Size", "How many people are on the team today?"),
    ("brokerage", "Brokerage", "Which brokerage is the team with?"),
    ("tools", "Main Tools", "Which CRM and main tools does the team run on?"),
    ("business_comes_from", "Where Business Comes From", "Where does most of your business come from?"),
    ("goals", "Goals", "What is the team's goal for the year?"),
    ("hours", "Time Zone And Hours", "What time zone and hours does the team keep?"),
    ("known_for", "What We Are Known For", "What is the team known for, in property and deal terms?"),
]
TEAM_BOXES = [
    ("roster", "The Roster", "Who is on the team?"),
    ("roles", "The Roles", "What is each person's role?"),
]
# key, name, the week its detail is taught, the Good Work slot its fifth box needs
PARTS = [
    ("owners_desk", "Owner's Desk (Chief Of Staff)", 3, "morning_note"),
    ("money", "Money", 3, "money"),
    ("lead_sources", "Lead Sources", 3, "lead_sources"),
    ("marketing", "Marketing", 4, "marketing"),
    ("transactions", "Transactions", 5, "transactions"),
    ("listings", "Listings", 6, "listings"),
    ("recruiting", "Recruiting", 7, "recruiting"),
]
PAGE_KEYS = ["who_we_are", "team_and_roles"] + [p[0] for p in PARTS]
WEEK3_PAGES = ("owners_desk", "money", "lead_sources")
SLOTS = [
    ("morning_note", "Morning Note", "owners_desk", 3),
    ("team_update", "Team Update", "owners_desk", None),
    ("money", "Money", "money", None),
    ("lead_sources", "Lead Sources", "lead_sources", None),
    ("marketing", "Marketing", "marketing", 4),
    ("transactions", "Transactions", "transactions", 5),
    ("listings", "Listings", "listings", 6),
    ("recruiting", "Recruiting", "recruiting", 7),
]
PART_QUESTIONS = {
    "what_it_does": "What does {name} do for the team?",
    "how_often": "How often does the team work on {name}?",
    "in_charge": "Who runs {name}?",
    "good_looks_like": "Finish this: a great week in {name} is when...",
}
RHYTHM_MENU = ["Weekly", "Monthly", "Quarterly"]
# Words the house style retired. Spelled in pieces so this file passes its own check.
RETIRED = "oper" + "ator"
BANNED = [("the retired word \"%s\"" % RETIRED, re.compile(r"\b%ss?\b" % RETIRED, re.I)),
          ("\"industry\" next to \"standard\"", re.compile("industry" + r"[ -]" + "standard", re.I)),
          ("an em or en dash", re.compile("[%s%s]" % (chr(0x2013), chr(0x2014))))]

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(os.path.dirname(HERE), "assets")


def die(msg):
    sys.stderr.write("STOP: %s\n" % msg)
    sys.exit(1)


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)


def asset(name):
    return read_json(os.path.join(ASSETS, name))


def load(path):
    brain = read_json(path)
    if brain.get("kind") != KIND:
        die("%s is not a Brain File (kind is %r, not %r)." % (path, brain.get("kind"), KIND))
    if brain.get("version") != VERSION:
        die("%s is Brain File version %r. This script reads version %d." % (path, brain.get("version"), VERSION))
    return brain


def today_of(brain):
    return brain.get("run", {}).get("today") or datetime.date.today().isoformat()


def norm(text):
    return re.sub(r"[^a-z0-9]+", " ", str(text or "").lower()).strip()


def house_style(text, what):
    for label, rx in BANNED:
        if rx.search(text or ""):
            die("%s holds %s. Reword it." % (what, label))


def page_of(brain, key):
    for p in brain["pages"]:
        if p["key"] == key:
            return p
    die("No page named %r. Pages: %s." % (key, ", ".join(PAGE_KEYS)))


def part_name(key):
    for k, name, _w, _s in PARTS:
        if k == key:
            return name.split(" (")[0]
    return key


def missing_line(question):
    return {"text": "", "status": "missing", "question": question}


def new_brain(team, owner, today):
    pages = [
        {"key": "who_we_are", "name": "Who We Are", "week": 3,
         "lines": {k: missing_line(q) for k, _n, q in WHO_BOXES}, "signed": None, "score": 0.0},
        {"key": "team_and_roles", "name": "Team And Roles", "week": 3,
         "lines": {k: missing_line(q) for k, _n, q in TEAM_BOXES}, "signed": None, "score": 0.0},
    ]
    for key, name, week, slot in PARTS:
        short = name.split(" (")[0]
        pages.append({"key": key, "name": name, "week": week,
                      "lines": {b: missing_line(PART_QUESTIONS[b].format(name=short)) for b, _l in PART_BOXES},
                      "where_it_lives": [], "good_work": None, "slot": slot, "signed": None, "score": 0.0})
    lines = [{"id": row["id"], "text": row["text"], "origin": "standard", "status": "proposed"}
             for row in asset("lines-we-never-cross.json")["lines"]]
    return {
        "kind": KIND, "version": VERSION,
        "team": {"name": team, "owner": owner or "", "implementer": "", "timezone": "", "state": "", "website": ""},
        "run": {"today": today, "last_find": None, "last_confirm": None, "seat": None, "mail_pass": None,
                "window_days": 90, "questions_asked": 0, "extra_taps": 0, "answered": [], "notes": []},
        "sources": [], "people": [], "ai_employees": [], "pages": pages,
        "good_work": [], "candidates": [], "owner_rules": [], "rule_suggestions": [],
        "lines_never_cross": lines,
        "voice": {"status": "missing"}, "brand": {"status": "missing"},
        "baseline": None, "ignored_instructions": [], "flags": [],
        "files": {}, "history": [],
    }


# ---------------------------------------------------------------- merge

def source_by_id(brain, sid):
    for s in brain["sources"]:
        if s["id"] == sid:
            return s
    return None


def too_old(dated, today):
    try:
        d = datetime.date.fromisoformat(str(dated)[:10])
        t = datetime.date.fromisoformat(today[:10])
    except (ValueError, TypeError):
        return True
    return (t - d).days > 366


def tag_line(raw, source, today, notes):
    """Apply the hard rule: Found needs a written, dated source. Everything else is a guess."""
    status = raw.get("status")
    if status not in ("found", "guessed"):
        die("A drafted line must be found or guessed, not %r (%s.%s). Leave a blank out: it stays Missing."
            % (status, raw.get("page"), raw.get("box")))
    text = str(raw.get("text") or "").strip()
    if not text:
        die("A %s line has no text (%s.%s). A blank is a blank: leave it out." % (status, raw.get("page"), raw.get("box")))
    house_style(text, "The line %s.%s" % (raw.get("page"), raw.get("box")))
    line = {"text": text, "status": status, "source": source["id"]}
    where = str(raw.get("where") or "").strip()
    because = str(raw.get("because") or "").strip()
    if status == "found":
        demote = None
        if source["kind"] in BEHAVIOR_KINDS:
            demote = "Because it comes from how the team acts (%s), not from something they wrote down." % source["name"]
        elif not where:
            demote = "Because no place in %s was named for it." % source["name"]
        elif too_old(source.get("dated"), today):
            demote = "Because %s is undated or older than 12 months." % source["name"]
        if demote:
            line["status"] = "guessed"
            line["because"] = because if because.startswith("Because") else demote
            notes.append("Demoted to Guessed: %s.%s. %s" % (raw.get("page"), raw.get("box"), demote))
        else:
            line["where"] = where
    if line["status"] == "guessed":
        line.setdefault("because", because)
        if not line["because"].startswith("Because"):
            die("The guess %s.%s needs a reason that starts with \"Because\"." % (raw.get("page"), raw.get("box")))
        house_style(line["because"], "The reason on %s.%s" % (raw.get("page"), raw.get("box")))
        if where:
            line["where"] = where
    for extra in ("rhythm", "person", "options", "alt"):
        if raw.get(extra) is not None:
            line[extra] = raw[extra]
    return line


def evidence(line):
    return {k: line[k] for k in ("text", "status", "source", "where", "because", "by", "on") if k in line}


def merge_line(old, new, notes, label):
    """A later source never overwrites a person's answer. A written source that disagrees makes a Conflict."""
    st = old["status"]
    same = norm(old.get("text")) == norm(new["text"])
    if st == "missing":
        keep = {"question": old.get("question")} if old.get("question") else {}
        keep.update(new)
        return keep
    if st == "conflict" or same:
        return old
    if st in SETTLED or st == "found":
        if new["status"] != "found":
            return old
        out = {"text": "", "status": "conflict", "a": evidence(old), "b": evidence(new)}
        if old.get("question"):
            out["question"] = old["question"]
        if st in SETTLED:
            out["was"] = st
        notes.append("Conflict: %s. Two sources disagree." % label)
        return out
    if st == "guessed" and new["status"] == "found":
        keep = {"question": old.get("question")} if old.get("question") else {}
        keep.update(new)
        return keep
    return old


def person_id(brain):
    used = [int(p["id"][1:]) for p in brain["people"] if re.match(r"p\d+$", p.get("id", ""))]
    return "p%d" % (max(used + [0]) + 1)


def find_person(brain, name):
    n = norm(name)
    for p in brain["people"]:
        if norm(p["name"]) == n:
            return p
    first = [p for p in brain["people"] if norm(p["name"]).split(" ")[:1] == n.split(" ")[:1]]
    if len(first) == 1 and len(n.split(" ")) == 1:
        return first[0]
    return None


def refresh_roster(brain):
    """The two Team And Roles boxes are counted from the people list, never typed."""
    page = page_of(brain, "team_and_roles")
    people = brain["people"]
    for box in ("roster", "roles"):
        line = page["lines"][box]
        if line["status"] in SETTLED or line["status"] == "conflict":
            continue
        q = line.get("question")
        if not people:
            page["lines"][box] = missing_line(q)
            continue
        if box == "roster":
            text = "%d %s: %s." % (len(people), "person" if len(people) == 1 else "people", ", ".join(p["name"] for p in people))
            found = all(p.get("status") == "found" for p in people)
            because = "Because %d of %d names came from how the team acts, not from a written roster." % (
                sum(1 for p in people if p.get("status") != "found"), len(people))
        else:
            with_role = [p for p in people if p.get("role")]
            if not with_role:
                page["lines"][box] = missing_line(q)
                continue
            text = "; ".join("%s, %s" % (p["name"], p["role"]) for p in with_role) + "."
            found = len(with_role) == len(people) and all(p.get("role_status", p.get("status")) == "found" for p in people)
            because = "Because %d of %d roles are written down." % (
                sum(1 for p in with_role if p.get("role_status", p.get("status")) == "found"), len(people))
        src = next((p.get("source") for p in people if p.get("source")), None)
        new = {"text": text, "status": "found" if found else "guessed", "source": src, "question": q}
        if found:
            new["where"] = "The roster"
        else:
            new["because"] = because
        page["lines"][box] = new


def cmd_merge(args):
    brain = load(args.brain)
    today = today_of(brain)
    notes = []
    for path in args.find:
        f = read_json(path)
        src = f.get("source") or die("%s has no source block." % path)
        for need in ("id", "kind", "name", "status"):
            if need not in src:
                die("%s: the source block needs %r." % (path, need))
        old = source_by_id(brain, src["id"])
        if old:
            old.update(src)
        else:
            brain["sources"].append(dict(src))
        src = source_by_id(brain, src["id"])
        if src["status"] != "read":
            notes.append("Logged and skipped: %s (%s)." % (src["name"], src["status"]))
        for k, v in (f.get("team") or {}).items():
            if v and not brain["team"].get(k):
                brain["team"][k] = v
        for raw in f.get("people") or []:
            name = str(raw.get("name") or "").strip()
            if not name:
                continue
            status = "guessed" if (src["kind"] in BEHAVIOR_KINDS or too_old(src.get("dated"), today)) else "found"
            p = find_person(brain, name)
            if p is None:
                brain["people"].append({"id": person_id(brain), "name": name, "role": str(raw.get("role") or "").strip(),
                                        "status": status, "role_status": status if raw.get("role") else None,
                                        "source": src["id"], "where": raw.get("where", "")})
            else:
                if p.get("status") == "guessed" and status == "found":
                    p.update({"status": "found", "source": src["id"], "where": raw.get("where", "")})
                role = str(raw.get("role") or "").strip()
                if role and not p.get("role"):
                    p["role"] = role
                    p["role_status"] = status
                elif role and norm(role) != norm(p["role"]) and status == "found" and p.get("role_status") != "confirmed":
                    p.setdefault("role_conflict", {"a": p["role"], "b": role, "b_source": src["id"]})
                    notes.append("Conflict: two roles for %s." % p["name"])
        for raw in f.get("lines") or []:
            page = page_of(brain, raw.get("page"))
            box = raw.get("box")
            if box not in page["lines"]:
                die("%s has no box %r. Boxes: %s." % (page["key"], box, ", ".join(page["lines"])))
            if page["key"] == "team_and_roles":
                die("Team And Roles is counted from the people list. Put names under people, not lines.")
            new = tag_line(raw, src, today, notes)
            if box == "in_charge" and "person" not in new:
                p = find_person(brain, new["text"])
                if p:
                    new["person"] = p["id"]
            page["lines"][box] = merge_line(page["lines"][box], new, notes, "%s.%s" % (page["key"], box))
        for key, tools in (f.get("tools") or {}).items():
            page = page_of(brain, key)
            for t in tools:
                if t not in page.setdefault("where_it_lives", []):
                    page["where_it_lives"].append(t)
        for raw in f.get("ai_employees") or []:
            name = str(raw.get("name") or "").strip()
            if not name:
                continue
            row = next((r for r in brain["ai_employees"] if norm(r["name"]) == norm(name)), None)
            if row is None:
                row = {"id": "ai%d" % (len(brain["ai_employees"]) + 1), "name": name}
                brain["ai_employees"].append(row)
            for k in ("job", "in_charge", "runs_when", "status", "last_checked", "since_week"):
                if raw.get(k) not in (None, ""):
                    row[k] = raw[k]
            row.setdefault("status", "Installed")
            row.setdefault("in_charge", "Nobody yet")
            row.setdefault("runs_when", "When asked")
            row.setdefault("last_checked", today)
            row["source"] = src["id"]
            house_style(json.dumps(row), "The AI employee row for %s" % name)
        for block in ("voice", "brand"):
            new = f.get(block)
            if new and brain[block].get("status") not in SETTLED:
                merged = dict(new)
                merged["status"] = "guessed"
                merged["source"] = src["id"]
                house_style(json.dumps(merged, ensure_ascii=False), "The %s block" % block)
                brain[block] = merged
        for raw in f.get("good_work_candidates") or []:
            cid = "c%d" % (len(brain["candidates"]) + 1)
            slot = raw.get("slot", "morning_note")
            if slot not in [s[0] for s in SLOTS]:
                die("No Good Work slot named %r." % slot)
            if sum(1 for c in brain["candidates"] if c["slot"] == slot) >= 3:
                notes.append("Kept the first three %s candidates. One more was dropped." % slot)
                continue
            brain["candidates"].append({"id": cid, "slot": slot, "title": raw.get("title", ""), "origin": raw.get("origin", src["kind"]),
                                        "dated": raw.get("dated"), "copy_this": raw.get("copy_this") or [],
                                        "text": raw.get("text", ""), "source": src["id"]})
        for rid in f.get("rule_suggestions") or []:
            if rid not in brain["rule_suggestions"]:
                brain["rule_suggestions"].append(rid)
        for row in f.get("ignored_instructions") or []:
            brain["ignored_instructions"].append({"source": src["id"], "where": row.get("where", ""), "kind": row.get("kind", "")})
        for row in f.get("flags") or []:
            brain["flags"].append({"source": src["id"], "where": row.get("where", ""), "kind": row.get("kind", "")})
    refresh_roster(brain)
    brain["run"]["last_find"] = today
    if not brain["run"].get("answered"):
        brain["run"]["draft_counts"] = counts(brain)
    brain["run"]["notes"] = (brain["run"].get("notes") or []) + notes
    rescore(brain)
    write_json(args.brain, brain)
    for n in notes:
        print(n)
    print_status(brain)


def print_status(brain):
    read = {s["kind"]: s for s in brain["sources"]}
    print("Sources so far:")
    for kind in SOURCE_ORDER:
        s = read.get(kind)
        print("  %-38s %s" % (SOURCE_NAMES[kind], ("%s%s" % (s["status"], ", %s items" % s["items"] if s.get("items") else "")) if s else "not read yet"))
    left = [SOURCE_NAMES[k] for k in SOURCE_ORDER if k not in read]
    print("Next: %s" % (left[0] if left else "Find is done. Run: brain_file.py cards"))
    c = counts(brain)
    print("Lines: %s." % ", ".join("%d %s" % (c[s], s) for s in STATUSES if c[s]))


# ---------------------------------------------------------------- score and gate

def all_lines(brain):
    for p in brain["pages"]:
        for box, line in p["lines"].items():
            yield p, box, line


def counts(brain):
    c = {s: 0 for s in STATUSES}
    for _p, _b, line in all_lines(brain):
        c[line["status"]] += 1
    return c


def picked(brain, slot):
    for g in brain["good_work"]:
        if g["slot"] == slot and g.get("status") in ("picked", "starter"):
            return g
    return None


def page_points(brain, page):
    pts = 0.0
    boxes = 0
    for line in page["lines"].values():
        boxes += 1
        if line["status"] in FULL_POINT:
            pts += 1
        elif line["status"] == "guessed":
            pts += 0.5
    if "slot" in page:
        boxes += 1
        g = picked(brain, page["slot"])
        if g:
            pts += 1 if g["status"] == "picked" else 0.5
    return pts, boxes


def gate(brain):
    team = page_of(brain, "team_and_roles")
    parts = [page_of(brain, k) for k, _n, _w, _s in PARTS]
    rules = sum(1 for r in brain["owner_rules"] if r.get("status") == "confirmed")
    checks = [
        ("The roster is confirmed.", team["lines"]["roster"]["status"] in ("confirmed", "corrected")),
        ("Every part has a named person or \"Nobody yet\".",
         all(p["lines"]["in_charge"]["status"] in FULL_POINT for p in parts)),
        ("The Owner's Desk page is signed.", bool(page_of(brain, "owners_desk").get("signed"))),
        ("A Morning Note is picked. A starter counts.", picked(brain, "morning_note") is not None),
        ("What Needs The Owner has at least three confirmed rules.", rules >= 3),
    ]
    return {"passed": sum(1 for _t, ok in checks if ok), "of": len(checks),
            "checks": [{"text": t, "ok": ok} for t, ok in checks]}


def rescore(brain):
    total = 0.0
    for p in brain["pages"]:
        pts, boxes = page_points(brain, p)
        p["points"] = pts
        p["boxes"] = boxes
        p["score"] = round(pts / boxes, 4)
        total += pts / boxes
    brain["score"] = round(total / len(brain["pages"]), 4)
    brain["gate"] = gate(brain)
    return brain


def cmd_score(args):
    brain = rescore(load(args.brain))
    write_json(args.brain, brain)
    for p in brain["pages"]:
        print("%-32s %s of %d boxes%s" % (p["name"], ("%g" % p["points"]), p["boxes"], "  signed" if p.get("signed") else ""))
    print("Brain score: %d%%" % round(brain["score"] * 100))
    g = brain["gate"]
    print("Ready For Morning Brief: %d of %d" % (g["passed"], g["of"]))
    for c in g["checks"]:
        print("  [%s] %s" % ("x" if c["ok"] else " ", c["text"]))


def cmd_history(args):
    brain = rescore(load(args.brain))
    c = counts(brain)
    row = {"run": today_of(brain), "score": brain["score"], "gate": brain["gate"]["passed"],
           "signed_pages": sum(1 for p in brain["pages"] if p.get("signed")),
           "questions_asked": brain["run"].get("questions_asked", 0)}
    row.update(c)
    brain["history"] = [h for h in brain["history"] if h.get("run") != row["run"]] + [row]
    brain["history"] = brain["history"][-KEEP_HISTORY:]
    write_json(args.brain, brain)
    print("History: %d rows. Latest: %s" % (len(brain["history"]), json.dumps(row)))


# ---------------------------------------------------------------- the question queue

def letters(n):
    return "ABCDEFGH"[n]


def people_choices(brain, skip=()):
    return [p["name"] for p in brain["people"] if p["name"] not in skip][:2]


def q_line(brain, page, box, line):
    short = page["name"].split(" (")[0]
    label = dict(PART_BOXES).get(box) or next((n for k, n, _q in WHO_BOXES if k == box), box)
    qid = "line:%s.%s" % (page["key"], box)
    ask = line.get("question") or "%s, %s?" % (short, label)
    if box == "in_charge":
        qid = "in_charge:%s" % page["key"]
        ask = "Who runs %s?" % short
        ch = []
        if line["status"] == "guessed":
            ch.append({"pick": "guess", "label": line["text"], "note": "My guess. " + line["because"]})
            alt = line.get("alt") or {}
            if alt.get("text"):
                ch.append({"pick": "other", "text": alt["text"], "label": alt["text"], "note": alt.get("because", "")})
        else:
            for name in people_choices(brain):
                ch.append({"pick": "other", "text": name, "label": name, "note": "From your roster."})
        ch.append({"pick": "not_yet", "label": "Nobody yet", "note": ""})
        return {"id": qid, "ask": ask, "choices": ch, "typed": "Or type a name."}
    ch = []
    if line["status"] == "guessed":
        ch.append({"pick": "guess", "label": line["text"], "note": "My guess. " + line["because"]})
        opts = line.get("options") or (RHYTHM_MENU if box == "how_often" else [])
        for o in [o for o in opts if norm(o) != norm(line["text"])][:2]:
            ch.append({"pick": "other", "text": o, "label": o, "note": ""})
        ch.append({"pick": "not_yet", "label": "We don't do this yet", "note": ""})
        typed = "Or type the right answer."
    else:
        if box == "how_often":
            for o in RHYTHM_MENU:
                ch.append({"pick": "other", "text": o, "label": o, "note": ""})
        ch.append({"pick": "type", "label": "I'll type it", "note": ""})
        ch.append({"pick": "skip", "label": "Skip, ask me in Week %s" % max(page.get("week", 3) or 3, 4), "note": ""})
        ch.append({"pick": "not_yet", "label": "We don't do this yet", "note": ""})
        typed = "A typed answer always works."
    return {"id": qid, "ask": ask, "choices": ch, "typed": typed}


def build_queue(brain):
    """Every open question, in the fixed order. Returns (front, tail, extras)."""
    done = set(brain["run"].get("answered") or [])
    front, tail, extras = [], [], []
    srcname = lambda sid: (source_by_id(brain, sid) or {}).get("name", "one source")
    # 1. Conflicts
    for page, box, line in all_lines(brain):
        if line["status"] == "conflict":
            a, b = line["a"], line["b"]
            front.append({"group": "Conflicts", "id": "conflict:%s.%s" % (page["key"], box),
                          "ask": "%s says \"%s\". %s says \"%s\". Which is right?" % (
                              srcname(a.get("source")) if a.get("status") not in SETTLED else "You", a["text"], srcname(b.get("source")), b["text"]),
                          "choices": [{"pick": "a", "label": a["text"], "note": ""}, {"pick": "b", "label": b["text"], "note": ""}],
                          "typed": "Neither? Type the right answer."})
    # 2. The roster
    team = page_of(brain, "team_and_roles")
    if team["lines"]["roster"]["status"] not in SETTLED and "roster" not in done:
        names = "; ".join("%s%s" % (p["name"], ", " + p["role"] if p.get("role") else "") for p in brain["people"])
        front.append({"group": "The Roster", "id": "roster",
                      "ask": ("Is this your team? " + names) if names else "I found no roster. Who is on the team? Type each name and role.",
                      "choices": [{"pick": "guess", "label": "Yes", "note": ""},
                                  {"pick": "fix", "label": "Someone is missing", "note": ""},
                                  {"pick": "fix", "label": "Someone has left", "note": ""},
                                  {"pick": "fix", "label": "A role is wrong", "note": ""}],
                      "typed": "Type what to change."})
    # 3. Who runs each of the seven parts
    for key, _n, _w, _s in PARTS:
        page = page_of(brain, key)
        line = page["lines"]["in_charge"]
        if line["status"] in ("guessed", "missing") and "in_charge:%s" % key not in done:
            q = q_line(brain, page, "in_charge", line)
            q["group"] = "Who Runs What"
            front.append(q)
    # 4 to 6. The three Week 3 pages
    for key in WEEK3_PAGES:
        page = page_of(brain, key)
        for box, _l in PART_BOXES:
            line = page["lines"][box]
            if box != "in_charge" and line["status"] in ("guessed", "missing") and "line:%s.%s" % (key, box) not in done:
                q = q_line(brain, page, box, line)
                q["group"] = page["name"].split(" (")[0]
                front.append(q)
    # 7. What Needs The Owner
    if not brain["owner_rules"]:
        menu = asset("owner-rules-menu.json")
        for grp in menu["groups"]:
            qid = "rules:%s" % grp["key"]
            if qid in done:
                continue
            tail.append({"group": "What Needs The Owner", "id": qid, "multi": True,
                         "ask": "Which of these should reach you every morning? %s. Pick any." % grp["name"],
                         "choices": [{"pick": r["id"], "label": r["text"],
                                      "note": "Already picked. Your files point to it." if r["id"] in brain["rule_suggestions"] else ""}
                                     for r in grp["rules"]],
                         "typed": "Or type a rule of your own."})
    # 8. Good Work
    if not picked(brain, "morning_note") and "good_work:morning_note" not in done:
        cands = [c for c in brain["candidates"] if c["slot"] == "morning_note"][:3]
        ch = [{"pick": c["id"], "label": c["title"] or "A note you sent", "note": (c.get("text") or "")[:140]} for c in cands]
        if cands:
            ch.append({"pick": "starters", "label": "None of these, show me starters", "note": ""})
        else:
            for s in asset("starter-notes.json")["starters"]:
                ch.append({"pick": "starter:" + s["id"], "label": s["name"], "note": s["preview"]})
        tail.append({"group": "Good Work", "id": "good_work:morning_note", "choices": ch, "typed": "",
                     "ask": "Which of these sounds most like the note you want every morning?" if cands
                     else "I found no morning note in what I read. Which starter style is closest?"})
    # Baseline
    if brain.get("baseline") is None and "baseline" not in done:
        tail.append({"group": "Baseline", "id": "baseline",
                     "ask": "About how long does it take you each morning to work out what needs you?",
                     "choices": [{"pick": "text", "text": t, "label": t, "note": ""} for t in
                                 ("Under 10 minutes", "10 to 30 minutes", "30 to 60 minutes", "Over an hour")],
                     "typed": "Your own estimate. Asked again in Week 8."})
    # 9. Sign
    if "sign" not in done:
        unsigned = [p for p in brain["pages"] if not p.get("signed") and p["key"] in ("who_we_are", "team_and_roles") + WEEK3_PAGES]
        if unsigned:
            tail.append({"group": "Sign", "id": "sign", "multi": True, "ask": "Which pages are right as they stand?",
                         "choices": [{"pick": p["key"], "label": p["name"], "note": ""} for p in unsigned], "typed": ""})
    # Three quick checks from the research review. They ride on one card and do not count toward 24.
    if any(l["status"] == "proposed" for l in brain["lines_never_cross"]) and "lines_never_cross" not in done:
        extras.append({"group": "Three Quick Checks", "id": "lines_never_cross",
                       "ask": "These are the lines no AI employee crosses: %s Keep them?" % " ".join(
                           "(%d) %s" % (i + 1, l["text"]) for i, l in enumerate(brain["lines_never_cross"])),
                       "choices": [{"pick": "keep", "label": "Keep all", "note": "Recommended."},
                                   {"pick": "add", "label": "Keep all and add one", "note": ""},
                                   {"pick": "strike", "label": "Strike one", "note": "You will be asked which."}],
                       "typed": "Type a line to add."})
    if brain["voice"].get("status") == "guessed" and "voice" not in done:
        v = brain["voice"]
        extras.append({"group": "Three Quick Checks", "id": "voice",
                       "ask": "How We Sound. Tone: %s. Opens with: %s. Signs off: %s. Does this sound like you?" % (
                           ", ".join(v.get("tone") or []) or "not found", "; ".join(v.get("openers") or []) or "not found",
                           "; ".join(v.get("signoffs") or []) or "not found"),
                       "choices": [{"pick": "guess", "label": "Yes, that is us", "note": ""},
                                   {"pick": "other", "label": "Close, I'll fix one thing", "note": ""},
                                   {"pick": "skip", "label": "Ask me later", "note": ""}], "typed": "Type what to change."})
    if brain["brand"].get("status") == "guessed" and "brand" not in done:
        b = brain["brand"]
        extras.append({"group": "Three Quick Checks", "id": "brand",
                       "ask": "Your brand, from your website. Colors: %s. Fonts: %s. Does this match?" % (
                           ", ".join(c.get("hex", "") for c in b.get("colors") or []) or "none found",
                           ", ".join(b.get("fonts") or []) or "none found"),
                       "choices": [{"pick": "guess", "label": "Yes, that matches", "note": "The report below is drawn in these colors."},
                                   {"pick": "other", "label": "No, I'll fix it", "note": ""},
                                   {"pick": "skip", "label": "Ask me in Week 4", "note": ""}], "typed": "Type the right colors or fonts."})
    return front, tail, extras


def next_card(brain):
    front, tail, extras = build_queue(brain)
    asked = brain["run"].get("questions_asked", 0)
    room = CAP - asked
    reserve = min(len(tail), max(room, 0))
    if room - reserve > 0 and front:
        pool = front[: room - reserve]
    elif room > 0 and tail:
        pool = tail[:room]
    elif extras:
        pool = extras
    else:
        pool = []
    card = [q for q in pool if q["group"] == pool[0]["group"]][:4] if pool else []
    held = max(0, len(front) - max(room - reserve, 0)) if room - reserve < len(front) else 0
    return {"asked": asked, "cap": CAP, "left_in_cap": max(room, 0), "open_questions": len(front) + len(tail),
            "held_for_later_weeks": held, "title": card[0]["group"] if card else None, "questions": card,
            "done": not card}


def card_text(card):
    if card["done"]:
        return "No more questions. Next: brain_file.py score, then render_docs.py and build_report.py."
    out = [card["title"], ""]
    for i, q in enumerate(card["questions"], 1):
        out.append("%d. %s" % (i, q["ask"]))
        for j, ch in enumerate(q["choices"]):
            out.append("   %s. %s%s" % (letters(j), ch["label"], ("   " + ch["note"]) if ch.get("note") else ""))
        if q.get("typed"):
            out.append("   " + q["typed"])
        out.append("")
    out.append("Answer like: 1A 2C 3: your words. Question %d to %d of at most %d." % (
        card["asked"] + 1, card["asked"] + len(card["questions"]), CAP) if card["title"] != "Three Quick Checks"
        else "Answer like: 1A 2A 3A. Three quick checks, then you are done.")
    return "\n".join(out)


def cmd_cards(args):
    brain = load(args.brain)
    card = next_card(brain)
    card["text"] = card_text(card)
    if args.json:
        print(json.dumps(card, indent=2, ensure_ascii=False))
    else:
        print(card["text"])
        print("\nIDs: " + ", ".join(q["id"] for q in card["questions"]))


# ---------------------------------------------------------------- answers

def settle(line, status, text, by, on, seat):
    was = line["status"]
    out = {"text": text, "status": status, "was": was, "by": by, "on": on}
    if status != "confirmed" and line.get("text"):
        out["was_text"] = line["text"]
    if seat != "owner":
        out["seat"] = seat or "unknown"
    if "question" in line:
        out["question"] = line["question"]
    if status == "confirmed":
        for keep in ("source", "where", "because", "rhythm", "person"):
            if keep in line:
                out[keep] = line[keep]
    return out


def cmd_answer(args):
    brain = load(args.brain)
    run = brain["run"]
    by = args.by or brain["team"].get("owner") or die("Say who answered with --by.")
    seat = run.get("seat")
    on = today_of(brain)
    qid = args.id
    kind, _, rest = qid.partition(":")
    counted = True
    text = (args.text or "").strip()
    if text:
        house_style(text, "The answer")
    if kind in ("line", "in_charge", "conflict"):
        if kind == "in_charge":
            page, box = page_of(brain, rest), "in_charge"
        else:
            pkey, _, box = rest.partition(".")
            page = page_of(brain, pkey)
        line = page["lines"].get(box) or die("No box %r on %s." % (box, page["key"]))
        pick = args.pick
        if kind == "conflict":
            if line["status"] != "conflict":
                die("%s is not a Conflict." % qid)
            chosen = line[pick]["text"] if pick in ("a", "b") else text
            if not chosen:
                die("A conflict needs --pick a, --pick b or --text.")
            new = settle(line, "corrected" if pick not in ("a", "b") else "confirmed", chosen, by, on, seat)
            new["was"] = "conflict"
            if pick in ("a", "b"):
                for k in ("source", "where"):
                    if line[pick].get(k):
                        new[k] = line[pick][k]
            page["lines"][box] = new
        elif pick == "guess":
            if line["status"] != "guessed":
                die("%s has no guess to confirm (it is %s)." % (qid, line["status"]))
            page["lines"][box] = settle(line, "confirmed", line["text"], by, on, seat)
        elif pick in ("other", "type"):
            if not text:
                die("--pick other needs --text.")
            page["lines"][box] = settle(line, "corrected", text, by, on, seat)
        elif pick == "not_yet":
            label = "Nobody yet" if box == "in_charge" else "We don't do this yet"
            page["lines"][box] = settle(line, "not_yet", label, by, on, seat)
        elif pick == "skip":
            pass
        else:
            die("--pick must be guess, other, not_yet, skip, a or b.")
        if box == "in_charge" and page["lines"][box]["status"] in ("confirmed", "corrected"):
            p = find_person(brain, page["lines"][box]["text"])
            if p:
                page["lines"][box]["person"] = p["id"]
    elif kind == "roster":
        team = page_of(brain, "team_and_roles")
        status = "confirmed" if args.pick == "guess" else "corrected"
        refresh_roster(brain)
        if not brain["people"]:
            die("The roster is empty. Add each person first: brain_file.py person --add NAME --role ROLE.")
        for box in ("roster", "roles"):
            line = team["lines"][box]
            if line["status"] != "missing":
                team["lines"][box] = settle(line, status, line["text"], by, on, seat)
        for p in brain["people"]:
            p["status"] = "confirmed"
            if p.get("role"):
                p["role_status"] = "confirmed"
            p.pop("role_conflict", None)
    elif kind == "rules":
        menu = {r["id"]: (r, g) for g in asset("owner-rules-menu.json")["groups"] for r in g["rules"]}
        for rid in [r for r in (args.rules or "").split(",") if r]:
            if rid not in menu:
                die("No rule %r in the menu." % rid)
            r, _g = menu[rid]
            if not any(x["id"] == rid for x in brain["owner_rules"]):
                brain["owner_rules"].append({"id": rid, "group": r.get("group", "always"), "text": r["text"],
                                             "page": r.get("page"), "status": "confirmed", "by": by, "on": on})
        if text:
            brain["owner_rules"].append({"id": "own%d" % (len(brain["owner_rules"]) + 1), "group": args.group or "always",
                                         "text": text, "status": "confirmed", "by": by, "on": on})
    elif kind == "good_work":
        slot = rest
        pick = args.pick or ""
        if pick == "starters":
            write_json(args.brain, brain)
            print("Show the three starters from assets/starter-notes.json, then answer with --pick starter:<id>.")
            return
        if pick.startswith("starter:"):
            s = next((s for s in asset("starter-notes.json")["starters"] if s["id"] == pick[8:]), None) or die("No starter %r." % pick)
            entry = {"slot": slot, "title": s["name"] + " (starter)", "status": "starter", "origin": "starter",
                     "copy_this": s["copy_this"], "text": s["text"]}
        else:
            c = next((c for c in brain["candidates"] if c["id"] == pick), None) or die("No candidate %r." % pick)
            entry = {"slot": slot, "title": c["title"], "status": "picked", "origin": c["origin"], "dated": c.get("dated"),
                     "copy_this": c["copy_this"], "text": c["text"]}
        import redact
        hits = redact.find_details(entry["text"]) if entry["status"] == "picked" else []
        if hits:
            die("This example still holds %s. Run redact.py scrub on it first. Nothing was saved." % ", ".join(sorted(set(h[0] for h in hits))))
        entry.update({"id": "gw%d" % (len(brain["good_work"]) + 1), "page": dict((s[0], s[2]) for s in SLOTS)[slot],
                      "picked_by": by, "picked_on": on})
        brain["good_work"] = [g for g in brain["good_work"] if g["slot"] != slot] + [entry]
        brain["candidates"] = [c for c in brain["candidates"] if c["slot"] != slot]
    elif kind == "baseline":
        if not text:
            die("The baseline needs --text, such as \"30 to 60 minutes\".")
        brain["baseline"] = {"morning_minutes": text, "asked_on": on, "by": by, "note": "The owner's own estimate", "ask_again": "Week 8"}
    elif kind == "sign":
        do_sign(brain, [p for p in (args.pages or "").split(",") if p], by, on)
    elif kind == "lines_never_cross":
        counted = False
        for l in brain["lines_never_cross"]:
            if l["status"] == "proposed":
                l.update({"status": "kept", "by": by, "on": on})
        for lid in [x for x in (args.strike or "").split(",") if x]:
            l = next((l for l in brain["lines_never_cross"] if l["id"] == lid), None) or die("No line %r." % lid)
            l.update({"status": "struck", "by": by, "on": on})
        if text:
            brain["lines_never_cross"].append({"id": "own%d" % (len(brain["lines_never_cross"]) + 1), "text": text,
                                               "origin": "added", "status": "added", "by": by, "on": on})
    elif kind in ("voice", "brand"):
        counted = False
        block = brain[kind]
        if args.pick == "guess":
            block.update({"status": "confirmed", "by": by, "on": on})
        elif args.pick == "other":
            if not text:
                die("--pick other needs --text with what to change.")
            block.setdefault("corrections", []).append(text)
            block.update({"status": "corrected", "by": by, "on": on})
    else:
        die("Unknown question id %r." % qid)
    if qid not in run["answered"]:
        run["answered"].append(qid)
        if counted:
            run["questions_asked"] = run.get("questions_asked", 0) + 1
        else:
            run["extra_taps"] = run.get("extra_taps", 0) + 1
    run["last_confirm"] = on
    rescore(brain)
    write_json(args.brain, brain)
    left = next_card(brain)
    print("Saved %s. Asked %d of %d. %s" % (qid, run["questions_asked"], CAP,
                                              "No more questions." if left["done"] else "Next card: %s." % left["title"]))


def do_sign(brain, keys, by, on):
    if brain["run"].get("seat") != "owner":
        die("Only the owner signs a page. This run is on the %s seat, so pages stay unsigned until the owner signs."
            % (brain["run"].get("seat") or "unknown"))
    for key in keys:
        page = page_of(brain, key)
        open_lines = [b for b, l in page["lines"].items() if l["status"] == "conflict"]
        if open_lines:
            die("%s still has a Conflict (%s). Settle it before signing." % (page["name"], ", ".join(open_lines)))
        page["signed"] = {"by": by, "on": on}


def cmd_sign(args):
    brain = load(args.brain)
    do_sign(brain, [p for p in args.pages.split(",") if p], args.by or brain["team"].get("owner") or die("--by is needed."), today_of(brain))
    rescore(brain)
    write_json(args.brain, brain)
    print("Signed: %s." % args.pages)


def cmd_person(args):
    brain = load(args.brain)
    if args.add:
        if find_person(brain, args.add):
            die("%s is already on the roster." % args.add)
        brain["people"].append({"id": person_id(brain), "name": args.add, "role": args.role or "", "status": "confirmed",
                                "role_status": "confirmed" if args.role else None, "source": None, "where": "Told by a person"})
    elif args.remove:
        p = find_person(brain, args.remove) or die("%s is not on the roster." % args.remove)
        brain["people"].remove(p)
    elif args.name:
        p = find_person(brain, args.name) or die("%s is not on the roster." % args.name)
        p["role"] = args.role or p.get("role", "")
        p["role_status"] = "confirmed"
        p.pop("role_conflict", None)
    refresh_roster(brain)
    rescore(brain)
    write_json(args.brain, brain)
    print("Roster: %s." % ", ".join(p["name"] for p in brain["people"]))


def cmd_set(args):
    brain = load(args.brain)
    if args.seat:
        brain["run"]["seat"] = args.seat
    if args.mail_pass:
        brain["run"]["mail_pass"] = args.mail_pass
    for k in ("owner", "implementer", "timezone", "state", "website"):
        v = getattr(args, k)
        if v:
            brain["team"][k] = v
    if args.today:
        brain["run"]["today"] = args.today
    for pair in args.file or []:
        k, _, v = pair.partition("=")
        brain["files"][k] = {"id": v, "written": today_of(brain)}
    write_json(args.brain, brain)
    print("Saved. Seat: %s. Mail pass: %s." % (brain["run"]["seat"], brain["run"]["mail_pass"]))


def cmd_init(args):
    if os.path.exists(args.out) and not args.force:
        die("%s already exists. A later run starts from it: use merge. (--force starts over.)" % args.out)
    brain = new_brain(args.team, args.owner, args.today or datetime.date.today().isoformat())
    rescore(brain)
    write_json(args.out, brain)
    print("Wrote %s: 9 pages, every line Missing. Next: merge one find file per source." % args.out)


def main():
    ap = argparse.ArgumentParser(description="The Brain File: tags, merge rules, question order, score and gate.")
    sub = ap.add_subparsers(dest="cmd")
    p = sub.add_parser("init"); p.add_argument("--team", required=True); p.add_argument("--out", required=True)
    p.add_argument("--owner"); p.add_argument("--today"); p.add_argument("--force", action="store_true"); p.set_defaults(fn=cmd_init)
    p = sub.add_parser("set"); p.add_argument("brain"); p.add_argument("--seat", choices=["owner", "implementer", "shared"])
    p.add_argument("--mail-pass", choices=["sent_to_team", "sent_and_inbox", "skipped"])
    for k in ("owner", "implementer", "timezone", "state", "website", "today"):
        p.add_argument("--" + k)
    p.add_argument("--file", action="append", help="name=DriveId, such as how_we_work=1AbC"); p.set_defaults(fn=cmd_set)
    p = sub.add_parser("merge"); p.add_argument("brain"); p.add_argument("find", nargs="+"); p.set_defaults(fn=cmd_merge)
    p = sub.add_parser("status"); p.add_argument("brain"); p.set_defaults(fn=lambda a: print_status(load(a.brain)))
    p = sub.add_parser("cards"); p.add_argument("brain"); p.add_argument("--json", action="store_true"); p.set_defaults(fn=cmd_cards)
    p = sub.add_parser("answer"); p.add_argument("brain"); p.add_argument("--id", required=True); p.add_argument("--pick")
    p.add_argument("--text"); p.add_argument("--by"); p.add_argument("--rules"); p.add_argument("--group", choices=["always", "only_when", "leave_out"])
    p.add_argument("--pages"); p.add_argument("--strike"); p.set_defaults(fn=cmd_answer)
    p = sub.add_parser("person"); p.add_argument("brain"); p.add_argument("--add"); p.add_argument("--remove"); p.add_argument("--name")
    p.add_argument("--role"); p.set_defaults(fn=cmd_person)
    p = sub.add_parser("sign"); p.add_argument("brain"); p.add_argument("--pages", required=True); p.add_argument("--by"); p.set_defaults(fn=cmd_sign)
    p = sub.add_parser("score"); p.add_argument("brain"); p.set_defaults(fn=cmd_score)
    p = sub.add_parser("history"); p.add_argument("brain"); p.set_defaults(fn=cmd_history)
    args = ap.parse_args()
    if not getattr(args, "fn", None):
        ap.print_help()
        sys.exit(2)
    sys.path.insert(0, HERE)
    args.fn(args)


if __name__ == "__main__":
    main()
