#!/usr/bin/env python3
"""
plan.py: the math of Plan Your 2027.

Works backward from the 2027 goal to closings, then to closings by lead source, then to lead volume
and lead spend by source, then to what that does to the spend map. It flags every place the plan
does not add up. Every number in the finished plan comes from here.

    python plan.py facts.json answers.json --out Plan-Your-2027-Plan-File.json

facts.json comes from facts.py. answers.json holds what the owner decided in the interview:

    {
      "goal": {"type": "gci", "value": 3000000},
      "sources": [
        {"name": "Sphere", "decision": "grow"},
        {"name": "Zillow Flex / Preferred", "decision": "keep"},
        {"name": "Facebook And Instagram Ads", "decision": "cut"}
      ],
      "new_sources": [{"name": "Google Local Services Ads", "closings": 8, "leads": 320, "spend": 28800}],
      "costs": [{"line": "people", "decision": "cut", "change": -52000, "note": "One seat not refilled."}],
      "agents": {"target": 12, "plan": "Two hires by April."},
      "owner_take_home": 900000,
      "watchers": [{"number": "closings", "who": "Dana Whitlock"}]
    }

Two steps, and the split matters:

  make_model()  turns the facts and the answers into a model (the 2026 baseline) and a set of inputs
                (the plan the owner described). Only this file does that.
  compute()     turns a model and a set of inputs into every number, check, risk and sentence on the
                page. The page carries the same function in JavaScript, so its sliders recalculate
                with identical math. tests/run_tests.py holds the two to each other.

The plan file this writes, and the one the page downloads for a saved scenario, have the same shape.
A downloaded scenario can be passed back in:  python plan.py --scenario Scenario.json --out plan.json
Standard library only.
"""
import argparse
import datetime
import json
import math
import os
import sys

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
DOOR_LABEL = {"connected": "Connected Tool", "export": "Exported Report", "report": "Skill Report", "ballpark": "Estimated",
              "asked": "Asked In The Interview", "interview": "Set In The Interview"}
WATCH = [
    ("closings", "Closings Against The Monthly Target", "Lead Source Review", "Monthly"),
    ("sources", "Closings And Leads By Source", "Lead Source Review", "Monthly"),
    ("spend", "Lead Spend And The Budget Lines", "Map Your Spend, the monthly spend map", "Monthly, on the 5th"),
    ("misses", "Speed To Lead Misses", "The misses list", "Daily"),
    ("recruiting", "Agent Count Against The Recruiting Plan", "The team roster", "Monthly"),
    ("takehome", "Owner Take-Home", "Map Your Spend, the monthly spend map", "Monthly, on the 5th"),
]


def stop(msg):
    sys.stderr.write("PLAN STOPPED. %s\n" % msg)
    sys.exit(1)


# ---------------------------------------------------------------------------------------------
# The engine. Everything from here to "end of the engine" exists a second time, in JavaScript,
# inside assets/plan-template.html. Change one and change the other: the parity test will say so.
# ---------------------------------------------------------------------------------------------
STD_BAR = {"company_dollar": 50.0, "advertising": 5.0, "people": 10.0, "other": 5.0, "noi": 30.0}
STD_KIND = {"company_dollar": "min", "advertising": "max", "people": "max", "other": "max", "noi": "min"}
STD_TEXT = {"company_dollar": "50% or more", "advertising": "5% or less", "people": "About 10%", "other": "About 5%", "noi": "30% or more"}
LINE_NAME = {"company_dollar": "Company Dollar", "advertising": "Advertising", "fees": "Fees Paid At Closing",
             "people": "Staffing", "other": "All Other Operating Cost", "noi": "Net Operating Income", "takehome": "Owner Take-Home"}


def rnd(x):
    return int(math.floor(x + 0.5))


def ceilg(x):
    return int(math.ceil(x - 1e-9))


def commas(v):
    s = str(int(v))
    out = ""
    while len(s) > 3:
        out = "," + s[-3:] + out
        s = s[:-3]
    return s + out


def usd(n):
    if n is None:
        return "Not given"
    v = rnd(n)
    return ("-$" if v < 0 else "$") + commas(abs(v))


def signed(n):
    v = rnd(n)
    return ("+$" if v > 0 else ("-$" if v < 0 else "$")) + commas(abs(v))


def num(n):
    if n is None:
        return "Not given"
    v = rnd(n)
    return ("-" if v < 0 else "") + commas(abs(v))


def f1(x):
    s = rnd(abs(x) * 10)
    return ("-" if (x < 0 and s > 0) else "") + commas(s // 10) + "." + str(s % 10)


def pct(x):
    return f1(x) + "%"


def times(x):
    return f1(x) + "x"


def spread(total, weights):
    """Whole numbers that add to exactly total, in proportion to weights (largest remainder)."""
    n = len(weights)
    out = [0] * n
    s = 0.0
    for w in weights:
        s += w
    if total <= 0 or n == 0:
        return out
    use = weights
    if s <= 0:
        use = [1.0] * n
        s = float(n)
    raw = [total * use[i] / s for i in range(n)]
    got = 0
    for i in range(n):
        out[i] = int(math.floor(raw[i] + 1e-9))
        got += out[i]
    order = sorted(range(n), key=lambda i: (-(raw[i] - out[i]), i))
    left = total - got
    for j in range(n):
        if j < left:
            out[order[j]] += 1
    return out


def judge(line, share):
    if share is None or line not in STD_BAR:
        return "quiet"
    bar = STD_BAR[line]
    if (STD_KIND[line] == "min" and share >= bar) or (STD_KIND[line] == "max" and share <= bar):
        return "on"
    return "hold" if abs(share - bar) <= 1.0 else "off"


def compute(M, I):
    b = M["b"]
    E = M["est"]
    S = M["sources"]
    c26, gci26, agents26 = b["c26"], b["gci26"], b["agents26"]
    avg = I["avg"]
    assumed = list(M["assumed"])
    if abs(avg - b["avg26"]) < 0.005:
        assumed.append("Average GCI per deal holds at the 2026 figure, " + usd(avg) + ".")
    else:
        assumed.append("Average GCI per deal for 2027 is set at " + usd(avg) + ". In 2026 it was " + usd(b["avg26"]) + ".")

    # 1. the goal, in closings
    if I["goal_type"] == "gci":
        gci27 = I["goal_value"]
        c27 = ceilg(gci27 / avg) if avg > 0 else 0
    else:
        c27 = rnd(I["goal_value"])
        gci27 = c27 * avg
    growth = (c27 / c26 - 1) * 100

    # 2. closings by source, from each source's share of the goal
    shares = [I["sources"][i]["share"] for i in range(len(S))]
    share_total = 0.0
    for x in shares:
        share_total += x
    if abs(share_total - 100) < 0.05:
        alloc = spread(c27, shares)
    else:
        alloc = [rnd(c27 * x / 100) for x in shares]
    plan_total = 0
    for x in alloc:
        plan_total += x

    # 3. leads and spend by source
    rows = []
    leads26_total = 0
    leads27_total = 0
    ad27_sources = 0.0
    fees27 = 0.0
    kept27 = 0.0
    kept_known = True
    for i in range(len(S)):
        s = S[i]
        inp = I["sources"][i]
        n26 = s["c26"]
        n27 = alloc[i]
        r = {"name": s["name"], "c26": n26, "c27": n27, "new": s["new"], "est": s["est"], "pac": s["pac"], "leads26": s["leads26"],
             "spend26": s["spend26"], "leads27": None, "mult": None, "conv": inp["conv"], "spend27": None, "door": s["door"],
             "status": "on", "chip": "Adds Up", "why": ""}
        if n27 > n26 and not s["new"]:
            r["decision"] = "Grow"
        elif s["new"]:
            r["decision"] = "New"
        elif n27 == 0:
            r["decision"] = "Cut"
        elif n27 < n26:
            r["decision"] = "Trim"
        else:
            r["decision"] = "Keep"
        if inp["conv"] is not None and inp["conv"] > 0:
            r["leads27"] = ceilg(n27 * 100 / inp["conv"])
            leads27_total += r["leads27"]
            if s["leads26"]:
                r["mult"] = r["leads27"] / s["leads26"]
        if s["leads26"]:
            leads26_total += s["leads26"]
        mode = s["cost_mode"]
        if mode == "cpl" and r["leads27"] is not None:
            r["spend27"] = rnd(r["leads27"] * inp["cost"])
        elif mode == "fee":
            r["spend27"] = rnd(n27 * inp["cost"])
        elif mode == "monthly":
            r["spend27"] = rnd(inp["cost"] * 12)
        if r["spend27"] is not None:
            if s["pac"]:
                fees27 += r["spend27"]
            else:
                ad27_sources += r["spend27"]
        if n27 > 0:
            kp = s["kept_pct"] if s["kept_pct"] is not None else b["cd_rate26"]
            if kp is None:
                kept_known = False
            else:
                kept27 += n27 * avg * (kp + I["cd_shift"]) / 100
        off_source = s["verdict_off"]
        if n27 == 0 and n26 > 0:
            r["status"], r["chip"], r["why"] = "quiet", "Cut", "Dropped from the 2027 plan."
        elif n27 == 0:
            r["status"], r["chip"], r["why"] = "quiet", "Not In The Plan", ""
        elif n26 == 0:
            r["status"], r["chip"] = "hold", "No Track Record"
            r["why"] = "No 2026 closings to judge it on. Treat its " + num(n27) + " closings as a test, not a promise."
        elif r["mult"] is not None and r["mult"] >= 3:
            r["status"], r["chip"] = "off", times(r["mult"]) + " The Leads"
            r["why"] = "Needs " + num(r["leads27"]) + " leads against " + num(s["leads26"]) + " in 2026."
        elif n27 > n26 and off_source:
            r["status"], r["chip"] = "off", "Growing A Source That Is Off"
            r["why"] = "The Lead Source Review judged it " + s["band_lower"] + ". Fix it before adding closings to it."
        elif r["mult"] is not None and r["mult"] >= 2:
            r["status"], r["chip"] = "hold", times(r["mult"]) + " The Leads"
            r["why"] = "Needs " + num(r["leads27"]) + " leads against " + num(s["leads26"]) + " in 2026."
        elif n27 > n26 and r["leads27"] is None:
            r["status"], r["chip"] = "hold", "No Lead Count"
            r["why"] = "Growing by " + num(n27 - n26) + " closings with no lead count on file, so the work behind it cannot be sized."
        elif n27 == n26:
            r["why"] = "Same closings as 2026."
        elif r["leads27"] is not None and s["leads26"]:
            r["why"] = "Needs " + num(r["leads27"]) + " leads against " + num(s["leads26"]) + " in 2026."
        rows.append(r)

    # 4. the budget
    ad26 = b["ad26"]
    ad27 = None
    if ad26 is not None:
        ad27 = ad27_sources + I["other_ad"]
    if I["other_ad"] > 0 and ad26 is not None:
        assumed.append(usd(I["other_ad"]) + " of 2027 advertising is not tied to a source.")
    people27 = I["people"]
    other27 = I["other"]
    cd27 = kept27 if (kept_known and b["cd26"] is not None) else None
    gci_plan = gci27 * plan_total / c27 if c27 > 0 else 0.0
    noi27 = None
    if cd27 is not None and ad27 is not None and people27 is not None and other27 is not None:
        noi27 = cd27 - ad27 - people27 - other27
    leader = I["leader"]
    take27 = None
    if noi27 is not None:
        take27 = noi27 + (leader if leader is not None else 0.0)
        if leader:
            assumed.append("The leader's own commission is " + usd(leader) + ". Owner take-home is net operating income plus that commission.")
    fees26 = b["fees26"]
    has_fees = (fees26 > 0) or (fees27 > 0)
    budget = []
    lines = [["company_dollar", b["cd26"], cd27], ["fees", fees26 if has_fees else None, fees27 if has_fees else None],
             ["advertising", ad26, ad27], ["people", b["people26"], people27], ["other", b["other26"], other27],
             ["noi", b["noi26"], noi27], ["takehome", b["take26"], take27]]
    ad_share = None
    for item in lines:
        line, v26, v27 = item[0], item[1], item[2]
        if v26 is None and v27 is None:
            continue
        s27 = v27 / gci_plan * 100 if (v27 is not None and gci_plan > 0) else None
        if line == "advertising":
            ad_share = s27
        note = M["cost_notes"][line] if line in M["cost_notes"] else ""
        if line == "fees":
            note = "Owed only when a deal closes. Already taken out of company dollar."
        if line in ("people", "other"):
            est_line = E[line]
        else:
            est_line = E["budget"]
        budget.append({"line": line, "name": LINE_NAME[line], "y26": usd(v26), "y27": usd(v27),
                       "change": signed(v27 - v26) if (v26 is not None and v27 is not None) else "",
                       "share27": pct(s27) if (s27 is not None and line != "takehome") else "",
                       "standard": STD_TEXT[line] if line in STD_TEXT else "", "status": judge(line, s27), "note": note, "est": est_line})

    # 5. agents
    agents = I["agents"]
    dpa = I["dpa"]
    per26 = b["per26"]
    need_each = c27 / agents if agents > 0 else 0.0
    need_agents = ceilg(c27 / dpa) if dpa > 0 else 0
    capacity = agents * dpa

    # 6. the gap check
    checks = []
    if plan_total == c27:
        checks.append({"key": "closings", "status": "on", "test": "Closings Add Up", "you": num(plan_total) + " planned", "standard": num(c27) + " needed",
                       "note": "Every closing in the goal has a source.", "chip": None})
    elif plan_total < c27:
        checks.append({"key": "closings", "status": "off", "test": "Closings Add Up", "you": num(plan_total) + " planned", "standard": num(c27) + " needed",
                       "note": num(c27 - plan_total) + " closings have no source. Raise a source's share, or add one.", "chip": None})
    else:
        checks.append({"key": "closings", "status": "hold", "test": "Closings Add Up", "you": num(plan_total) + " planned", "standard": num(c27) + " needed",
                       "note": "The sources add to " + num(plan_total - c27) + " more closings than the goal. The goal may be low.", "chip": "Over The Goal"})
    counted26 = 0
    counted27 = 0
    for r in rows:
        if r["leads26"] and r["leads27"] is not None and r["c27"] > 0:
            counted26 += r["leads26"]
            counted27 += r["leads27"]
    lead_mult = counted27 / counted26 if counted26 > 0 else None
    if lead_mult is None:
        checks.append({"key": "leads", "status": "quiet", "test": "Lead Volume", "you": "No lead counts on file", "standard": "Under 2.0x the 2026 leads",
                       "note": "The Lead Source Review adds lead counts by source. The plan sizes this once they exist.", "chip": "Not Checked Yet"})
    else:
        st = "off" if lead_mult >= 3 else ("hold" if lead_mult >= 2 else "on")
        checks.append({"key": "leads", "status": st, "test": "Lead Volume", "you": num(counted27) + " leads, " + times(lead_mult) + " the 2026 count",
                       "standard": "Under 2.0x the 2026 leads", "note": "Those same sources brought " + num(counted26) + " leads in 2026.", "chip": None})
    if need_each <= dpa + 1e-9:
        ast = "on"
    elif need_each <= dpa * 1.1 + 1e-9:
        ast = "hold"
    else:
        ast = "off"
    if need_agents > agents:
        anote = "At " + f1(dpa) + " closings an agent the goal takes " + num(need_agents) + " agents. The plan has " + num(agents) + "."
    else:
        anote = num(agents) + " agents at " + f1(dpa) + " closings each covers the goal."
    if dpa > per26 * 1.1:
        anote += " That pace is " + pct((dpa / per26 - 1) * 100) + " above 2026."
        if ast == "on":
            ast = "hold"
    checks.append({"key": "agents", "status": ast, "test": "Agent Capacity", "you": f1(need_each) + " closings an agent needed, with " + num(agents) + " agents",
                   "standard": f1(dpa) + " an agent planned, " + f1(per26) + " in 2026", "note": anote, "chip": None})
    if ad_share is None:
        checks.append({"key": "advertising", "status": "quiet", "test": "Advertising Against The Standard", "you": "No advertising total on file",
                       "standard": STD_TEXT["advertising"], "note": "Map Your Spend adds the advertising line. The plan checks this once it exists.", "chip": "Not Checked Yet"})
    else:
        checks.append({"key": "advertising", "status": judge("advertising", ad_share), "test": "Advertising Against The Standard",
                       "you": usd(ad27) + ", " + pct(ad_share) + " of GCI", "standard": STD_TEXT["advertising"], "note": "2026 advertising was " + usd(ad26) + ".", "chip": None})
    want = I["take_home"]
    if want is not None and want > 0 and take27 is not None:
        short = want - take27
        per_close = cd27 / plan_total if plan_total > 0 else 0.0
        if short <= 0:
            checks.append({"key": "takehome", "status": "on", "test": "Owner Take-Home", "you": usd(take27), "standard": usd(want) + " goal",
                           "note": "The plan clears the take-home goal by " + usd(-short) + ".", "chip": None})
        else:
            more = ceilg(short / per_close) if per_close > 0 else 0
            checks.append({"key": "takehome", "status": "off", "test": "Owner Take-Home", "you": usd(take27), "standard": usd(want) + " goal",
                           "note": "Short by " + usd(short) + ". That is " + num(more) + " more closings at this plan's company dollar per closing, or the same amount in cuts.", "chip": None})
    elif want is not None and want > 0:
        checks.append({"key": "takehome", "status": "quiet", "test": "Owner Take-Home", "you": "Not figured yet", "standard": usd(want) + " goal",
                       "note": "Take-home needs company dollar, staffing and other operating cost. Map Your Spend supplies all three.", "chip": "Not Checked Yet"})
    untested = 0
    for r in rows:
        if r["chip"] == "No Track Record":
            untested += r["c27"]
    ut_share = untested / c27 * 100 if c27 > 0 else 0.0
    checks.append({"key": "track", "status": "on" if ut_share <= 10 else ("hold" if ut_share <= 25 else "off"), "test": "Closings With No Track Record",
                   "you": num(untested) + " closings, " + pct(ut_share) + " of the goal", "standard": "10% or less",
                   "note": "Closings planned from sources with no 2026 closings.", "chip": None})
    big = -1
    for i in range(len(rows)):
        if big < 0 or rows[i]["c27"] > rows[big]["c27"]:
            big = i
    big_share = rows[big]["c27"] / plan_total * 100 if plan_total > 0 else 0.0
    comp = -1
    for i in range(len(rows)):
        if S[i]["is_sphere"] or S[i]["remainder"] or rows[i]["c27"] <= 0:
            continue
        if comp < 0 or rows[i]["c27"] > rows[comp]["c27"]:
            comp = i
    if comp >= 0:
        cs = rows[comp]["c27"] / plan_total * 100
        checks.append({"key": "concentration", "status": "on" if cs <= 25 else "off", "test": "No Company Above A Quarter",
                       "you": rows[comp]["name"] + ", " + pct(cs) + " of closings", "standard": "25% or less",
                       "note": "The same test the Lead Source Review runs, on the 2027 mix.", "chip": None})
    by_key = {}
    for c in checks:
        by_key[c["key"]] = c

    # 7. the months
    weights = M["weights"]
    m_close = spread(plan_total, weights)
    m_leads = spread(leads27_total, weights) if leads27_total > 0 else None
    months = []
    monthly = []
    run = 0
    slow = 0
    peak = 0
    top = 1
    for i in range(12):
        run += m_close[i]
        if m_close[i] < m_close[slow]:
            slow = i
        if m_close[i] > m_close[peak]:
            peak = i
        if m_close[i] > top:
            top = m_close[i]
        g = gci_plan * m_close[i] / plan_total if plan_total > 0 else 0.0
        months.append({"label": MONTHS[i], "short": MONTHS[i][:3], "closings": m_close[i], "gci": usd(g), "cum": run,
                       "leads": num(m_leads[i]) if m_leads is not None else "", "spend": usd(ad27 / 12) if ad27 is not None else ""})
        monthly.append({"month": "2027-" + ("0" if i < 9 else "") + str(i + 1), "closings": m_close[i], "gci": g,
                        "leads": m_leads[i] if m_leads is not None else None, "lead_spend": ad27 / 12 if ad27 is not None else None})

    # 8. risks, ranked
    risks = []
    for r in rows:
        if r["c27"] > 0 and (r["status"] == "off" or r["status"] == "hold"):
            risks.append({"key": "source:" + r["name"], "weight": (100 if r["status"] == "off" else 50) + r["c27"], "title": r["name"] + ": " + r["chip"].lower() + ".",
                          "text": r["why"] + " The plan counts on it for " + num(r["c27"]) + " closings.", "tag": r["name"], "size": num(r["c27"]) + " closings"})
    titles = [["closings", "The plan is short of the goal."], ["leads", "The plan needs far more leads than 2026 brought."],
              ["agents", "The goal outruns the agents on the plan."], ["advertising", "Advertising runs past the standard."],
              ["takehome", "The plan misses the owner's take-home goal."], ["track", "Too much of the goal rests on untested sources."],
              ["concentration", "One company carries more than a quarter of the plan."]]
    for t in titles:
        if t[0] in by_key:
            c = by_key[t[0]]
            if c["status"] == "off" or c["status"] == "hold":
                w = (100 if c["status"] == "off" else 50) + (40 if (t[0] == "closings" or t[0] == "takehome") else 20)
                risks.append({"key": t[0], "weight": w, "title": t[1], "text": c["you"] + " against " + c["standard"] + ". " + c["note"], "tag": c["test"], "size": c["you"]})
    drop = ceilg(c27 / 0.9) - c27
    risks.append({"key": "price", "weight": 10, "title": "A softer market moves the closings target.",
                  "text": "The plan holds average GCI per deal at " + usd(avg) + ". If it falls 10%, the same GCI takes " + num(drop) + " more closings.",
                  "tag": "Average GCI Per Deal", "size": num(drop) + " closings"})
    risks.append({"key": "season", "weight": 9, "title": MONTHS[slow] + " is the thin month.",
                  "text": MONTHS[slow] + " carries " + num(m_close[slow]) + " closings and " + MONTHS[peak] + " carries " + num(m_close[peak]) + ". Fixed costs do not follow the calendar.",
                  "tag": "Monthly Targets", "size": num(m_close[slow]) + " closings"})
    risks.append({"key": "mix", "weight": 8, "title": rows[big]["name"] + " is the biggest single source.",
                  "text": rows[big]["name"] + " is " + pct(big_share) + " of planned closings. A bad quarter there moves the whole year.",
                  "tag": rows[big]["name"], "size": pct(big_share)})
    order = sorted(range(len(risks)), key=lambda i: (-risks[i]["weight"], i))
    risks = [risks[i] for i in order]

    # 9. the page
    any_src_est = False
    any_lead_est = False
    for r in rows:
        if r["est"]:
            any_src_est = True
            if r["leads27"] is not None:
                any_lead_est = True
    c_goal_est = E["avg"] if I["goal_type"] == "gci" else False
    tiles = []
    tiles.append({"label": "2027 GCI Goal", "value": usd(gci27), "unit": "against " + usd(gci26) + " in 2026", "status": "quiet", "chip": "The Goal",
                  "note": ("Up " if gci27 >= gci26 else "Down ") + pct(abs(gci27 / gci26 - 1) * 100) + " on 2026.", "est": (E["avg"] if I["goal_type"] == "closings" else False)})
    cc = by_key["closings"]
    tiles.append({"label": "Closings Needed", "value": num(c27), "unit": "against " + num(c26) + " in 2026", "status": cc["status"],
                  "chip": cc["chip"] if cc["chip"] is not None else ("Sourced" if cc["status"] == "on" else "Short"),
                  "note": "At " + usd(avg) + " average GCI per deal. " + ("Up " if growth >= 0 else "Down ") + pct(abs(growth)) + " on 2026.", "est": c_goal_est})
    tiles.append({"label": "Leads Needed", "value": num(leads27_total) if leads27_total > 0 else "Not sized",
                  "unit": (times(lead_mult) + " the 2026 count") if lead_mult is not None else "no lead counts on file",
                  "status": by_key["leads"]["status"], "chip": by_key["leads"]["chip"], "note": "At each source's conversion.", "est": any_lead_est})
    tiles.append({"label": "Agents", "value": num(agents), "unit": "against " + num(agents26) + " today", "status": by_key["agents"]["status"], "chip": None,
                  "note": f1(need_each) + " closings an agent needed. 2026 ran " + f1(per26) + ".", "est": (E["agents"] or c_goal_est)})
    if want is not None and want > 0:
        tk = by_key["takehome"]
        tiles.append({"label": "Owner Take-Home", "value": usd(take27) if take27 is not None else "Not figured", "unit": "against a " + usd(want) + " goal",
                      "status": tk["status"], "chip": tk["chip"], "note": tk["note"], "est": (E["budget"] and take27 is not None)})
    if ad27 is not None:
        tiles.append({"label": "Lead Spend", "value": usd(ad27), "unit": pct(ad_share) + " of GCI, against " + usd(ad26) + " in 2026",
                      "status": by_key["advertising"]["status"], "chip": None, "note": "Standard: 5% or less of GCI.", "est": (E["ad"] or any_src_est)})

    table = []
    sum26 = 0
    spend26_total = 0.0
    for r in rows:
        sum26 += r["c26"]
        if r["spend26"] is not None:
            spend26_total += r["spend26"]
        table.append({"name": r["name"], "decision": r["decision"], "c26": num(r["c26"]), "c27": num(r["c27"]),
                      "conv": pct(r["conv"]) if r["conv"] is not None else "",
                      "leads26": num(r["leads26"]) if r["leads26"] else "", "leads27": num(r["leads27"]) if r["leads27"] is not None else "",
                      "spend26": usd(r["spend26"]) if r["spend26"] is not None else "", "spend27": usd(r["spend27"]) if r["spend27"] is not None else "",
                      "pac": r["pac"], "status": r["status"], "chip": r["chip"], "note": r["why"], "door": r["door"], "est": r["est"]})
    total_row = {"name": "Total", "c26": num(sum26), "c27": num(plan_total), "leads26": num(leads26_total) if leads26_total > 0 else "",
                 "leads27": num(leads27_total) if leads27_total > 0 else "", "spend26": usd(spend26_total), "spend27": usd(ad27_sources + fees27)}

    offs = []
    holds = []
    ons = []
    for c in checks:
        if c["status"] == "off":
            offs.append(c)
        elif c["status"] == "hold":
            holds.append(c)
        elif c["status"] == "on":
            ons.append(c)
    if len(offs) > 0:
        headline = ["The 2027 plan does not add up yet.", offs[0]["test"] + " is the biggest gap."]
    elif len(holds) > 0:
        headline = ["The 2027 plan adds up, with one thing to watch." if len(holds) == 1 else "The 2027 plan adds up, with " + num(len(holds)) + " things to watch.",
                    "Start with " + holds[0]["test"].lower() + "."]
    else:
        headline = ["The 2027 plan adds up.", "Every gap check passes."]
    findings = [{"status": "quiet", "chip": "The Goal", "text": usd(gci27) + " in GCI takes " + num(c27) + " closings at " + usd(avg) + " a deal. 2026 closed " + num(c26) + "."}]
    flagged = offs + holds
    for c in flagged[:2]:
        findings.append({"status": c["status"], "chip": None, "text": c["test"] + ": " + c["you"] + " against " + c["standard"] + ". " + c["note"]})
    for c in ons:
        if len(findings) < 3:
            findings.append({"status": "on", "chip": None, "text": c["test"] + ": " + c["you"] + " against " + c["standard"] + ". " + c["note"]})

    watch_rows = []
    for w in M["watchers"]:
        if w["key"] == "takehome" and not (want is not None and want > 0):
            continue
        watch_rows.append(w)
    seasonal = M["seasonal"]
    top3 = []
    for r in risks[:3]:
        top3.append({"key": r["key"], "title": r["title"], "text": r["text"], "tag": r["tag"], "size": r["size"]})
    passing = len(ons)
    report = {
        "report": "Plan Your 2027",
        "sample": "Sample team. Every number is made up." if M["team"]["sample"] else None,
        "meta": [{"label": "Team", "value": M["team"]["name"]}, {"label": "Baseline", "value": M["team"]["period"]},
                 {"label": "2027 GCI Goal", "value": usd(gci27)}, {"label": "Closings Needed", "value": num(c27)},
                 {"label": "Agents Planned", "value": num(agents)}],
        "headline": headline, "findings": findings, "risks": top3, "risksLabel": "Top 3 Risks",
        "estimated": M["estimated"], "lockup": "Brought to you by Amplified Impact",
        "goal": {"label": "The 2027 Goal", "finding": num(c27) + " closings gets you to " + usd(gci27) + ".",
                 "note": "The goal, worked backward into closings, leads, agents and spend." + ((" Recruiting plan: " + M["agents_plan"]) if M["agents_plan"] else ""),
                 "tiles": tiles},
        "sources": {"label": "Source By Source Plan", "finding": "Where the " + num(plan_total) + " closings come from.",
                    "note": "Each source at its own conversion and its own cost per lead. Growing a source means buying or earning the leads shown.",
                    "rows": table, "total": total_row,
                    "caption": "Spend on a source paid at closing is a fee owed only when a deal closes. It sits in cost of sale, not advertising."},
        "gapcheck": {"label": "Gap Check", "finding": num(passing) + " of " + num(len(checks)) + " checks pass.",
                     "note": "Where the plan does and does not add up. A check that could not be run says what feeds it.", "rows": checks},
        "months": {"label": "Monthly Targets",
                   "finding": (MONTHS[peak] + " is the peak at " + num(m_close[peak]) + " closings. " + MONTHS[slow] + " is the low at " + num(m_close[slow]) + ".") if seasonal
                   else "Twelve even months, about " + num(plan_total / 12) + " closings each.",
                   "note": "Shaped by when your 2026 closings landed." if seasonal
                   else "No 2026 closings by month were on file, so the year is split evenly. Add them and the months take your own shape.",
                   "rows": months, "est": E["months"], "max": top, "caption": "Lead spend is spread evenly. Leads follow the same shape as closings."},
        "budget": {"label": "Budget Changes",
                   "finding": ("Net operating income moves from " + usd(b["noi26"]) + " to " + usd(noi27) + ".") if (b["noi26"] is not None and noi27 is not None)
                   else "What the plan does to the lines on file.",
                   "note": "The plan's effect on the spend map. Shares are of 2027 GCI at the plan's own closings.", "rows": budget,
                   "caption": "" if (b["noi26"] is not None and noi27 is not None)
                   else "Company dollar, staffing and other operating cost come from Map Your Spend. Lines not on file are left out, never guessed."},
        "watch": {"label": "Who Watches This", "finding": "One name on every number.", "note": "Each number has one person who checks it and one report that feeds it.",
                  "rows": watch_rows, "hint": "Add a name"},
        "doors": {"label": "Where Each Number Came From", "finding": "Every 2026 number, and the door it came through.",
                  "note": "A connected tool, an exported report, Map Your Spend or Lead Source Review output, or an estimate typed in by hand.", "rows": M["doors"]},
        "checkin": {"label": "Monthly Check-In", "finding": "Compare actual against plan every month.",
                    "note": "Paste this into the assistant after the monthly Map Your Spend and Lead Source Review have run, or schedule it for the 6th. Attach the plan file you downloaded from this page.",
                    "prompt": M["prompt"]},
        "assumed": assumed,
        "judged": [
            {"term": "Goal To Closings", "text": "The GCI goal divided by average GCI per deal, rounded up to a whole closing."},
            {"term": "Closings To Leads", "text": "Each source's 2027 closings divided by its conversion. A source with no lead count is not sized."},
            {"term": "Leads To Spend", "text": "Leads needed times that source's cost per lead. Fees paid at closing scale with closings."},
            {"term": "The Standard", "text": "Company dollar 50% or more, advertising 5% or less, net operating income 30% or more, from the Standard Chart."},
        ],
        "closing": "A plan is a set of assumptions. Have a person check every number against your books before anyone acts on it.",
        "stamp": M["stamp"],
    }
    src_numbers = []
    for r in rows:
        src_numbers.append({"name": r["name"], "decision": r["decision"], "closings_2026": r["c26"], "closings_2027": r["c27"], "leads_2026": r["leads26"],
                            "leads_2027": r["leads27"], "spend_2026": r["spend26"], "spend_2027": r["spend27"], "paid_at_close": r["pac"],
                            "status": r["status"], "flag": r["chip"], "estimated": r["est"]})
    numbers = {
        "gci_2026": gci26, "closings_2026": c26, "agents_2026": agents26, "avg_gci_per_deal": avg, "gci_goal": gci27, "closings_goal": c27,
        "closings_planned": plan_total, "unassigned": (c27 - plan_total) if plan_total < c27 else 0, "share_total": share_total,
        "leads_2026": leads26_total, "leads_2027": leads27_total, "lead_multiple": lead_mult,
        "advertising_2026": ad26, "advertising_2027": ad27, "fees_2026": fees26, "fees_2027": fees27, "company_dollar_2027": cd27,
        "people_2027": people27, "other_2027": other27, "noi_2026": b["noi26"], "noi_2027": noi27, "take_home_2026": b["take26"], "take_home_2027": take27,
        "take_home_goal": want, "agents_target": agents, "deals_per_agent": dpa, "agent_capacity": capacity, "agents_needed": need_agents,
        "per_agent_2026": per26, "per_agent_needed": need_each, "seasonal": seasonal, "checks_passing": passing, "checks_total": len(checks),
        "monthly": monthly, "sources": src_numbers,
    }
    return {"numbers": numbers, "checks": checks, "risks_ranked": risks, "report": report}
# ---------------------------------------------------------------------------------------------
# end of the engine
# ---------------------------------------------------------------------------------------------


def door_text(o):
    if not o:
        return ""
    label = DOOR_LABEL.get(o.get("door"), "")
    return label + (": " + o["from"] if o.get("from") and o.get("door") in ("connected", "export", "report") else "")


def is_est(o):
    return bool(o) and o.get("door") == "ballpark"


def make_model(facts, answers, today=None):
    """The 2026 baseline as a model, and the owner's plan as a set of inputs."""
    b = facts.get("baseline") or {}
    org = facts.get("origins") or {}
    team = facts.get("team") or {}
    for k, label in (("closings", "2026 closings"), ("gci", "2026 GCI"), ("agents", "the agent count")):
        if not b.get(k):
            stop("The facts file has no %s. Add it with facts.py, then run again." % label)
    if not facts.get("sources"):
        stop("The facts file has no lead sources. Add at least one with facts.py source, then run again.")
    goal = answers.get("goal") or {}
    if goal.get("type") not in ("gci", "closings") or not goal.get("value") or goal["value"] <= 0:
        stop('answers.json needs a goal: {"type": "gci" or "closings", "value": a number above zero}.')
    est = {k: is_est(org.get(k)) for k in org}
    c26, gci26, agents26 = float(b["closings"]), float(b["gci"]), float(b["agents"])
    avg26 = float(b.get("avg_gci_per_deal") or gci26 / c26)
    avg = float(answers.get("avg_gci_per_deal") or avg26)
    if goal["type"] == "gci":
        c27 = ceilg(float(goal["value"]) / avg)
    else:
        c27 = rnd(goal["value"])

    # the owner's source decisions, turned into closings and then into shares of the goal
    decisions = {str(s.get("name", "")).lower(): s for s in answers.get("sources") or []}
    known = {s["name"].lower() for s in facts["sources"]}
    for name in decisions:
        if name not in known:
            stop('answers.json names a source "%s" that is not in the facts. The sources are: %s. Put a brand new source under new_sources.'
                 % (decisions[name].get("name"), ", ".join(s["name"] for s in facts["sources"])))
    cd26 = b.get("company_dollar")
    cd_rate26 = cd26 / gci26 * 100 if cd26 is not None else None
    S, plan_c, pool = [], [], []
    for s in facts["sources"]:
        d = decisions.get(s["name"].lower()) or {}
        decision = str(d.get("decision") or "keep").lower()
        if decision not in ("grow", "keep", "cut"):
            stop('The decision for "%s" must be grow, keep or cut.' % s["name"])
        n26 = int(s.get("closings") or 0)
        leads = float(s["leads"]) if s.get("leads") else None
        spend = float(s["spend"]) if s.get("spend") is not None else None
        pac = bool(s.get("paid_at_close"))
        kept_pct = None
        if s.get("kept") and n26 > 0:
            src_gci = float(s["gci"]) if s.get("gci") else n26 * avg26
            kept_pct = float(s["kept"]) / src_gci * 100
        conv26 = n26 / leads * 100 if (leads and n26 > 0) else None
        if spend is None:
            mode, cost26 = "none", None
        elif pac:
            mode, cost26 = "fee", (spend / n26 if n26 > 0 else 0.0)
        elif leads:
            mode, cost26 = "cpl", spend / leads
        else:
            mode, cost26 = "monthly", spend / 12.0
        band = s.get("band") or s.get("verdict") or ""
        off = str(s.get("verdict") or "").lower().startswith("off") or (s.get("roi") is not None and s["roi"] < 150)
        S.append({"name": s["name"], "c26": n26, "leads26": leads, "spend26": spend, "pac": pac, "kept_pct": kept_pct, "new": False,
                  "est": is_est(s.get("origin")), "door": door_text(s.get("origin")), "cost_mode": mode, "conv26": conv26, "cost26": cost26,
                  "verdict_off": bool(off), "band_lower": (band or "off").lower(), "band": band,
                  "is_sphere": str(s.get("bucket") or s["name"]).lower().startswith("sphere"), "remainder": bool(s.get("remainder")),
                  "decision": decision})
        if d.get("closings") is not None:
            plan_c.append(rnd(d["closings"]))
        elif decision == "cut":
            plan_c.append(0)
        else:
            plan_c.append(n26)
            if decision == "grow":
                pool.append(len(plan_c) - 1)
    for s in answers.get("new_sources") or []:
        if not s.get("name") or s.get("closings") is None:
            stop("Each new source needs a name and a closings target.")
        n = rnd(s["closings"])
        leads = float(s["leads"]) if s.get("leads") else None
        spend = float(s["spend"]) if s.get("spend") is not None else None
        pac = bool(s.get("paid_at_close"))
        if spend is None:
            mode, cost = "none", None
        elif pac:
            mode, cost = "fee", (spend / n if n > 0 else 0.0)
        elif leads:
            mode, cost = "cpl", spend / leads
        else:
            mode, cost = "monthly", spend / 12.0
        S.append({"name": s["name"], "c26": 0, "leads26": None, "spend26": None, "pac": pac, "kept_pct": None, "new": True, "est": False,
                  "door": "Set In The Interview", "cost_mode": mode, "conv26": None, "cost26": None, "verdict_off": False, "band_lower": "off", "band": "",
                  "is_sphere": False, "remainder": False, "decision": "new",
                  "plan_conv": (n / leads * 100 if (leads and n > 0) else None), "plan_cost": cost})
        plan_c.append(n)
    remaining = c27 - sum(plan_c)
    if remaining > 0 and pool:
        for i, add in zip(pool, spread(remaining, [S[i]["c26"] for i in pool])):
            plan_c[i] += add

    # the budget lines
    costs = {}
    for c in answers.get("costs") or []:
        line = str(c.get("line") or "").lower()
        if line not in ("advertising", "people", "other"):
            stop('A cost line must be advertising, people or other. Got "%s".' % c.get("line"))
        costs.setdefault(line, {"change": 0.0, "notes": [], "decision": "watch"})
        costs[line]["change"] += float(c.get("change") or 0)
        if c.get("note"):
            costs[line]["notes"].append(str(c["note"]))
        costs[line]["decision"] = str(c.get("decision") or costs[line]["decision"]).lower()
    cost_notes = {}
    for line, c in costs.items():
        cost_notes[line] = " ".join(c["notes"]) or ("Marked to %s in the interview." % c["decision"] if c["decision"] in ("cut", "watch") else "")

    def change(line):
        return (costs.get(line) or {}).get("change", 0.0)

    ad26_sources = sum(s["spend26"] or 0.0 for s in S if not s["pac"])
    fees26 = sum(s["spend26"] or 0.0 for s in S if s["pac"])
    ad26 = b.get("advertising")
    ad_est = est.get("advertising", False)
    if ad26 is None and ad26_sources > 0:
        ad26, ad_est = ad26_sources, True
    other_ad26 = max(0.0, (ad26 or 0.0) - ad26_sources)
    people26, other26 = b.get("people"), b.get("other")
    noi26 = cd26 - ad26 - people26 - other26 if None not in (cd26, ad26, people26, other26) else None
    leader26 = b.get("leader_commission")
    take26 = noi26 + (leader26 or 0.0) if noi26 is not None else None
    per26 = c26 / agents26

    def src_inputs(closings, total, planned):
        out = []
        for i, s in enumerate(S):
            n = closings[i]
            if s["new"]:
                conv, cost = s.get("plan_conv"), s.get("plan_cost")
            else:
                conv, cost = s["conv26"], s["cost26"]
                if s["cost_mode"] == "monthly" and planned and s["c26"] > 0:
                    cost = rnd(s["spend26"] / s["c26"] * n) / 12.0  # spend follows the closings the owner planned
            out.append({"share": (n / float(total) * 100) if total else 0.0, "conv": conv, "cost": cost})
        return out

    plan_inputs = {
        "goal_type": goal["type"], "goal_value": float(goal["value"]), "avg": avg,
        "sources": src_inputs(plan_c, c27, True),
        "agents": float((answers.get("agents") or {}).get("target") or agents26), "dpa": per26, "cd_shift": 0.0,
        "other_ad": max(0.0, other_ad26 + change("advertising")),
        "people": people26 + change("people") if people26 is not None else None,
        "other": other26 + change("other") if other26 is not None else None,
        "leader": leader26, "take_home": float(answers["owner_take_home"]) if answers.get("owner_take_home") else None,
    }
    total26 = sum(s["c26"] for s in S)
    base_inputs = {
        "goal_type": "gci", "goal_value": gci26, "avg": avg26,
        "sources": src_inputs([s["c26"] for s in S], total26, False),
        "agents": agents26, "dpa": per26, "cd_shift": 0.0, "other_ad": other_ad26, "people": people26, "other": other26,
        "leader": leader26, "take_home": plan_inputs["take_home"],
    }

    mc = b.get("monthly_closings") or {}
    by_num = [0] * 12
    for key, n in mc.items():
        try:
            by_num[int(str(key)[-2:]) - 1] += int(n or 0)
        except (ValueError, IndexError):
            pass
    seasonal = len(mc) >= 12 and sum(by_num) > 0
    any_est = any(est.values()) or any(s["est"] for s in S)
    names = {"closings": "2026 Closings", "gci": "2026 GCI", "avg_gci_per_deal": "Average GCI Per Deal", "avg_sale_price": "Average Sale Price",
             "agents": "Agent Count", "company_dollar": "Company Dollar", "advertising": "Advertising", "people": "Staffing",
             "other": "All Other Operating Cost", "leader_commission": "Leader's Own Commission", "monthly_closings": "Closings By Month"}
    values = {"closings": num(c26), "agents": num(agents26), "monthly_closings": "12 months" if seasonal else "Not given"}
    doors = []
    for k in ("closings", "gci", "avg_gci_per_deal", "avg_sale_price", "agents", "company_dollar", "advertising", "people", "other", "leader_commission", "monthly_closings"):
        if k in b and org.get(k):
            doors.append({"number": names[k], "value": values.get(k, usd(b[k]) if isinstance(b[k], (int, float)) else ""),
                          "door": door_text(org[k]), "est": is_est(org[k])})
    for s in S:
        doors.append({"number": "Source: " + s["name"], "value": ("New for 2027" if s["new"] else num(s["c26"]) + " closings"), "door": s["door"], "est": s["est"]})
    who = {str(w.get("number") or "").lower(): str(w.get("who") or "") for w in answers.get("watchers") or []}
    today = today or datetime.date.today()
    name = team.get("name") or "Your Team"
    assumed = [str(n) for n in facts.get("notes") or []]
    if answers.get("avg_gci_per_deal"):
        assumed.append("The owner set average GCI per deal for 2027 in the interview.")
    model = {
        "kind": "plan-your-2027-model",
        "team": {"name": name, "sample": bool(team.get("sample")), "period": team.get("period") or "2026"},
        "b": {"c26": c26, "gci26": gci26, "agents26": agents26, "avg26": avg26, "cd26": cd26, "cd_rate26": cd_rate26, "ad26": ad26,
              "people26": people26, "other26": other26, "leader26": leader26, "noi26": noi26, "take26": take26, "per26": per26,
              "fees26": fees26, "other_ad26": other_ad26, "total26": total26},
        "est": {"avg": bool(est.get("avg_gci_per_deal") or est.get("gci") or est.get("closings")), "agents": bool(est.get("agents")),
                "ad": bool(ad_est), "people": bool(est.get("people")), "other": bool(est.get("other")),
                "budget": bool(any(est.get(k) for k in ("company_dollar", "advertising", "people", "other", "gci", "closings")) or any(s["est"] for s in S)),
                "months": bool((not seasonal) or est.get("monthly_closings"))},
        "sources": S, "weights": [float(x) for x in by_num] if seasonal else [1.0] * 12, "seasonal": bool(seasonal),
        "cost_notes": cost_notes, "agents_plan": str((answers.get("agents") or {}).get("plan") or ""),
        "watchers": [{"key": k, "number": label, "who": who.get(k, ""), "report": rep, "cadence": cad} for k, label, rep, cad in WATCH],
        "doors": doors, "assumed": assumed,
        "estimated": {"label": "Estimated", "note": "Some of this plan is built on ballpark numbers. Each one is marked Estimated. Rerun the plan once your "
                      "Map Your Spend and Lead Source Review reports exist, and the marks come off."} if any_est else None,
        "prompt": ("Run the Plan Your 2027 monthly check-in for %s. Use last month's Map Your Spend and Lead Source Review reports and my plan file "
                   "(the scenario I downloaded from my plan page). Run checkin.py, then tell me in five lines: closings against the monthly target, GCI against plan, "
                   "lead spend against budget, the source furthest behind, and the one thing to decide this month. Do not change any numbers in the plan." % name),
        "stamp": "Plan Your 2027. Run %s." % today.strftime("%B %d, %Y").replace(" 0", " "),
        "base_inputs": base_inputs,
    }
    return model, plan_inputs


def plan_file(model, inputs, scenario="My Plan"):
    out = compute(model, inputs)
    return {"kind": "plan-your-2027-plan-file", "scenario": scenario, "team": model["team"], "model": model, "inputs": inputs,
            "numbers": out["numbers"], "checks": out["checks"], "risks_ranked": out["risks_ranked"], "report": out["report"], "warnings": []}


def build(facts, answers, today=None):
    model, inputs = make_model(facts, answers, today)
    return plan_file(model, inputs)


def main():
    ap = argparse.ArgumentParser(description="Work the 2027 plan backward from the goal.")
    ap.add_argument("facts", nargs="?")
    ap.add_argument("answers", nargs="?")
    ap.add_argument("--scenario", help="a plan file downloaded from the plan page: recompute it as it stands")
    ap.add_argument("--out", default="Plan-Your-2027-Plan-File.json")
    ap.add_argument("--as-of", help="run date, YYYY-MM-DD (default: today)")
    a = ap.parse_args()
    if a.scenario:
        if not os.path.exists(a.scenario):
            stop("There is no file at %s." % a.scenario)
        with open(a.scenario, encoding="utf-8") as f:
            sc = json.load(f)
        if not isinstance(sc.get("model"), dict) or not isinstance(sc.get("inputs"), dict):
            stop("That file is not a plan file from the plan page. It needs a model and inputs.")
        plan = plan_file(sc["model"], sc["inputs"], sc.get("scenario") or "My Plan")
    else:
        if not a.facts or not a.answers:
            stop("Pass facts.json and answers.json, or --scenario with a downloaded plan file.")
        for p in (a.facts, a.answers):
            if not os.path.exists(p):
                stop("There is no file at %s." % p)
        with open(a.facts, encoding="utf-8") as f:
            facts = json.load(f)
        with open(a.answers, encoding="utf-8") as f:
            answers = json.load(f)
        today = datetime.datetime.strptime(a.as_of, "%Y-%m-%d").date() if a.as_of else None
        plan = build(facts, answers, today)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(plan, f, indent=1, ensure_ascii=False)
    R, N = plan["report"], plan["numbers"]
    print("PLANNED: %s. Goal %s GCI, %d closings (2026: %d). Planned by source: %d." % (
        plan["team"].get("name") or "Team", usd(N["gci_goal"]), N["closings_goal"], N["closings_2026"], N["closings_planned"]))
    print("\nSOURCES:")
    for r in R["sources"]["rows"]:
        print("  [%s] %-28s %-5s 2026 %-4s 2027 %-4s leads %-6s spend %-9s %s" % (r["status"], r["name"], r["decision"], r["c26"], r["c27"], r["leads27"] or "n/a", r["spend27"] or "n/a", r["chip"]))
    print("\nGAP CHECK. Write the headline and findings from these:")
    for c in plan["checks"]:
        print("  [%s] %s: %s against %s. %s" % (c["status"], c["test"], c["you"], c["standard"], c["note"]))
    print("\nBUDGET:")
    for r in R["budget"]["rows"]:
        print("  %-26s 2026 %-11s 2027 %-11s %-10s %s" % (r["name"], r["y26"], r["y27"], r["change"], r["share27"]))
    print("\nRISKS, ranked. Pick three for the Top 3 Risks, by key. The first three are the default:")
    for i, r in enumerate(plan["risks_ranked"], 1):
        print("  %d. key=%s  %s %s" % (i, r["key"], r["title"], r["text"]))
    print("\nDEFAULT HEADLINE: %s" % " ".join(R["headline"]))
    if R["estimated"]:
        print("\nESTIMATED: some inputs are ballpark numbers. The plan marks each one and asks for a rerun once real data exists.")
    for x in R["assumed"]:
        print("ASSUMED: %s" % x)
    print("\nThe page is interactive: every input here is a slider on it. Build it, hand it over, and tell them to play with it.")
    print("Wrote %s" % os.path.abspath(a.out))


if __name__ == "__main__":
    main()
