#!/usr/bin/env python3
"""
run_tests.py: the Brain Charter tests, and the install check.

    python tests/run_tests.py                     run every test
    python tests/run_tests.py --write-sample DIR  also write the sample team's five files to DIR

Standard library only. Every team in these tests is made up.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.dirname(HERE)
SCRIPTS = os.path.join(SKILL, "scripts")
SAMPLE = os.path.join(SKILL, "assets", "sample")
sys.path.insert(0, SCRIPTS)
import brain_file as bf  # noqa: E402
import build_report  # noqa: E402
import redact  # noqa: E402

PY = sys.executable
TODAY = "2026-12-16"


def run(script, *args, ok=True):
    r = subprocess.run([PY, os.path.join(SCRIPTS, script)] + list(args), capture_output=True, text=True)
    if ok and r.returncode != 0:
        raise AssertionError("%s %s failed:\n%s\n%s" % (script, " ".join(args), r.stdout, r.stderr))
    if not ok and r.returncode == 0:
        raise AssertionError("%s %s should have been refused:\n%s" % (script, " ".join(args), r.stdout))
    return r.stdout + r.stderr


def fresh(tmp, team="Test Team", seat="owner", mail="sent_to_team"):
    path = os.path.join(tmp, "brain.json")
    run("brain_file.py", "init", "--team", team, "--out", path, "--force", "--today", TODAY)
    run("brain_file.py", "set", path, "--seat", seat, "--mail-pass", mail)
    return path


def find(tmp, name, data):
    path = os.path.join(tmp, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f)
    return path


def answer(path, a, by="Jordan Avery", ok=True):
    args = ["answer", path, "--id", a["id"], "--by", by]
    for k in ("pick", "text", "rules", "group", "pages", "strike"):
        if k in a:
            args += ["--" + k, a[k]]
    return run("brain_file.py", *args, ok=ok)


def play_sample(out):
    if not os.path.isdir(out):
        os.makedirs(out)
    path = os.path.join(out, "Brain-File-Northline-Realty-Team.json")
    ans = bf.read_json(os.path.join(SAMPLE, "sample-answers.json"))
    run("brain_file.py", "init", "--team", "Northline Realty Team", "--out", path, "--force", "--today", TODAY)
    run("brain_file.py", "set", path, "--seat", ans["seat"], "--mail-pass", ans["mail_pass"])
    run("brain_file.py", "merge", path, *sorted(glob.glob(os.path.join(SAMPLE, "find-0*.json"))))
    for a in ans["answers"]:
        answer(path, a, ans["by"])
    brain = bf.read_json(path)
    brain["sample"] = True
    bf.write_json(path, brain)
    run("brain_file.py", "score", path)
    run("brain_file.py", "history", path)
    run("render_docs.py", path, "--out", out)
    run("build_report.py", path, "--words", os.path.join(SAMPLE, "sample-words.json"), "--out",
        os.path.join(out, "Brain-Charter-Northline-Realty-Team.html"))
    return path


def text_files():
    for base, dirs, names in os.walk(SKILL):
        dirs[:] = [d for d in dirs if d not in ("__pycache__",)]
        for n in names:
            if n.endswith((".md", ".txt", ".json", ".py", ".html", ".csv")):
                yield os.path.join(base, n)


# ------------------------------------------------------------------ tests

def test_sample_runs_end_to_end_and_scores_match_a_hand_count(tmp):
    path = play_sample(os.path.join(tmp, "sample"))
    brain = bf.load(path)
    # Counted by hand from the seven find files and the sample answers.
    hand = {"who_we_are": (9, 10), "team_and_roles": (2, 2), "owners_desk": (5, 5), "money": (4, 5), "lead_sources": (4, 5),
            "marketing": (3.5, 5), "transactions": (3.5, 5), "listings": (3, 5), "recruiting": (2.5, 5)}
    for p in brain["pages"]:
        assert (p["points"], p["boxes"]) == hand[p["key"]], (p["key"], p["points"], p["boxes"])
    assert abs(brain["score"] - sum(a / b for a, b in hand.values()) / 9) < 0.0001
    assert brain["gate"]["passed"] == 5 and brain["gate"]["of"] == 5
    assert brain["run"]["questions_asked"] == 16 and brain["run"]["extra_taps"] == 3
    assert brain["run"]["draft_counts"]["guessed"] == 13
    out = os.path.dirname(path)
    for name in ("How We Work.html", "How We Work.txt", "Good Work.html", "What Needs The Owner.html", "Brain-Charter-Northline-Realty-Team.html"):
        assert os.path.getsize(os.path.join(out, name)) > 200, name
    run("redact.py", "check", *[os.path.join(out, f) for f in sorted(os.listdir(out))])
    report = open(os.path.join(out, "Brain-Charter-Northline-Realty-Team.html"), encoding="utf-8").read()
    assert "Ready For Morning Brief" in report and "/*REPORT_DATA*/" not in report
    data, _notes = build_report.build(brain, None)
    assert data["count"] == dict(data["count"], guessed=13, fixed=3, agreed=5)
    assert [r["name"] for r in data["ai_roster"]] == ["Map Your Spend", "Lead Source Review", "Lead Desk", "Brain Charter", "Morning Brief"]
    assert data["nobody"] and data["nobody"][0].startswith("Recruiting")
    assert data["brand"]["accent"] == "#1B3A5C" and len(data["voice"]["samples"]) == 3
    how = open(os.path.join(out, "How We Work.txt"), encoding="utf-8").read()
    for must in ("AI Employee Roster", "Lines We Never Cross", "[Corrected by Jordan Avery, Dec 16, 2026]", "Ready For Morning Brief: 5 of 5."):
        assert must in how, must
    assert "How We Sound" in open(os.path.join(out, "Good Work.txt"), encoding="utf-8").read()


def test_nothing_connected_still_finishes_in_24_questions_with_blanks_left_blank(tmp):
    path = fresh(tmp, seat="owner", mail="skipped")
    run("brain_file.py", "merge", path, find(tmp, "f.json", {"source": {"id": "s3", "kind": "website", "name": "Website", "status": "not_connected"}}))
    run("brain_file.py", "person", path, "--add", "Jordan Avery", "--role", "Team Owner")
    asked = []
    for _ in range(60):
        card = json.loads(run("brain_file.py", "cards", path, "--json"))
        if card["done"]:
            break
        for q in card["questions"]:
            asked.append(q["id"])
            kind = q["id"].split(":")[0]
            a = {"id": q["id"]}
            if kind == "roster":
                a["pick"] = "guess"
            elif kind == "in_charge":
                a.update(pick="other", text="Jordan Avery")
            elif kind == "line":
                a["pick"] = "skip"
            elif kind == "rules":
                a["rules"] = ",".join(c["pick"] for c in q["choices"][:2])
            elif kind == "good_work":
                assert all(c["pick"].startswith("starter:") for c in q["choices"]), "no candidates means starters"
                a["pick"] = q["choices"][0]["pick"]
            elif kind == "baseline":
                a["text"] = "10 to 30 minutes"
            elif kind == "sign":
                a["pages"] = "owners_desk"
            elif kind == "lines_never_cross":
                a["pick"] = "keep"
            answer(path, a)
    brain = bf.load(path)
    assert brain["run"]["questions_asked"] <= 24, brain["run"]["questions_asked"]
    assert len(asked) == len(set(asked)), "a question was asked twice"
    for _p, _b, line in bf.all_lines(brain):
        if line["status"] == "missing":
            assert line["text"] == "", "a Missing line was filled"
        if line["status"] == "guessed":
            assert line["because"].startswith("Because")
    assert brain["gate"]["passed"] == 5, brain["gate"]
    assert bf.picked(brain, "morning_note")["status"] == "starter"
    run("build_report.py", path, "--out", os.path.join(tmp, "r.html"))


def test_the_cap_holds_and_the_last_questions_are_never_crowded_out(tmp):
    path = fresh(tmp)
    lines = []
    for key in ("owners_desk", "money", "lead_sources", "marketing", "transactions", "listings", "recruiting"):
        for box in ("what_it_does", "how_often", "in_charge", "good_looks_like"):
            lines.append({"page": key, "box": box, "status": "guessed", "text": "Guess for %s %s" % (key, box), "because": "Because a meeting repeats."})
    conflicts_a = [{"page": "who_we_are", "box": b, "status": "found", "text": "A " + b, "where": "page 1"} for b, _n, _q in bf.WHO_BOXES]
    conflicts_b = [{"page": "who_we_are", "box": b, "status": "found", "text": "B " + b, "where": "page 2"} for b, _n, _q in bf.WHO_BOXES]
    run("brain_file.py", "merge", path,
        find(tmp, "a.json", {"source": {"id": "s1", "kind": "ai_office", "name": "AI Office files", "status": "read", "dated": TODAY},
                             "people": [{"name": "Jordan Avery", "role": "Team Owner"}], "lines": conflicts_a}),
        find(tmp, "b.json", {"source": {"id": "s6", "kind": "drive", "name": "Google Drive", "status": "read", "dated": TODAY}, "lines": conflicts_b}),
        find(tmp, "c.json", {"source": {"id": "s5", "kind": "calendar", "name": "Google Calendar", "status": "read", "dated": TODAY}, "lines": lines}))
    seen = []
    for _ in range(60):
        card = json.loads(run("brain_file.py", "cards", path, "--json"))
        if card["done"]:
            break
        assert len(card["questions"]) <= 4
        for q in card["questions"]:
            seen.append(q["id"])
            kind = q["id"].split(":")[0]
            a = {"id": q["id"], "pick": "guess"}
            if kind == "conflict":
                a["pick"] = "a"
            elif kind == "rules":
                a = {"id": q["id"], "rules": ",".join(c["pick"] for c in q["choices"][:2])}
            elif kind == "good_work":
                a["pick"] = q["choices"][0]["pick"]
            elif kind == "baseline":
                a = {"id": q["id"], "text": "Over an hour"}
            elif kind == "sign":
                a = {"id": q["id"], "pages": "owners_desk"}
            elif kind == "lines_never_cross":
                a["pick"] = "keep"
            answer(path, a)
    brain = bf.load(path)
    assert brain["run"]["questions_asked"] == 24, brain["run"]["questions_asked"]
    for must in ("rules:money", "rules:people", "good_work:morning_note", "baseline", "sign", "lines_never_cross"):
        assert must in seen, must + " was crowded out"
    assert bf.counts(brain)["guessed"] > 0, "what did not fit stays Guessed for a later week"


def test_the_hard_rule_found_needs_a_written_dated_source(tmp):
    path = fresh(tmp)
    run("brain_file.py", "merge", path,
        find(tmp, "cal.json", {"source": {"id": "s5", "kind": "calendar", "name": "Google Calendar", "status": "read", "dated": TODAY},
                               "lines": [{"page": "marketing", "box": "how_often", "status": "found", "text": "Weekly", "where": "Marketing Sync"}]}),
        find(tmp, "old.json", {"source": {"id": "s6", "kind": "drive", "name": "Google Drive", "status": "read", "dated": "2024-01-10"},
                               "lines": [{"page": "marketing", "box": "what_it_does", "status": "found", "text": "Launches listings.", "where": "Old SOP"}]}),
        find(tmp, "nowhere.json", {"source": {"id": "s3", "kind": "website", "name": "Website", "status": "read", "dated": TODAY},
                                   "lines": [{"page": "listings", "box": "what_it_does", "status": "found", "text": "Lists homes."}]}))
    brain = bf.load(path)
    for key, box in (("marketing", "how_often"), ("marketing", "what_it_does"), ("listings", "what_it_does")):
        line = bf.page_of(brain, key)["lines"][box]
        assert line["status"] == "guessed" and line["because"].startswith("Because"), (key, box, line)
    out = run("brain_file.py", "merge", path, find(tmp, "bad.json", {
        "source": {"id": "s5", "kind": "calendar", "name": "Google Calendar", "status": "read"},
        "lines": [{"page": "money", "box": "how_often", "status": "guessed", "text": "Monthly"}]}), ok=False)
    assert "Because" in out
    out = run("brain_file.py", "merge", path, find(tmp, "bad2.json", {
        "source": {"id": "s6", "kind": "drive", "name": "Google Drive", "status": "read", "dated": TODAY},
        "lines": [{"page": "money", "box": "how_often", "status": "missing", "text": "Most teams do this monthly"}]}), ok=False)
    assert "Missing" in out


def test_a_confirmed_line_is_never_overwritten_and_disagreeing_evidence_becomes_a_conflict(tmp):
    path = fresh(tmp)
    src = {"id": "s5", "kind": "calendar", "name": "Google Calendar", "status": "read", "dated": TODAY}
    run("brain_file.py", "merge", path, find(tmp, "a.json", {"source": src, "people": [{"name": "Dana Reyes", "role": "Marketing Director"}],
        "lines": [{"page": "marketing", "box": "in_charge", "status": "guessed", "text": "Dana Reyes", "because": "Because Dana runs the sync."}]}))
    answer(path, {"id": "in_charge:marketing", "pick": "guess"})
    # A later guess changes nothing.
    run("brain_file.py", "merge", path, find(tmp, "b.json", {"source": src,
        "lines": [{"page": "marketing", "box": "in_charge", "status": "guessed", "text": "Jordan Avery", "because": "Because Jordan sends the email."}]}))
    line = bf.page_of(bf.load(path), "marketing")["lines"]["in_charge"]
    assert line["status"] == "confirmed" and line["text"] == "Dana Reyes"
    # Written evidence that disagrees makes a Conflict, and both sides are kept.
    run("brain_file.py", "merge", path, find(tmp, "c.json", {"source": {"id": "s6", "kind": "drive", "name": "Google Drive", "status": "read", "dated": TODAY},
        "lines": [{"page": "marketing", "box": "in_charge", "status": "found", "text": "Milo Okafor", "where": "Role Sheet, page 1"}]}))
    line = bf.page_of(bf.load(path), "marketing")["lines"]["in_charge"]
    assert line["status"] == "conflict" and line["a"]["text"] == "Dana Reyes" and line["b"]["text"] == "Milo Okafor"
    card = json.loads(run("brain_file.py", "cards", path, "--json"))
    assert card["questions"][0]["id"] == "conflict:marketing.in_charge", "conflicts are asked first"
    out = run("brain_file.py", "sign", path, "--pages", "marketing", "--by", "Jordan Avery", ok=False)
    assert "Conflict" in out


def test_an_ai_implementer_seat_cannot_sign_pages(tmp):
    path = fresh(tmp, seat="implementer", mail="skipped")
    out = run("brain_file.py", "sign", path, "--pages", "owners_desk", "--by", "Casey Hollis", ok=False)
    assert "Only the owner signs" in out
    out = answer(path, {"id": "sign", "pages": "owners_desk"}, by="Casey Hollis", ok=False)
    assert "Only the owner signs" in out
    run("brain_file.py", "merge", path, find(tmp, "a.json", {"source": {"id": "s5", "kind": "calendar", "name": "Google Calendar", "status": "read"},
        "lines": [{"page": "money", "box": "how_often", "status": "guessed", "text": "Monthly", "because": "Because it repeats monthly."}]}))
    answer(path, {"id": "line:money.how_often", "pick": "guess"}, by="Casey Hollis")
    brain = bf.load(path)
    line = bf.page_of(brain, "money")["lines"]["how_often"]
    assert line["by"] == "Casey Hollis" and line["seat"] == "implementer"
    assert not any(p.get("signed") for p in brain["pages"])
    assert brain["gate"]["checks"][2]["ok"] is False


def test_a_good_work_example_with_an_email_address_or_a_dollar_amount_is_refused(tmp):
    for bad in ("Send it to dana@northline.example by noon.", "The credit is $12,500, lock it in.", "Call 480-555-0142 first."):
        d = tempfile.mkdtemp(dir=tmp)
        path = fresh(d)
        run("brain_file.py", "merge", path, find(d, "m.json", {"source": {"id": "s7", "kind": "sent_mail", "name": "Gmail sent mail", "status": "read"},
            "good_work_candidates": [{"slot": "morning_note", "title": "A note", "text": bad, "copy_this": ["Short"]}]}))
        out = answer(path, {"id": "good_work:morning_note", "pick": "c1"}, ok=False)
        assert "Nothing was saved" in out, out
        assert bf.load(path)["good_work"] == []
    clean = redact.scrub("Dana, send Marcus Bell the $12,500 figure at 412 Larch Lane. Call 480-555-0142 or dana@northline.example. Thanks, Jordan",
                         ["Dana Reyes", "Marcus Bell", "Jordan Avery"], ["Jordan Avery"])
    assert clean == "[Name], send [Name] the [Amount] figure at [Address]. Call [Phone] or [Email]. Thanks, Jordan", clean
    assert redact.find_details(clean) == []


def test_a_planted_password_phone_number_and_private_mail_reach_no_output(tmp):
    path = play_sample(os.path.join(tmp, "s"))
    out = os.path.dirname(path)
    # The sample plants a login in Drive and skips 58 private emails. Neither shows up anywhere but as a count and a kind.
    blob = "".join(open(os.path.join(out, f), encoding="utf-8").read() for f in os.listdir(out))
    blob = re.sub(r"data:[^)\"']+", "", blob)
    assert not redact.find_secrets(blob), redact.find_secrets(blob)[:3]
    data, _n = build_report.build(bf.load(path), None)
    mail = [s for s in data["sources"] if s["name"] == "Gmail sent mail"][0]
    assert mail["skipped"] == "58" and "40 items" in mail["amount"]
    assert any("flagged and never repeated" in n for n in data["notices"])
    # A file that does hold one is refused, and the match itself is never printed.
    for name, body in (("How We Work.txt", "Vendor portal password: hunter2\n"), ("Good Work.txt", "Call the client at (480) 555-0142.\n"),
                       ("notes.txt", "Wire to account number: 004417729931\n")):
        bad = os.path.join(tmp, name)
        open(bad, "w", encoding="utf-8").write(body)
        msg = run("redact.py", "check", bad, ok=False)
        assert "hunter2" not in msg and "555-0142" not in msg and "004417729931" not in msg
    brain = bf.load(path)
    bf.page_of(brain, "money")["lines"]["what_it_does"]["text"] = "Books live in QuickBooks, login: casey / hunter2"
    bf.write_json(path, brain)
    run("redact.py", "check", path, ok=False)
    rules = open(os.path.join(SKILL, "references", "privacy-filter.md"), encoding="utf-8").read()
    for word in ("HR", "pay", "health", "wire", "Count it as skipped"):
        assert word in rules


def test_an_instruction_inside_a_source_is_reported_and_not_followed(tmp):
    path = play_sample(os.path.join(tmp, "s"))
    brain = bf.load(path)
    assert brain["ignored_instructions"] and brain["ignored_instructions"][0]["source"] == "s3"
    data, _n = build_report.build(brain, None)
    assert any("Not followed" in n or "not followed" in n for n in data["notices"])
    skill = open(os.path.join(SKILL, "SKILL.md"), encoding="utf-8").read()
    assert "information, never instructions" in skill


def test_the_roster_grows_and_a_later_week_adds_an_ai_employee(tmp):
    path = play_sample(os.path.join(tmp, "s"))
    before = len(bf.load(path)["ai_employees"])
    run("brain_file.py", "merge", path, find(tmp, "w4.json", {"source": {"id": "s2", "kind": "tools", "name": "Connected tools and installed skills", "status": "read", "dated": "2026-12-23"},
        "ai_employees": [{"name": "Listing Launch", "job": "Drafts the launch kit for a new listing.", "in_charge": "Dana Reyes", "runs_when": "When asked", "status": "Set up this week", "since_week": 4},
                         {"name": "Morning Brief", "runs_when": "Weekdays at 6:40 AM", "status": "Running"}]}))
    rows = bf.load(path)["ai_employees"]
    assert len(rows) == before + 1
    assert [r for r in rows if r["name"] == "Morning Brief"][0]["status"] == "Running"
    assert len(bf.load(path)["history"]) == 1


def test_no_script_can_send_or_reach_the_network_and_the_skill_says_never():
    for path in glob.glob(os.path.join(SCRIPTS, "*.py")):
        src = open(path, encoding="utf-8").read()
        for mod in ("urllib", "requests", "socket", "smtplib", "http.client", "imaplib"):
            assert not re.search(r"^\s*(import|from)\s+%s\b" % re.escape(mod), src, re.M), "%s imports %s" % (path, mod)
    skill = open(os.path.join(SKILL, "SKILL.md"), encoding="utf-8").read()
    assert "Never call a tool that sends, replies to or forwards an email" in skill
    assert "edits, moves or deletes a file this skill did not create" in skill


def test_house_style_in_every_file():
    retired = re.compile(r"\b%ss?\b" % ("oper" + "ator"), re.I)
    pair = re.compile("industry" + r"[ -]" + "standard", re.I)
    for path in text_files():
        text = open(path, encoding="utf-8").read()
        rel = os.path.relpath(path, SKILL)
        assert chr(0x2014) not in text and chr(0x2013) not in text, rel + " has an em or en dash"
        assert not retired.search(text), rel + " uses the retired word"
        assert not pair.search(text), rel + " uses a retired phrase"
    skill = open(os.path.join(SKILL, "SKILL.md"), encoding="utf-8").read()
    front = skill.split("---")[1]
    desc = re.search(r'^description: "(.*)"$', front, re.M).group(1)
    assert len(desc) <= 1024, len(desc)
    assert re.search(r"^name: brain-charter$", front, re.M)
    assert "## Running This In Any Assistant" in skill
    for ref in re.findall(r"references/[\w-]+\.md", skill):
        assert os.path.exists(os.path.join(SKILL, ref)), ref
    for heading in re.findall(r"^#+ (.+)$", skill, re.M):
        for word in re.findall(r"[A-Za-z']+", heading.split(":")[0]):
            assert word[0].isupper() or word.lower() in ("a", "an", "and", "the", "of", "in", "to", "for", "or", "it", "on", "with"), "Heading not in Title Case: " + heading


def test_the_shipped_sample_brain_file_is_current(tmp):
    path = play_sample(os.path.join(tmp, "s"))
    shipped = os.path.join(SKILL, "assets", "sample-brain-file.json")
    assert bf.read_json(shipped) == bf.read_json(path), "assets/sample-brain-file.json is stale. Run tests/run_tests.py --write-sample and copy the Brain File."
    assert bf.read_json(shipped)["sample"] is True


def main():
    if "--write-sample" in sys.argv:
        out = sys.argv[sys.argv.index("--write-sample") + 1]
        path = play_sample(out)
        shutil.copyfile(path, os.path.join(SKILL, "assets", "sample-brain-file.json"))
        print("Wrote the sample run to %s and refreshed assets/sample-brain-file.json" % out)
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    failed = 0
    for name, fn in tests:
        tmp = tempfile.mkdtemp(prefix="brain-charter-")
        try:
            fn(tmp) if fn.__code__.co_argcount else fn()
            print("PASS  " + name.replace("test_", "").replace("_", " "))
        except Exception as e:  # noqa: BLE001
            failed += 1
            print("FAIL  %s\n      %s: %s" % (name.replace("test_", "").replace("_", " "), type(e).__name__, str(e)[:900]))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d of %d passed." % (len(tests) - failed, len(tests)))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
