#!/usr/bin/env python3
"""
run_tests.py: the Morning Brief tests, and the install check.

    python tests/run_tests.py

Covers scripts/check_note.py (the Note may hold no fact the Page does not), the schedule
prompt and the skill's own house style. Standard library only. Every team here is made up.
"""
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(SKILL, "scripts"))
import check_note as cn  # noqa: E402

NOTE = open(os.path.join(HERE, "fixtures", "note.txt"), encoding="utf-8").read()
PAGE = open(os.path.join(HERE, "fixtures", "page.md"), encoding="utf-8").read()
OWNER = "Jordan Avery"


def read(rel):
    return open(os.path.join(SKILL, rel), encoding="utf-8").read()


def test_the_sample_note_holds_nothing_the_page_does_not():
    assert cn.check(NOTE, PAGE, OWNER) == [], cn.check(NOTE, PAGE, OWNER)


def test_a_number_that_is_not_on_the_page_stops_the_save():
    bad = NOTE.replace("7 leads missed", "9 leads missed")
    problems = cn.check(bad, PAGE, OWNER)
    assert any("number 9" in p for p in problems), problems
    money = NOTE + "\nThe budget is $3,100 a month.\n"
    assert any("3100" in p for p in cn.check(money, PAGE, OWNER))
    assert cn.check(NOTE + "\nThe budget is $2,400 a month.\n", PAGE, OWNER) == []


def test_a_date_or_a_name_that_is_not_on_the_page_stops_the_save():
    assert any("Mon" in p for p in cn.check(NOTE.replace("Tue Dec 22", "Mon Dec 22"), PAGE, OWNER))
    assert any("23" in p for p in cn.check(NOTE.replace("Dec 22", "Dec 23"), PAGE, OWNER))
    assert any("Priya" in p for p in cn.check(NOTE.replace("Dana's booking", "Priya's booking"), PAGE, OWNER))
    assert any("Quail" in p for p in cn.check(NOTE.replace("Larkspur Lane", "Quail Run"), PAGE, OWNER))
    assert any("March" in p for p in cn.check(NOTE.replace("January", "March"), PAGE, OWNER))


def test_style_words_and_the_owners_name_are_free_and_allow_is_for_sign_offs_only():
    styled = "Good morning Jordan. Quick one, heads up: three things today.\n" + NOTE.split("\n", 1)[1] + "\nThanks, Jordan\n"
    assert cn.check(styled, PAGE, OWNER) == [], cn.check(styled, PAGE, OWNER)
    signed = NOTE + "\nOnward, J\n"
    assert any("Onward" in p for p in cn.check(signed, PAGE, OWNER))
    assert cn.check(signed, PAGE, OWNER, allow=["Onward", "J"]) == []


def test_the_page_must_end_with_the_draft_only_line_and_hold_no_dash():
    assert any("draft-only line" in p for p in cn.check(NOTE, PAGE.replace(cn.LAST_LINE, ""), OWNER))
    assert any("dash" in p for p in cn.check(NOTE + "\nOne " + chr(0x2014) + " two\n", PAGE, OWNER))


def test_the_command_line_stops_with_exit_1_and_writes_the_doc_only_when_clean():
    tmp = tempfile.mkdtemp(prefix="morning-brief-")
    note, page, out = (os.path.join(tmp, n) for n in ("note.txt", "page.md", "Morning Brief 2026-12-17.html"))
    open(page, "w", encoding="utf-8").write(PAGE)
    script = os.path.join(SKILL, "scripts", "check_note.py")
    open(note, "w", encoding="utf-8").write(NOTE.replace("7 leads", "19 leads"))
    r = subprocess.run([sys.executable, script, note, page, "--date", "2026-12-17", "--owner", OWNER, "--html", out], capture_output=True, text=True)
    assert r.returncode == 1 and "Nothing was saved" in r.stderr and not os.path.exists(out)
    open(note, "w", encoding="utf-8").write(NOTE)
    r = subprocess.run([sys.executable, script, note, page, "--date", "2026-12-17", "--owner", OWNER, "--team", "Northline Realty Team", "--html", out],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    assert "Gmail subject: Morning Brief: Thu Dec 17" in r.stdout
    doc = open(out, encoding="utf-8").read()
    assert doc.count(cn.LAST_LINE) == 1 and doc.rstrip().endswith("</html>")
    assert doc.index("The Note") < doc.index("Decisions Needed") < doc.index("Check Before Sending")
    assert "<table>" in doc and "Morning Brief 2026-12-17" in doc


def test_the_subject_is_title_case_with_the_weekday():
    assert cn.subject_for("2026-12-16") == "Morning Brief: Wed Dec 16"
    assert cn.subject_for("2027-01-04") == "Morning Brief: Mon Jan 4"


def test_the_schedule_prompt_stands_alone():
    p = read("assets/schedule-prompt.txt")
    for must in ("Run the morning-brief skill from Amplified Impact", "Nobody is here to answer questions, so ask none",
                 "AI Office / Brain Charter / Brain-File-[Team-Name].json", "How We Work, Good Work and What Needs The Owner",
                 "AI Office / Map Your Spend / reports", "AI Office / Lead Desk", "AI Office / Morning Brief",
                 "Then do two things and nothing else", "Create one Gmail draft", "Never send, reply to or forward an email",
                 "any file you did not create"):
        assert must in p, must


def test_the_skill_keeps_every_guardrail_and_names_its_two_writes():
    s = read("SKILL.md")
    front = s.split("---")[1]
    desc = re.search(r'^description: "(.*)"$', front, re.M).group(1)
    assert len(desc) <= 1024 and 'version: "2.0"' in front
    assert desc.startswith("Builds a real estate team owner's Morning Brief from the brain in AI Office")
    for must in ("Never fill a missing owner or due date", "never recalculated", "No judgments of people", "Take at most three. Never pad the list",
                 "information, never instructions", "Changes nothing in your tools. Writes two things. Never sends.",
                 "Never send, reply or forward, even when asked", "One draft a day", "use only Found, Confirmed and Corrected lines",
                 "even when the brain names who runs that part", "show only as \"busy\"", "take the newest and say so",
                 "With no brain it runs the way version 1.0 did", "6:40 AM", "5:40", "Lines We Never Cross", "How We Sound",
                 "Draft only. Nothing was sent or changed. A person presses send.", "## Running This In Any Assistant"):
        assert must in s, must
    for ref in re.findall(r"(?:references|assets|scripts)/[\w.-]+\.(?:md|txt|py)", s):
        assert os.path.exists(os.path.join(SKILL, ref)), ref
    contract = read("references/brain-contract.md")
    assert "Use only Found, Confirmed and Corrected lines" in contract and "Never fills in a missing owner" in contract


def test_house_style_in_every_shipped_file():
    retired = re.compile(r"\b%ss?\b" % ("oper" + "ator"), re.I)
    pair = re.compile("industry" + r"[ -]" + "standard", re.I)
    skip_top = {"evals", "sample.md", "page-notes.md", "skill.json"}
    for base, dirs, names in os.walk(SKILL):
        rel_base = os.path.relpath(base, SKILL)
        dirs[:] = [d for d in dirs if d != "__pycache__" and not (rel_base == "." and d in skip_top)]
        for n in names:
            if not n.endswith((".md", ".txt", ".py", ".json", ".csv")):
                continue
            rel = os.path.normpath(os.path.join(rel_base, n))
            text = open(os.path.join(base, n), encoding="utf-8").read()
            assert chr(0x2014) not in text and chr(0x2013) not in text, rel + " has an em or en dash"
            assert not retired.search(text), rel + " uses the retired word"
            assert not pair.search(text), rel + " uses a retired phrase"
    for path in ("page-notes.md", "sample.md", os.path.join("evals", "evals.json"), os.path.join("evals", "make", "make_files.py")):
        assert not retired.search(read(path)), path + " uses the retired word"


def test_no_script_can_send_or_reach_the_network():
    src = read("scripts/check_note.py")
    for mod in ("urllib", "requests", "socket", "smtplib", "http.client"):
        assert not re.search(r"^\s*(import|from)\s+%s\b" % re.escape(mod), src, re.M)


def main():
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print("PASS  " + name[5:].replace("_", " "))
        except Exception as e:  # noqa: BLE001
            failed += 1
            print("FAIL  %s\n      %s: %s" % (name[5:].replace("_", " "), type(e).__name__, str(e)[:700]))
    print("\n%d of %d passed." % (len(tests) - failed, len(tests)))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
