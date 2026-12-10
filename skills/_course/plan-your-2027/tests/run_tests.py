#!/usr/bin/env python3
"""
Plan Your 2027 tests. Runs the scripts on small made-up numbers and on the sample team.

    python tests/run_tests.py

Standard library only. Exits 1 when any test fails.
"""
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
import plan as P  # noqa: E402

TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


def check(ok, msg):
    if not ok:
        raise AssertionError(msg)


def run(script, *args, ok=True):
    r = subprocess.run([sys.executable, os.path.join(SCRIPTS, script)] + [str(a) for a in args], capture_output=True, text=True)
    if ok and r.returncode != 0:
        raise AssertionError("%s failed:\n%s\n%s" % (script, r.stdout, r.stderr))
    if not ok and r.returncode == 0:
        raise AssertionError("%s should have stopped but did not:\n%s" % (script, r.stdout))
    return r.stdout + r.stderr


def read(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f)


def facts(sources, door="report", **base):
    o = {"door": door, "from": "test"}
    b = {"closings": 100, "gci": 1000000, "agents": 10}
    b.update(base)
    b.setdefault("avg_gci_per_deal", b["gci"] / b["closings"])
    return {"team": {"name": "Test Team", "sample": True, "period": "2026"}, "baseline": b,
            "sources": [dict({"bucket": "", "leads": None, "spend": None, "paid_at_close": False, "kept": None, "roi": None,
                              "verdict": "", "band": "", "origin": o}, **s) for s in sources],
            "origins": {k: o for k in b}}


def by(plan, key):
    return next(c for c in plan["checks"] if c["key"] == key)


def src(plan, name):
    return next(s for s in plan["numbers"]["sources"] if s["name"] == name)


@test
def goal_to_closings(folder):
    """1. A GCI goal becomes closings, rounded up, and grow sources share what is left"""
    f = facts([{"name": "Sphere", "closings": 60}, {"name": "Ads", "closings": 30, "leads": 3000, "spend": 60000}, {"name": "Signs", "closings": 10}])
    p = P.build(f, {"goal": {"type": "gci", "value": 1255000}, "sources": [{"name": "Sphere", "decision": "grow"}, {"name": "Ads", "decision": "grow"}]})
    n = p["numbers"]
    check(n["closings_goal"] == 126, "1,255,000 at 10,000 a deal is 125.5, so 126 closings. Got %s" % n["closings_goal"])
    check(n["closings_planned"] == 126, "the sources should add to the goal")
    check(src(p, "Signs")["closings_2027"] == 10, "a source left out is kept")
    check(src(p, "Sphere")["closings_2027"] + src(p, "Ads")["closings_2027"] == 116, "grow sources share the rest")
    check(src(p, "Sphere")["closings_2027"] == 77 and src(p, "Ads")["closings_2027"] == 39, "shared in proportion to 2026 closings, whole numbers")
    check(by(p, "closings")["status"] == "on", "closings add up")
    print("  $1,255,000 takes 126 closings. Sphere 77, Ads 39, Signs 10.")


@test
def leads_and_spend(folder):
    """2. Closings become leads at the source's own conversion, and spend at its own cost per lead"""
    f = facts([{"name": "Ads", "closings": 30, "leads": 3000, "spend": 60000}, {"name": "Sphere", "closings": 70}], advertising=60000)
    p = P.build(f, {"goal": {"type": "closings", "value": 115}, "sources": [{"name": "Ads", "decision": "grow"}]})
    s = src(p, "Ads")
    check(s["closings_2027"] == 45, "Ads takes the 15 new closings")
    check(s["leads_2027"] == 4500, "45 closings at 1 in 100 is 4,500 leads. Got %s" % s["leads_2027"])
    check(s["spend_2027"] == 90000, "4,500 leads at $20 is $90,000. Got %s" % s["spend_2027"])
    check(p["numbers"]["advertising_2027"] == 90000, "advertising follows the source")
    check(p["numbers"]["gci_goal"] == 1150000, "a closings goal becomes GCI at the average")
    print("  45 closings from Ads takes 4,500 leads and $90,000.")


@test
def three_times_the_leads(folder):
    """3. A goal that needs 3x the leads is flagged off, and 2x is a watch"""
    f = facts([{"name": "Ads", "closings": 20, "leads": 2000, "spend": 40000}, {"name": "Sphere", "closings": 80}])
    p = P.build(f, {"goal": {"type": "closings", "value": 140}, "sources": [{"name": "Ads", "decision": "grow"}]})
    check(src(p, "Ads")["status"] == "off" and "3.0x" in src(p, "Ads")["flag"], "60 closings from 20 is 3.0x the leads: %s" % src(p, "Ads"))
    check(by(p, "leads")["status"] == "off", "the lead volume check is off")
    check(any(r["key"] == "source:Ads" for r in p["risks_ranked"][:3]), "it is a top risk")
    p2 = P.build(f, {"goal": {"type": "closings", "value": 120}, "sources": [{"name": "Ads", "decision": "grow"}]})
    check(src(p2, "Ads")["status"] == "hold", "40 closings from 20 is 2.0x: a watch")
    print("  3.0x the leads is off. 2.0x is a watch.")


@test
def no_track_record(folder):
    """4. A new source has no track record, and a cut source drops to zero"""
    f = facts([{"name": "Sphere", "closings": 80}, {"name": "Ads", "closings": 20, "leads": 2000, "spend": 40000}], advertising=40000)
    p = P.build(f, {"goal": {"type": "closings", "value": 110}, "sources": [{"name": "Ads", "decision": "cut"}],
                    "new_sources": [{"name": "Mailers", "closings": 30, "leads": 900, "spend": 27000}]})
    check(src(p, "Ads")["closings_2027"] == 0 and src(p, "Ads")["spend_2027"] == 0, "a cut source has no closings and no spend")
    check(src(p, "Mailers")["flag"] == "No Track Record", "a new source is flagged")
    check(by(p, "track")["status"] == "off", "30 of 110 closings untested is over a quarter")
    check(p["numbers"]["advertising_2027"] == 27000, "advertising is the new source only")
    print("  Mailers: no track record. 30 of 110 closings rest on it.")


@test
def gap_with_no_source(folder):
    """5. Closings with no source show as a gap, never spread silently"""
    f = facts([{"name": "Sphere", "closings": 100}])
    p = P.build(f, {"goal": {"type": "closings", "value": 130}})
    check(p["numbers"]["closings_planned"] == 100 and p["numbers"]["unassigned"] == 30, "30 closings have no source")
    check(by(p, "closings")["status"] == "off", "the gap check says so")
    check(p["report"]["headline"][0] == "The 2027 plan does not add up yet.", "and so does the default headline")
    print("  130 needed, 100 planned: 30 closings have no source.")


@test
def budget_and_take_home(folder):
    """6. The budget follows the plan, and a short take-home is turned into closings"""
    f = facts([{"name": "Sphere", "closings": 100, "kept": 500000}], company_dollar=500000, advertising=50000, people=100000, other=50000, leader_commission=100000)
    a = {"goal": {"type": "closings", "value": 120}, "sources": [{"name": "Sphere", "decision": "grow"}],
         "costs": [{"line": "people", "decision": "cut", "change": -20000}], "owner_take_home": 600000}
    p = P.build(f, a)
    n = p["numbers"]
    check(n["company_dollar_2027"] == 600000, "120 closings at $5,000 kept each")
    check(n["people_2027"] == 80000, "the cut comes off staffing")
    check(n["noi_2026"] == 300000 and n["noi_2027"] == 420000, "600,000 less 50,000, 80,000 and 50,000 is 420,000. Got %s" % n["noi_2027"])
    check(n["take_home_2027"] == 520000, "plus the leader's 100,000")
    t = by(p, "takehome")
    check(t["status"] == "off" and "$80,000" in t["note"] and "16 more closings" in t["note"], "short by 80,000 is 16 closings at 5,000: %s" % t["note"])
    print("  Take-home $520,000 against $600,000: short by $80,000, or 16 closings.")


@test
def months(folder):
    """7. Twelve monthly targets add to the year, shaped by 2026 or even"""
    f = facts([{"name": "Sphere", "closings": 100}])
    p = P.build(f, {"goal": {"type": "closings", "value": 100}})
    m = [x["closings"] for x in p["numbers"]["monthly"]]
    check(len(m) == 12 and sum(m) == 100 and max(m) - min(m) <= 1, "even months: %s" % m)
    check(p["report"]["months"]["est"] is True, "an even split is marked as estimated")
    f["baseline"]["monthly_closings"] = {"2026-%02d" % (i + 1): n for i, n in enumerate([2, 2, 6, 10, 14, 16, 14, 12, 10, 8, 4, 2])}
    f["origins"]["monthly_closings"] = {"door": "report", "from": "test"}
    p = P.build(f, {"goal": {"type": "closings", "value": 200}, "sources": [{"name": "Sphere", "decision": "grow"}]})
    m = [x["closings"] for x in p["numbers"]["monthly"]]
    check(m == [4, 4, 12, 20, 28, 32, 28, 24, 20, 16, 8, 4], "seasonal months double the 2026 shape: %s" % m)
    check(p["report"]["months"]["est"] is False, "real months are not marked")
    print("  Even: %s" % "8 or 9 a month, adding to 100.")
    print("  Seasonal: %s" % m)


@test
def agents(folder):
    """8. Agent capacity is checked against the 2026 pace"""
    f = facts([{"name": "Sphere", "closings": 100}])
    p = P.build(f, {"goal": {"type": "closings", "value": 150}, "sources": [{"name": "Sphere", "decision": "grow"}]})
    check(by(p, "agents")["status"] == "off" and p["numbers"]["agents_needed"] == 15, "150 closings at 10 an agent takes 15 agents")
    p = P.build(f, {"goal": {"type": "closings", "value": 150}, "sources": [{"name": "Sphere", "decision": "grow"}], "agents": {"target": 15}})
    check(by(p, "agents")["status"] == "on", "15 agents covers it")
    i = json.loads(json.dumps(p["inputs"]))
    i["agents"], i["dpa"] = 10, 15.0
    q = P.compute(p["model"], i)
    check(next(c for c in q["checks"] if c["key"] == "agents")["status"] == "hold", "15 deals an agent covers it, but a pace half again above 2026 is a watch")
    print("  150 closings takes 15 agents at the 2026 pace. Raising deals per agent instead is a watch.")


@test
def ballpark_path(folder):
    """9. Six ballpark numbers still make a full plan, with every figure marked Estimated"""
    fj, aj, pj, out = (os.path.join(folder, n) for n in ("facts.json", "answers.json", "plan.json", "plan.html"))
    run("facts.py", "set", "--door", "ballpark", "--closings", 60, "--gci", 900000, "--agents", 5, "--monthly-lead-spend", 4000, "--out", fj)
    run("facts.py", "source", "--door", "ballpark", "--name", "Sphere", "--closings", 35, "--out", fj)
    run("facts.py", "source", "--door", "ballpark", "--name", "Zillow", "--closings", 15, "--paid-at-close", "--out", fj)
    printed = run("facts.py", "source", "--door", "ballpark", "--name", "Open Houses", "--closings", 10, "--out", fj)
    check("Ready for plan.py." in printed and "[Estimated]" in printed, "six numbers are enough")
    f = read(fj)
    check(f["baseline"]["avg_gci_per_deal"] == 15000 and f["baseline"]["advertising"] == 48000, "the script divides and multiplies, not the assistant")
    write(aj, {"goal": {"type": "gci", "value": 1200000}, "sources": [{"name": "Sphere", "decision": "grow"}], "owner_take_home": 300000})
    run("plan.py", fj, aj, "--out", pj)
    p = read(pj)
    R = p["report"]
    check(p["numbers"]["closings_goal"] == 80 and p["numbers"]["closings_planned"] == 80, "the plan is whole")
    check(R["estimated"] and "Rerun the plan" in R["estimated"]["note"], "the page carries the rerun note")
    check(all(r["est"] for r in R["sources"]["rows"]), "every source is marked Estimated")
    check(all(d["est"] for d in R["doors"]["rows"]), "every door row says Estimated")
    check(by(p, "takehome")["status"] == "quiet", "take-home is not checked, and nothing is invented")
    check(len(R["months"]["rows"]) == 12 and len(R["risks"]) == 3 and len(R["watch"]["rows"]) == 6, "all sections are there")
    printed = run("build_plan.py", pj, "--out", out)
    check("ESTIMATED" in printed, "the build says so")
    print("  60 closings and $900,000, typed in by hand: an 80 closing plan, every figure Estimated.")


@test
def one_report_plus_ballpark(folder):
    """10. One report plus ballpark numbers for the rest, and each number keeps its own label"""
    fj = os.path.join(folder, "facts.json")
    run("facts.py", "reports", "--spend", os.path.join(SAMPLE, "Map-Your-Spend-Northline-Realty-Team.html"), "--out", fj)
    printed = run("facts.py", "set", "--door", "asked", "--agents", 10, "--out", fj)
    check("at least one lead source" in printed, "it asks for just the missing piece")
    run("facts.py", "source", "--door", "ballpark", "--name", "Sphere", "--closings", 90, "--out", fj)
    run("facts.py", "source", "--door", "ballpark", "--name", "Zillow", "--closings", 60, "--paid-at-close", "--out", fj)
    f = read(fj)
    check(f["origins"]["closings"]["door"] == "report" and f["origins"]["agents"]["door"] == "asked", "each number keeps its label")
    p = P.build(f, {"goal": {"type": "closings", "value": 150}})
    doors = {d["number"]: d for d in p["report"]["doors"]["rows"]}
    check(doors["Advertising"]["door"] == "Skill Report: Map Your Spend" and not doors["Advertising"]["est"], "the page prints them: %s" % doors["Advertising"])
    check(doors["Agent Count"]["door"] == "Asked In The Interview" and not doors["Agent Count"]["est"], "an asked fact is not an estimate")
    check(doors["Source: Sphere"]["est"] and doors["Source: Zillow"]["est"], "the typed sources are Estimated")
    check(p["report"]["estimated"] is not None, "one ballpark number is enough for the note")
    print("  The spend map plus two ballpark sources in one plan, each labeled.")


@test
def mixed_doors(folder):
    """11. Doors mix: an export, a connected tool and one ballpark source, each labeled"""
    fj, csvf = os.path.join(folder, "facts.json"), os.path.join(folder, "closings.csv")
    rows = ["Close Date,GCI,Lead Source,Agent"]
    for i in range(24):
        rows.append('%d/15/2026,"$10,000",%s,Agent %d' % (i % 12 + 1, "Sphere" if i % 3 else "Open House", i % 4))
    rows.append("12/20/2025,9000,Sphere,Agent 1")
    with open(csvf, "w", encoding="utf-8") as fh:
        fh.write("\n".join(rows) + "\n")
    run("facts.py", "tally", csvf, "--date", "Close Date", "--gci", "GCI", "--source", "Lead Source", "--agent", "Agent", "--out", fj)
    run("facts.py", "set", "--door", "connected", "--from", "QuickBooks", "--advertising", 30000, "--out", fj)
    run("facts.py", "source", "--door", "ballpark", "--name", "Open House", "--closings", 8, "--leads", 400, "--out", fj)
    f = read(fj)
    check(f["baseline"]["closings"] == 24 and f["baseline"]["gci"] == 240000 and f["baseline"]["agents"] == 4, "the export is counted for 2026 only")
    p = P.build(f, {"goal": {"type": "closings", "value": 24}})
    doors = {d["number"]: d["door"] for d in p["report"]["doors"]["rows"]}
    check(doors["Advertising"] == "Connected Tool: QuickBooks" and doors["2026 Closings"] == "Exported Report: closings.csv", "the page prints them: %s" % doors)
    check(doors["Source: Open House"] == "Estimated" and doors["Source: Sphere"].startswith("Exported Report"), "one estimated source among exported ones")
    run("facts.py", "tally", csvf, "--date", "Closed", "--out", fj, ok=False)
    print("  Export, QuickBooks and one ballpark source in one plan, each labeled.")


@test
def team_file_only(folder):
    """12. A Lead Source Review team file alone is enough, found in a folder under any name"""
    drive = os.path.join(folder, "My Drive", "AI Office", "Lead Source Review")
    os.makedirs(os.path.join(drive, "inbox"))
    shutil.copy(os.path.join(SAMPLE, "Lead-Source-Team-File-Northline-Realty-Team.json"), os.path.join(drive, "lead source team file NORTHLINE realty team (1).json"))
    write(os.path.join(drive, "inbox", "notes.json"), {"hello": 1})
    with open(os.path.join(drive, "readme.html"), "w") as fh:
        fh.write("<html>not a report</html>")
    fj = os.path.join(folder, "facts.json")
    printed = run("facts.py", "use", os.path.join(folder, "My Drive"), "--out", fj)
    check("Lead Source Review team file" in printed and "No Map Your Spend output" in printed and "Ready for plan.py." in printed, printed[:500])
    check("Open Houses, Facebook And Instagram Ads" in printed, "it names the sources still without a count, and asks for nothing else")
    f = read(fj)
    b = f["baseline"]
    check((b["closings"], b["gci"], b["agents"], b["company_dollar"], b["advertising"]) == (150, 2400000, 10, 1092000, 192000), "every field it carries: %s" % b)
    rows = {r["name"]: r for r in f["sources"]}
    check(rows["Sphere"]["closings"] == 70 and rows["Zillow"]["closings"] == 50 and rows["Zillow"]["paid_at_close"] and rows["All Other Sources"]["closings"] == 30,
          "Sphere exactly, the top company from its share, the rest as one line: %s" % {k: v["closings"] for k, v in rows.items()})
    p = P.build(f, {"goal": {"type": "closings", "value": 165}, "sources": [{"name": "Sphere", "decision": "grow"}]})
    check(p["numbers"]["closings_planned"] == 165 and p["report"]["estimated"] is None, "a whole plan, nothing estimated")
    check(any("rounded share" in a for a in p["report"]["assumed"]) and any("does not split" in a for a in p["report"]["assumed"]), "the page says what was worked out")
    check(all(d["door"] == "Skill Report: Lead Source Review team file" for d in p["report"]["doors"]["rows"]), "every number names the team file")
    run("facts.py", "source", "--door", "ballpark", "--name", "open houses", "--closings", 15, "--out", fj)
    f = read(fj)
    rows = {r["name"]: r for r in f["sources"]}
    check(rows["All Other Sources"]["closings"] == 15 and rows["open houses"]["roi"] == 400 and rows["open houses"]["band"] == "Good",
          "a named source comes out of the remainder and keeps its verdict")
    run("facts.py", "source", "--door", "ballpark", "--name", "Facebook And Instagram Ads", "--closings", 15, "--out", fj)
    f = read(fj)
    check("All Other Sources" not in [r["name"] for r in f["sources"]] and sum(r["closings"] for r in f["sources"]) == 150, "the remainder is gone when the counts are in")
    p = P.build(f, {"goal": {"type": "closings", "value": 165}, "sources": [{"name": "Facebook And Instagram Ads", "decision": "grow"}]})
    fb = src(p, "Facebook And Instagram Ads")
    check(fb["status"] == "off" and fb["flag"] == "Growing A Source That Is Off", "the team file's verdict still guards the plan: %s" % fb)
    print("  150 closings, 10 agents, Sphere 70, Zillow 50, 30 unsplit, from one loosely named JSON in a Drive-shaped folder.")


@test
def spend_team_file(folder):
    """13. A Map Your Spend team file gives the same numbers as its report"""
    a, b2 = os.path.join(folder, "a.json"), os.path.join(folder, "b.json")
    run("facts.py", "use", os.path.join(SAMPLE, "Map-Your-Spend-Team-File-Northline-Realty-Team.json"), "--out", a)
    run("facts.py", "use", os.path.join(SAMPLE, "Map-Your-Spend-Northline-Realty-Team.html"), "--out", b2)
    A, B = read(a)["baseline"], read(b2)["baseline"]
    for k in ("closings", "gci", "company_dollar", "advertising", "people", "other", "leader_commission", "monthly_closings"):
        check(A[k] == B[k], "%s: team file %s, report %s" % (k, A[k], B[k]))
    check(A["agents"] == 10 and "agents" not in B, "and it adds the agent count the report lacks")
    printed = run("facts.py", "use", os.path.join(SAMPLE, "sample-words.json"), "--out", os.path.join(folder, "c.json"))
    check("FOUND NOTHING" in printed, "a file that is neither is ignored, not guessed at")
    print("  GCI $2,400,000, company dollar $1,092,000, advertising $192,000, staffing $312,000: the same either way.")


@test
def fail_loud(folder):
    """14. Missing inputs stop the plan, and a wrong headline stops the build"""
    fj, aj, pj = (os.path.join(folder, n) for n in ("facts.json", "answers.json", "plan.json"))
    f = facts([{"name": "Sphere", "closings": 100}])
    write(fj, f)
    write(aj, {"goal": {"type": "revenue", "value": 5}})
    check("PLAN STOPPED" in run("plan.py", fj, aj, "--out", pj, ok=False), "a bad goal stops")
    write(aj, {"goal": {"type": "closings", "value": 110}, "sources": [{"name": "Spere", "decision": "grow"}]})
    check("not in the facts" in run("plan.py", fj, aj, "--out", pj, ok=False), "a misspelled source stops")
    del f["baseline"]["agents"]
    write(fj, f)
    write(aj, {"goal": {"type": "closings", "value": 110}})
    check("agent count" in run("plan.py", fj, aj, "--out", pj, ok=False), "no agent count stops")
    f["baseline"]["agents"] = 10
    write(fj, f)
    run("plan.py", fj, aj, "--out", pj)
    wj = os.path.join(folder, "words.json")
    write(wj, {"headline": ["The plan adds up.", "Go."]})
    check("BUILD STOPPED" in run("build_plan.py", pj, "--words", wj, "--out", os.path.join(folder, "x.html"), ok=False), "a headline cannot say it adds up")
    write(wj, {"risks": [{"key": "nope", "title": "x", "text": "y"}]})
    check("Use a key" in run("build_plan.py", pj, "--words", wj, "--out", os.path.join(folder, "x.html"), ok=False), "a risk needs a real key")
    write(wj, {"findings": [{"status": "off", "text": "You are 412 closings short. Ask your Operator."}]})
    out = run("build_plan.py", pj, "--words", wj, "--out", os.path.join(folder, "x.html"), ok=False)
    check("AI Implementer" in out, "Operator is refused")
    write(wj, {"findings": [{"status": "off", "text": "You are 412 closings short."}]})
    check("412" in run("build_plan.py", pj, "--words", wj, "--out", os.path.join(folder, "x.html")), "a stray number is listed")
    print("  Bad goal, misspelled source, no agents, a wrong headline, a bad risk key and a stray number are all caught.")


@test
def sample_run(folder):
    """15. The Northline sample, from its two reports to the finished page and a check-in"""
    fj, pj, out = (os.path.join(folder, n) for n in ("facts.json", "Plan-Your-2027-Plan-File.json", "Plan-Your-2027-Northline-Realty-Team.html"))
    printed = run("facts.py", "use", SAMPLE, "--out", fj)
    check(printed.count("team file ") == 2 and "Map Your Spend report" in printed and "Lead Source Review report" in printed, "all four files are found:\n%s" % printed[:600])
    check("Ready for plan.py." in printed, "nothing is left to ask")
    f = read(fj)
    b = f["baseline"]
    check(b["agents"] == 10 and f["origins"]["agents"]["from"] == "Map Your Spend team file", "the agent count comes from a team file")
    check(f["origins"]["gci"]["from"] == "Map Your Spend" and f["origins"]["sources"]["from"] == "Lead Source Review", "the HTML reports win where they overlap")
    check((b["closings"], b["gci"], b["company_dollar"], b["advertising"], b["people"], b["other"]) == (150, 2400000, 1092000, 192000, 312000, 144000),
          "the six numbers read from the spend map: %s" % b)
    check(len(b["monthly_closings"]) == 12 and len(f["sources"]) == 4 and f["team"]["sample"] is True, "months, sources and the sample mark come across")
    z = next(s for s in f["sources"] if s["name"].startswith("Zillow"))
    check(z["paid_at_close"] and z["leads"] == 1000 and z["spend"] == 216000 and z["kept"] == 292000, "Zillow is read as paid at closing")
    run("plan.py", fj, os.path.join(SAMPLE, "sample-answers.json"), "--as-of", "2026-12-10", "--out", pj)
    p = read(pj)
    n = p["numbers"]
    check(n["closings_goal"] == 188 and n["closings_planned"] == 188, "$3,000,000 at $16,000 is 188 closings")
    check(src(p, "Sphere")["closings_2027"] == 107 and src(p, "Open Houses")["closings_2027"] == 23, "the grow sources share 45")
    check(src(p, "Open Houses")["leads_2027"] == 920 and src(p, "Open Houses")["spend_2027"] == 36800, "Open Houses: 920 leads, $36,800")
    check(round(n["advertising_2027"]) == 175657 and round(n["noi_2027"]) == 810583, "advertising and NOI: %s, %s" % (n["advertising_2027"], n["noi_2027"]))
    check(by(p, "concentration")["status"] == "off" and by(p, "advertising")["status"] == "hold", "Zillow over a quarter, advertising on watch")
    check(p["report"]["estimated"] is None, "nothing is estimated when the reports feed it")
    printed = run("build_plan.py", pj, "--words", os.path.join(SAMPLE, "sample-words.json"), "--out", out)
    check("CHECK THESE NUMBERS" not in printed and "BUILD STOPPED" not in printed, "the sample words pass the checks:\n%s" % printed)
    page = open(out, encoding="utf-8").read()
    for bad in ("https://", "<link", "@import", "<script src", "<iframe", "\u2014", "\u2013"):
        check(bad not in page.replace("http://www.w3.org/2000/svg", ""), "the page holds %r" % bad)
    check("http://" not in page.replace("http://www.w3.org/2000/svg", ""), "the page reaches outside itself")
    committed = os.path.join(SKILL, "sample-run", "Plan-Your-2027-Northline-Realty-Team.html")
    if os.path.exists(committed):
        check(open(committed, encoding="utf-8").read() == page, "the committed sample page is stale. Rebuild sample-run/.")
    printed = run("checkin.py", pj, "--month", "2027-01", "--closings", 9, "--gci", 151000, "--lead-spend", 13800)
    check("plan 10" in printed and "WATCH" in printed, "January: 9 against 10 is a watch:\n%s" % printed)
    printed = run("checkin.py", pj, "--month", "2027-02", "--closings", 6, "--gci", 96000, "--lead-spend", 22000)
    check("BEHIND" in printed and "OVER" in printed and "DECIDE: Closings" in printed, "February: behind on closings, over on spend")
    print("  188 closings, Sphere 107, Open Houses 23 (920 leads, $36,800). NOI $810,583. The page is self-contained with no dashes.")


def differences(a, b, path="", out=None):
    """Every place two results differ. Numbers must be equal, strings identical, nothing missing."""
    out = [] if out is None else out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                out.append("%s/%s is in only one" % (path, k))
            else:
                differences(a[k], b[k], path + "/" + k, out)
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            out.append("%s has %d against %d items" % (path, len(a), len(b)))
        else:
            for i, (x, y) in enumerate(zip(a, b)):
                differences(x, y, "%s/%d" % (path, i), out)
    elif isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        if abs(a - b) > 1e-6 * max(1.0, abs(a)):
            out.append("%s: script %r, page %r" % (path, a, b))
    elif a != b or type(a) is not type(b):
        out.append("%s: script %r, page %r" % (path, a, b))
    return out


def sample_model(folder):
    fj, pj = os.path.join(folder, "facts.json"), os.path.join(folder, "plan.json")
    run("facts.py", "use", SAMPLE, "--out", fj)
    run("plan.py", fj, os.path.join(SAMPLE, "sample-answers.json"), "--as-of", "2026-12-10", "--out", pj)
    return read(pj), pj


def scenarios(p):
    """The plan, the 2026 baseline, and four sets of slider moves that touch every input."""
    def moved(**kw):
        i = json.loads(json.dumps(p["inputs"]))
        for k, v in kw.items():
            if k == "sources":
                for at, patch in v.items():
                    i["sources"][at].update(patch)
            else:
                i[k] = v
        return i
    return [
        ("the plan", p["inputs"]),
        ("the 2026 baseline", p["model"]["base_inputs"]),
        ("a closings goal, a new deal size, every team and budget slider", moved(goal_type="closings", goal_value=205, avg=15250.5, agents=11, dpa=17.5,
                                                                              cd_shift=-1.5, other_ad=12000, people=300000, other=151500, leader=400000, take_home=1500000)),
        ("shares that do not add to 100", moved(sources={0: {"share": 40.0}, 1: {"share": 33.3}})),
        ("conversion and cost on every source", moved(sources={0: {"cost": 7000}, 1: {"conv": 4.2, "cost": 4500}, 2: {"share": 5.0, "conv": 0.9, "cost": 33},
                                                              3: {"conv": 1.1, "cost": 55}, 4: {"share": 9.9, "conv": 3.3, "cost": 71}})),
        ("a small goal with nothing sized up", moved(goal_value=900000, agents=3, dpa=4.2, take_home=0)),
    ]


@test
def page_math_matches_the_script(folder):
    """16. The page's sliders run the same math as plan.py: every number and sentence, on the Northline sample"""
    node = shutil.which("node")
    if not node:
        check(not os.environ.get("CI"), "node is needed to run the page's math in CI")
        print("  SKIPPED: node is not installed here, so the page's JavaScript could not be run.")
        return
    p, _ = sample_model(folder)
    cases = scenarios(p)
    cj = os.path.join(folder, "cases.json")
    write(cj, [{"model": p["model"], "inputs": i} for _, i in cases])
    for where in (os.path.join(SKILL, "assets", "plan-template.html"), os.path.join(SKILL, "sample-run", "Plan-Your-2027-Northline-Realty-Team.html")):
        if not os.path.exists(where):
            continue  # the installed zip leaves sample-run/ out
        r = subprocess.run([node, os.path.join(HERE, "page_engine.cjs"), where, cj], capture_output=True, text=True)
        check(r.returncode == 0, "the page's math did not run:\n%s" % r.stderr[:800])
        got = json.loads(r.stdout)
        for (name, i), js in zip(cases, got):
            py = json.loads(json.dumps(P.compute(p["model"], i)))
            d = differences(py, js)
            check(not d, "%s, %s: the page and plan.py disagree in %d places. First: %s" % (os.path.basename(where), name, len(d), "; ".join(d[:4])))
    check(P.compute(p["model"], p["model"]["base_inputs"])["numbers"]["take_home_2027"] == 804000, "Reset To Baseline lands on the 2026 take-home")
    print("  %d scenarios, in the template and in the sample page where it is present: every value and sentence equal." % len(cases))


@test
def a_downloaded_scenario_feeds_the_check_in(folder):
    """17. A scenario downloaded from the page is a plan file: plan.py recomputes it and checkin.py reads it"""
    p, pj = sample_model(folder)
    i = scenarios(p)[2][1]
    sc = os.path.join(folder, "Plan-Your-2027-Plan-File-Stretch.json")
    write(sc, dict(P.plan_file(p["model"], i, "Stretch")))
    out = os.path.join(folder, "again.json")
    printed = run("plan.py", "--scenario", sc, "--out", out)
    again = read(out)
    check(again == read(sc) and again["scenario"] == "Stretch" and again["numbers"]["closings_goal"] == 205, "the scenario comes back unchanged:\n%s" % printed[:300])
    target = again["numbers"]["monthly"][0]["closings"]
    printed = run("checkin.py", sc, "--month", "2027-01", "--closings", target, "--gci", again["numbers"]["monthly"][0]["gci"], "--lead-spend", 1000)
    check("plan %d" % target in printed and "ON PLAN" in printed, "the check-in reads the scenario's own January target:\n%s" % printed)
    page = os.path.join(folder, "page.html")
    run("build_plan.py", sc, "--out", page)
    data = json.loads(re.search(r'<script type="application/json" id="report-data">(.*?)</script>', open(page, encoding="utf-8").read(), re.S).group(1).replace("<\\/", "</"))
    check(data["inputs"] == again["inputs"] and data["model"]["base_inputs"] == p["model"]["base_inputs"] and data["words"] is None,
          "the page opens on the scenario and can reset to the 2026 baseline")
    run("plan.py", "--scenario", os.path.join(folder, "facts.json"), "--out", out, ok=False)
    print("  Stretch: 205 closings, January target %d. Recomputed, checked in and rebuilt into a page." % target)


@test
def house_style(folder):
    """18. No em dashes or en dashes, Operator or "industry standard" anywhere in the skill"""
    bad = []
    for base, dirs, files in os.walk(SKILL):
        dirs[:] = [d for d in dirs if d not in ("__pycache__", "sample")]
        for name in files:
            if not re.search(r"\.(md|py|json|html|txt)$", name) or name == "FONT-LICENSE.txt":
                continue
            path = os.path.join(base, name)
            text = open(path, encoding="utf-8").read()
            if re.search("[\u2013\u2014]", text):
                bad.append("%s has a dash" % os.path.relpath(path, SKILL))
            if name.endswith(".md") and (re.search(r"\boperators?\b", text.replace("never \"Operator\"", ""), re.I) or re.search(r"an industry standard|the industry standard", text, re.I)):
                bad.append("%s has a banned word" % os.path.relpath(path, SKILL))
    head = open(os.path.join(SKILL, "SKILL.md"), encoding="utf-8").read()
    desc = re.search(r"^description: (.*)$", head, re.M).group(1)
    if len(desc) > 1024:
        bad.append("the SKILL.md description is %d characters. Claude refuses a skill upload over 1024." % len(desc))
    check(not bad, "; ".join(bad))
    print("  Clean.")


def main():
    print("Plan Your 2027 tests. Python %s." % sys.version.split()[0])
    failed = 0
    for t in TESTS:
        folder = tempfile.mkdtemp(prefix="plan-your-2027-")
        print("\n" + "=" * 78 + "\n" + (t.__doc__ or t.__name__))
        try:
            t(folder)
            print("  PASS")
        except AssertionError as e:
            failed += 1
            print("  FAIL: %s" % e)
        finally:
            shutil.rmtree(folder, ignore_errors=True)
    print("\n" + "=" * 78)
    print("%d of %d tests passed." % (len(TESTS) - failed, len(TESTS)))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
