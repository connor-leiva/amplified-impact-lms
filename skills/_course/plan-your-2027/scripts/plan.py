#!/usr/bin/env python3
"""
plan.py: the math of Plan Your 2027.

Works backward from the 2027 goal to closings, then to closings by lead source at 2026 conversion,
then to lead volume and lead spend by source, then to what that does to the spend map. It flags
every place the plan does not add up. Every number in the finished plan comes from here.

    python plan.py facts.json answers.json --out plan.json

facts.json comes from facts.py. answers.json holds what the owner decided in the interview:

    {
      "goal": {"type": "gci", "value": 3000000},
      "sources": [
        {"name": "Sphere", "decision": "grow"},
        {"name": "Zillow Flex / Preferred", "decision": "keep"},
        {"name": "Facebook And Instagram Ads", "decision": "cut"}
      ],
      "new_sources": [{"name": "Google Local Services Ads", "closings": 8, "leads": 400, "spend": 30000}],
      "costs": [{"line": "people", "decision": "cut", "change": -52000, "note": "One seat not refilled."}],
      "agents": {"target": 12, "plan": "Two hires by April."},
      "owner_take_home": 900000,
      "watchers": [{"number": "closings", "who": "Dana Whitlock"}]
    }

goal type is "gci" or "closings". Source decisions are grow, keep or cut; a "closings" number on a
source sets its 2027 target outright. Cost lines are advertising, people, other. Watcher numbers are
closings, sources, spend, misses, recruiting, takehome.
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
STANDARD = {"company_dollar": (50.0, "min", "50% or more"), "advertising": (5.0, "max", "5% or less"),
            "people": (10.0, "max", "About 10%"), "other": (5.0, "max", "About 5%"), "noi": (30.0, "min", "30% or more")}
LINE_NAME = {"company_dollar": "Company Dollar", "advertising": "Advertising", "fees": "Fees Paid At Closing",
             "people": "Staffing", "other": "All Other Operating Cost", "noi": "Net Operating Income", "takehome": "Owner Take-Home"}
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


def usd(n):
    if n is None:
        return "Not given"
    v = int(round(n))
    return ("-$" if v < 0 else "$") + format(abs(v), ",")


def signed(n):
    v = int(round(n))
    return ("+$" if v > 0 else "-$" if v < 0 else "$") + format(abs(v), ",")


def num(n):
    return "Not given" if n is None else format(int(round(n)), ",")


def pct(n):
    return "%.1f%%" % n


def times(n):
    return "%.1fx" % n


def ceil(n):
    return int(math.ceil(n - 1e-9))


def spread(total, weights):
    """Whole numbers that add to exactly total, in proportion to weights (largest remainder)."""
    total = int(total)
    s = float(sum(weights))
    if total <= 0 or not weights:
        return [0] * len(weights)
    if s <= 0:
        weights, s = [1.0] * len(weights), float(len(weights))
    raw = [total * w / s for w in weights]
    out = [int(math.floor(r)) for r in raw]
    order = sorted(range(len(raw)), key=lambda i: (-(raw[i] - out[i]), i))
    for i in order[: total - sum(out)]:
        out[i] += 1
    return out


def door_text(o):
    if not o:
        return ""
    label = DOOR_LABEL.get(o.get("door"), "")
    return label + (": " + o["from"] if o.get("from") and o.get("door") in ("connected", "export", "report") else "")


def is_est(o):
    return bool(o) and o.get("door") == "ballpark"


def build(facts, answers, today=None):
    b = facts.get("baseline") or {}
    org = facts.get("origins") or {}
    team = facts.get("team") or {}
    warnings, assumed = [], [str(n) for n in facts.get("notes") or []]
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
    avg = float(answers.get("avg_gci_per_deal") or b.get("avg_gci_per_deal") or gci26 / c26)
    avg_est = est.get("avg_gci_per_deal") or est.get("gci") or est.get("closings") or False
    if answers.get("avg_gci_per_deal"):
        assumed.append("Average GCI per deal for 2027 was set in the interview at %s. In 2026 it was %s." % (usd(avg), usd(b.get("avg_gci_per_deal") or gci26 / c26)))
    else:
        assumed.append("Average GCI per deal holds at the 2026 figure, %s." % usd(avg))

    # ---- 1. the goal, in closings
    if goal["type"] == "gci":
        gci27 = float(goal["value"])
        c27 = ceil(gci27 / avg)
    else:
        c27 = int(round(goal["value"]))
        gci27 = c27 * avg
    growth = (c27 / c26 - 1) * 100

    # ---- 2. closings by source
    decisions = {str(s.get("name", "")).lower(): s for s in answers.get("sources") or []}
    known = {s["name"].lower() for s in facts["sources"]}
    for name in decisions:
        if name not in known:
            stop('answers.json names a source "%s" that is not in the facts. The sources are: %s. Put a brand new source under new_sources.'
                 % (decisions[name].get("name"), ", ".join(s["name"] for s in facts["sources"])))
    rows, pool = [], []
    for s in facts["sources"]:
        d = decisions.get(s["name"].lower()) or {}
        decision = str(d.get("decision") or "keep").lower()
        if decision not in ("grow", "keep", "cut"):
            stop('The decision for "%s" must be grow, keep or cut.' % s["name"])
        n26 = int(s.get("closings") or 0)
        r = {"name": s["name"], "decision": decision, "c26": n26, "new": False, "src": s, "est": is_est(s.get("origin")), "set": False}
        if d.get("closings") is not None:
            r["c27"], r["set"] = int(round(d["closings"])), True
        elif decision == "cut":
            r["c27"] = 0
        elif decision == "keep":
            r["c27"] = n26
        else:
            r["c27"] = n26
            pool.append(r)
        rows.append(r)
    for s in answers.get("new_sources") or []:
        if not s.get("name") or s.get("closings") is None:
            stop("Each new source needs a name and a closings target.")
        rows.append({"name": s["name"], "decision": "new", "c26": 0, "c27": int(round(s["closings"])), "new": True, "set": True, "est": False,
                     "src": {"name": s["name"], "closings": 0, "leads": None, "spend": None, "paid_at_close": bool(s.get("paid_at_close")),
                             "plan_leads": s.get("leads"), "plan_spend": s.get("spend"), "origin": {"door": "interview", "from": ""}}})
    fixed = sum(r["c27"] for r in rows)
    remaining = c27 - fixed
    unassigned = 0
    if remaining > 0:
        if pool:
            for r, add in zip(pool, spread(remaining, [r["c26"] for r in pool])):
                r["c27"] += add
        else:
            unassigned = remaining
    plan_total = sum(r["c27"] for r in rows)

    # ---- 3. leads and spend by source, at 2026 conversion and 2026 cost
    leads26_total = leads27_total = 0
    ad27_sources = ad26_sources = fees26 = fees27 = 0.0
    kept27, kept_known = 0.0, True
    cd_rate26 = (b["company_dollar"] / gci26) if b.get("company_dollar") else None
    for r in rows:
        s = r["src"]
        n26, n27 = r["c26"], r["c27"]
        leads, spend = s.get("leads"), s.get("spend")
        r["leads26"], r["spend26"] = leads, spend
        r["leads27"] = r["mult"] = r["conv"] = None
        r["spend27"] = None
        r["pac"] = bool(s.get("paid_at_close"))
        if r["new"]:
            r["leads27"] = int(s["plan_leads"]) if s.get("plan_leads") else None
            r["spend27"] = float(s["plan_spend"]) if s.get("plan_spend") is not None else None
        else:
            if leads and n26 > 0:
                r["conv"] = n26 / float(leads) * 100
                r["leads27"] = ceil(n27 * float(leads) / n26)
                r["mult"] = r["leads27"] / float(leads)
                leads26_total += int(leads)
            if spend is not None:
                if n27 == 0:
                    r["spend27"] = 0.0
                elif r["leads27"] is not None and leads:
                    r["spend27"] = round(r["leads27"] * float(spend) / float(leads))
                elif n26 > 0:
                    r["spend27"] = round(float(spend) / n26 * n27)
                else:
                    r["spend27"] = float(spend)
        if r["leads27"]:
            leads27_total += r["leads27"]
        if r["pac"]:
            fees26 += spend or 0.0
            fees27 += r["spend27"] or 0.0
        else:
            ad26_sources += spend or 0.0
            ad27_sources += r["spend27"] or 0.0
        if n27 > 0:
            if s.get("kept") and n26 > 0:
                kept27 += n27 * float(s["kept"]) / n26
            elif cd_rate26 is not None:
                kept27 += n27 * avg * cd_rate26
            else:
                kept_known = False
        # status
        if r["decision"] == "cut" and n27 == 0:
            r["status"], r["chip"], r["why"] = "quiet", "Cut", "Dropped from the 2027 plan."
        elif r["new"] or (n26 == 0 and n27 > 0):
            r["status"], r["chip"] = "hold", "No Track Record"
            r["why"] = "No 2026 closings to judge it on. Treat its %d closings as a test, not a promise." % n27
        elif r["mult"] is not None and r["mult"] >= 3:
            r["status"], r["chip"] = "off", "%s The Leads" % times(r["mult"])
            r["why"] = "Needs %s leads against %s in 2026." % (num(r["leads27"]), num(leads))
        elif n27 > n26 and (str(s.get("verdict") or "").lower().startswith("off") or (s.get("roi") is not None and s["roi"] < 150)):
            r["status"], r["chip"] = "off", "Growing A Source That Is Off"
            r["why"] = "The Lead Source Review judged it %s. Fix it before adding closings to it." % (s.get("band") or s.get("verdict") or "off").lower()
        elif r["mult"] is not None and r["mult"] >= 2:
            r["status"], r["chip"] = "hold", "%s The Leads" % times(r["mult"])
            r["why"] = "Needs %s leads against %s in 2026." % (num(r["leads27"]), num(leads))
        elif n27 > n26 and r["leads27"] is None:
            r["status"], r["chip"] = "hold", "No Lead Count"
            r["why"] = "Growing by %d closings with no lead count on file, so the work behind it cannot be sized." % (n27 - n26)
        else:
            r["status"], r["chip"] = "on", "Adds Up"
            r["why"] = "Same closings as 2026." if n27 == n26 else ("Needs %s leads against %s in 2026." % (num(r["leads27"]), num(leads)) if r["leads27"] else "")

    # ---- 4. the budget
    costs = {}
    for c in answers.get("costs") or []:
        line = str(c.get("line") or "").lower()
        if line not in ("advertising", "people", "other"):
            stop('A cost line must be advertising, people or other. Got "%s".' % c.get("line"))
        costs.setdefault(line, {"change": 0.0, "notes": [], "decision": str(c.get("decision") or "watch").lower()})
        costs[line]["change"] += float(c.get("change") or 0)
        if c.get("note"):
            costs[line]["notes"].append(str(c["note"]))
        costs[line]["decision"] = str(c.get("decision") or costs[line]["decision"]).lower()

    def change(line):
        return (costs.get(line) or {}).get("change", 0.0)

    ad26 = b.get("advertising")
    ad_est = est.get("advertising", False) or any(r["est"] for r in rows if not r["pac"] and r["spend27"])
    if ad26 is None:
        ad26 = ad26_sources if ad26_sources else None
        ad_est = True
    other_ad = max(0.0, (ad26 or 0.0) - ad26_sources)
    ad27 = ad27_sources + other_ad + change("advertising") if ad26 is not None else None
    if other_ad > 0:
        assumed.append("%s of 2026 advertising is not tied to a source. It is held flat in 2027." % usd(other_ad))
    people26, other26 = b.get("people"), b.get("other")
    people27 = people26 + change("people") if people26 is not None else None
    other27 = other26 + change("other") if other26 is not None else None
    cd26 = b.get("company_dollar")
    cd27 = kept27 if (kept_known and cd26 is not None) else None
    gci_plan = gci27 * plan_total / c27 if c27 else 0.0
    noi26 = cd26 - ad26 - people26 - other26 if None not in (cd26, ad26, people26, other26) else None
    noi27 = cd27 - ad27 - people27 - other27 if None not in (cd27, ad27, people27, other27) else None
    leader = b.get("leader_commission")
    take26 = noi26 + (leader or 0.0) if noi26 is not None else None
    take27 = noi27 + (leader or 0.0) if noi27 is not None else None
    if leader and noi27 is not None:
        assumed.append("The leader's own commission holds at the 2026 figure, %s. Owner take-home is net operating income plus that commission." % usd(leader))
    budget_est = any(est.get(k) for k in ("company_dollar", "advertising", "people", "other", "gci", "closings")) or any(r["est"] for r in rows)

    def share(v, base):
        return v / base * 100 if (v is not None and base) else None

    def judge(line, s):
        if s is None or line not in STANDARD:
            return "quiet"
        bar, kind, _ = STANDARD[line]
        if (kind == "min" and s >= bar) or (kind == "max" and s <= bar):
            return "on"
        return "hold" if abs(s - bar) <= 1.0 else "off"

    budget = []
    for line, v26, v27 in (("company_dollar", cd26, cd27), ("fees", fees26 if fees26 or fees27 else None, fees27 if fees26 or fees27 else None),
                           ("advertising", ad26, ad27), ("people", people26, people27), ("other", other26, other27),
                           ("noi", noi26, noi27), ("takehome", take26, take27)):
        if v26 is None and v27 is None:
            continue
        s27 = share(v27, gci_plan)
        row = {"line": line, "name": LINE_NAME[line], "y26": usd(v26), "y27": usd(v27),
               "change": signed(v27 - v26) if None not in (v26, v27) else "", "share27": pct(s27) if s27 is not None and line != "takehome" else "",
               "standard": STANDARD[line][2] if line in STANDARD else "", "status": judge(line, s27),
               "note": " ".join((costs.get(line) or {}).get("notes", [])), "est": bool(budget_est if line not in ("people", "other") else est.get(line)),
               "v26": v26, "v27": v27}
        if line in costs and costs[line]["decision"] in ("cut", "watch") and not row["note"]:
            row["note"] = "Marked to %s in the interview." % costs[line]["decision"]
        if line == "fees":
            row["note"] = "Owed only when a deal closes. Already taken out of company dollar."
        budget.append(row)

    # ---- 5. agents
    target_agents = float((answers.get("agents") or {}).get("target") or agents26)
    per26 = c26 / agents26
    per27 = c27 / target_agents
    lift = (per27 / per26 - 1) * 100
    need_agents = ceil(c27 / per26)

    # ---- 6. the gap check
    checks = []

    def check(key, status, test, you, need, note, chip=None):
        checks.append({"key": key, "status": status, "test": test, "you": you, "standard": need, "note": note, "chip": chip})

    if plan_total == c27:
        check("closings", "on", "Closings Add Up", "%d planned" % plan_total, "%d needed" % c27, "Every closing in the goal has a source.")
    elif plan_total < c27:
        check("closings", "off", "Closings Add Up", "%d planned" % plan_total, "%d needed" % c27,
              "%d closings have no source. Mark a source to grow, or add one." % (c27 - plan_total))
    else:
        check("closings", "hold", "Closings Add Up", "%d planned" % plan_total, "%d needed" % c27,
              "The sources you kept already pass the goal by %d closings. The goal may be low." % (plan_total - c27), "Over The Goal")
    live = [r for r in rows if r["leads26"] and r["leads27"] is not None and r["c27"] > 0]
    counted26 = sum(int(r["leads26"]) for r in live)
    counted27 = sum(r["leads27"] for r in live)
    lead_mult = counted27 / float(counted26) if counted26 else None
    if lead_mult is None:
        check("leads", "quiet", "Lead Volume", "No lead counts on file", "Under 2.0x the 2026 leads",
              "The Lead Source Review adds lead counts by source. The plan sizes this once they exist.", "Not Checked Yet")
    else:
        st = "off" if lead_mult >= 3 else "hold" if lead_mult >= 2 else "on"
        check("leads", st, "Lead Volume", "%s leads, %s the 2026 count" % (num(counted27), times(lead_mult)), "Under 2.0x the 2026 leads",
              "Those same sources brought %s leads in 2026." % num(counted26))
    st = "on" if lift <= 10 else "hold" if lift <= 25 else "off"
    check("agents", st, "Agent Capacity", "%.1f closings an agent with %d agents" % (per27, target_agents), "%.1f an agent in 2026" % per26,
          ("At the 2026 pace the goal takes %d agents. The plan has %d." % (need_agents, target_agents)) if need_agents > target_agents
          else "The planned agent count covers the goal at the 2026 pace.")
    ad_share = share(ad27, gci_plan)
    if ad_share is None:
        check("advertising", "quiet", "Advertising Against The Standard", "No advertising total on file", STANDARD["advertising"][2],
              "Map Your Spend adds the advertising line. The plan checks this once it exists.", "Not Checked Yet")
    else:
        check("advertising", judge("advertising", ad_share), "Advertising Against The Standard", "%s, %s of GCI" % (usd(ad27), pct(ad_share)),
              STANDARD["advertising"][2], "2026 advertising was %s." % usd(ad26))
    want = answers.get("owner_take_home")
    if want and take27 is not None:
        short = float(want) - take27
        per_close = (cd27 / plan_total) if plan_total else 0
        if short <= 0:
            check("takehome", "on", "Owner Take-Home", usd(take27), "%s goal" % usd(want), "The plan clears the take-home goal by %s." % usd(-short))
        else:
            more = ceil(short / per_close) if per_close > 0 else 0
            check("takehome", "off", "Owner Take-Home", usd(take27), "%s goal" % usd(want),
                  "Short by %s. That is %d more closings at this plan's company dollar per closing, or the same amount in cuts." % (usd(short), more))
    elif want:
        check("takehome", "quiet", "Owner Take-Home", "Not figured yet", "%s goal" % usd(want),
              "Take-home needs company dollar, staffing and other operating cost. Map Your Spend supplies all three.", "Not Checked Yet")
    untested = sum(r["c27"] for r in rows if r["status"] == "hold" and r["chip"] == "No Track Record")
    ut_share = untested / float(c27) * 100
    check("track", "on" if ut_share <= 10 else "hold" if ut_share <= 25 else "off", "Closings With No Track Record",
          "%d closings, %s of the goal" % (untested, pct(ut_share)), "10% or less", "Closings planned from sources with no 2026 closings.")
    big = max(rows, key=lambda r: r["c27"])
    big_share = big["c27"] / float(plan_total) * 100 if plan_total else 0
    is_sphere = str(big["src"].get("bucket") or big["name"]).lower().startswith("sphere")
    if not is_sphere:
        check("concentration", "on" if big_share <= 25 else "off", "No Company Above A Quarter", "%s, %s of closings" % (big["name"], pct(big_share)),
              "25% or less", "The same test the Lead Source Review runs, on the 2027 mix.")
    else:
        others = [r for r in rows if r is not big and r["c27"] > 0]
        if others:
            nxt = max(others, key=lambda r: r["c27"])
            ns = nxt["c27"] / float(plan_total) * 100
            check("concentration", "on" if ns <= 25 else "off", "No Company Above A Quarter", "%s, %s of closings" % (nxt["name"], pct(ns)),
                  "25% or less", "The same test the Lead Source Review runs, on the 2027 mix.")

    # ---- 7. the months
    mc = b.get("monthly_closings") or {}
    by_num = [0] * 12
    for key, n in mc.items():
        try:
            by_num[int(str(key)[-2:]) - 1] += int(n or 0)
        except (ValueError, IndexError):
            pass
    seasonal = len(mc) >= 12 and sum(by_num) > 0
    weights = by_num if seasonal else [1] * 12
    m_close = spread(plan_total, weights)
    m_leads = spread(leads27_total, weights) if leads27_total else [None] * 12
    months, run = [], 0
    for i in range(12):
        run += m_close[i]
        months.append({"label": MONTHS[i], "short": MONTHS[i][:3], "closings": m_close[i], "gci": usd(gci_plan * m_close[i] / plan_total if plan_total else 0),
                       "cum": run, "leads": num(m_leads[i]) if m_leads[i] is not None else "", "spend": usd(ad27 / 12.0) if ad27 is not None else "",
                       "share26": by_num[i] if seasonal else None})
    slow = min(range(12), key=lambda i: (m_close[i], i))
    peak = max(range(12), key=lambda i: (m_close[i], -i))
    season_est = (not seasonal) or est.get("monthly_closings", False)

    # ---- 8. risks, ranked
    risks = []

    def risk(key, weight, title, text, tag, size=""):
        risks.append({"key": key, "weight": weight, "title": title, "text": text, "tag": tag, "size": size})

    by_key = {c["key"]: c for c in checks}
    sev = {"off": 100, "hold": 50}
    for r in rows:
        if r["status"] in sev and r["c27"] > 0:
            risk("source:" + r["name"], sev[r["status"]] + r["c27"], "%s: %s." % (r["name"], r["chip"].lower()),
                 "%s The plan counts on it for %d closings." % (r["why"], r["c27"]), r["name"], "%d closings" % r["c27"])
    for key, title in (("closings", "The plan is short of the goal."), ("leads", "The plan needs far more leads than 2026 brought."),
                       ("agents", "The goal outruns the agents on the plan."), ("advertising", "Advertising runs past the standard."),
                       ("takehome", "The plan misses the owner's take-home goal."), ("track", "Too much of the goal rests on untested sources."),
                       ("concentration", "One company carries more than a quarter of the plan.")):
        c = by_key.get(key)
        if c and c["status"] in sev:
            risk(key, sev[c["status"]] + (40 if key in ("closings", "takehome") else 20), title, "%s against %s. %s" % (c["you"], c["standard"], c["note"]), c["test"], c["you"])
    drop = ceil(c27 / 0.9) - c27
    risk("price", 10, "A softer market moves the closings target.",
         "The plan holds average GCI per deal at %s. If it falls 10%%, the same GCI takes %d more closings." % (usd(avg), drop), "Average GCI Per Deal", "%d closings" % drop)
    risk("season", 9, "%s is the thin month." % MONTHS[slow],
         "%s carries %d closings and %s carries %d. Fixed costs do not follow the calendar." % (MONTHS[slow], m_close[slow], MONTHS[peak], m_close[peak]),
         "Monthly Targets", "%d closings" % m_close[slow])
    risk("mix", 8, "%s is the biggest single source." % big["name"],
         "%s is %s of planned closings. A bad quarter there moves the whole year." % (big["name"], pct(big_share)), big["name"], pct(big_share))
    risks.sort(key=lambda r: -r["weight"])

    # ---- 9. the page
    any_est = any(est.values()) or any(r["est"] for r in rows)
    doors_used = []
    names = {"closings": "2026 Closings", "gci": "2026 GCI", "avg_gci_per_deal": "Average GCI Per Deal", "avg_sale_price": "Average Sale Price",
             "agents": "Agent Count", "company_dollar": "Company Dollar", "advertising": "Advertising", "people": "Staffing",
             "other": "All Other Operating Cost", "leader_commission": "Leader's Own Commission", "monthly_closings": "Closings By Month"}
    values = {"closings": num(c26), "agents": num(agents26), "monthly_closings": "12 months" if seasonal else "Not given"}
    for k in ("closings", "gci", "avg_gci_per_deal", "avg_sale_price", "agents", "company_dollar", "advertising", "people", "other", "leader_commission", "monthly_closings"):
        if k in b and org.get(k):
            doors_used.append({"number": names[k], "value": values.get(k, usd(b[k]) if isinstance(b[k], (int, float)) else ""),
                               "door": door_text(org[k]), "est": is_est(org[k])})
    for r in rows:
        if not r["new"]:
            doors_used.append({"number": "Source: " + r["name"], "value": "%d closings" % r["c26"], "door": door_text(r["src"].get("origin")), "est": r["est"]})
        else:
            doors_used.append({"number": "Source: " + r["name"], "value": "New for 2027", "door": "Set In The Interview", "est": False})

    c_goal_est = bool(avg_est) if goal["type"] == "gci" else False
    tiles = [
        {"label": "2027 GCI Goal", "value": usd(gci27), "unit": "against %s in 2026" % usd(gci26), "status": "quiet", "chip": "The Goal",
         "note": "%s%s on 2026." % ("Up " if gci27 >= gci26 else "Down ", pct(abs(gci27 / gci26 - 1) * 100)), "est": bool(goal["type"] == "closings" and avg_est)},
        {"label": "Closings Needed", "value": num(c27), "unit": "against %s in 2026" % num(c26), "status": by_key["closings"]["status"],
         "chip": by_key["closings"].get("chip") or ("Sourced" if by_key["closings"]["status"] == "on" else "Short"),
         "note": "At %s average GCI per deal. %s%s on 2026." % (usd(avg), "Up " if growth >= 0 else "Down ", pct(abs(growth))), "est": c_goal_est},
        {"label": "Leads Needed", "value": num(leads27_total) if leads27_total else "Not sized", "unit": ("%s the 2026 count" % times(lead_mult)) if lead_mult else "no lead counts on file",
         "status": by_key["leads"]["status"], "chip": by_key["leads"].get("chip"), "note": "At each source's own 2026 conversion.", "est": any(r["est"] for r in rows if r["leads27"])},
        {"label": "Agents", "value": num(target_agents), "unit": "against %s today" % num(agents26), "status": by_key["agents"]["status"], "chip": None,
         "note": "%.1f closings an agent. 2026 ran %.1f." % (per27, per26), "est": est.get("agents", False) or c_goal_est},
    ]
    if want:
        tk = by_key.get("takehome") or {}
        tiles.append({"label": "Owner Take-Home", "value": usd(take27) if take27 is not None else "Not figured", "unit": "against a %s goal" % usd(want),
                      "status": tk.get("status", "quiet"), "chip": tk.get("chip"), "note": tk.get("note", ""), "est": bool(budget_est and take27 is not None)})
    if ad27 is not None:
        tiles.append({"label": "Lead Spend", "value": usd(ad27), "unit": "%s of GCI, against %s in 2026" % (pct(ad_share), usd(ad26)), "status": by_key["advertising"]["status"],
                      "chip": None, "note": "Standard: %s of GCI." % STANDARD["advertising"][2].lower(), "est": bool(ad_est)})

    table = []
    for r in rows:
        table.append({"name": r["name"], "decision": {"grow": "Grow", "keep": "Keep", "cut": "Cut", "new": "New"}[r["decision"]],
                      "c26": num(r["c26"]), "c27": num(r["c27"]), "conv": pct(r["conv"]) if r["conv"] is not None else "",
                      "leads26": num(r["leads26"]) if r["leads26"] else "", "leads27": num(r["leads27"]) if r["leads27"] else "",
                      "spend26": usd(r["spend26"]) if r["spend26"] is not None else "", "spend27": usd(r["spend27"]) if r["spend27"] is not None else "",
                      "pac": r["pac"], "status": r["status"], "chip": r["chip"], "note": r["why"], "door": door_text(r["src"].get("origin")) if not r["new"] else "Set In The Interview",
                      "est": r["est"]})
    total_row = {"name": "Total", "c26": num(sum(r["c26"] for r in rows)), "c27": num(plan_total), "leads26": num(leads26_total) if leads26_total else "",
                 "leads27": num(leads27_total) if leads27_total else "", "spend26": usd(ad26_sources + fees26), "spend27": usd(ad27_sources + fees27)}

    offs = [c for c in checks if c["status"] == "off"]
    holds = [c for c in checks if c["status"] == "hold"]
    if offs:
        headline = ["The 2027 plan does not add up yet.", "%s is the biggest gap." % offs[0]["test"]]
    elif holds:
        headline = ["The 2027 plan adds up, with one thing to watch." if len(holds) == 1 else "The 2027 plan adds up, with %d things to watch." % len(holds),
                    "Start with %s." % holds[0]["test"].lower()]
    else:
        headline = ["The 2027 plan adds up.", "Every gap check passes."]
    findings = [{"status": "quiet", "chip": "The Goal", "text": "%s in GCI takes %d closings at %s a deal. 2026 closed %d." % (usd(gci27), c27, usd(avg), c26)}]
    for c in (offs + holds)[:2]:
        findings.append({"status": c["status"], "text": "%s: %s against %s. %s" % (c["test"], c["you"], c["standard"], c["note"])})
    if len(findings) < 3:
        for c in [c for c in checks if c["status"] == "on"][: 3 - len(findings)]:
            findings.append({"status": "on", "text": "%s: %s against %s. %s" % (c["test"], c["you"], c["standard"], c["note"])})

    who = {str(w.get("number") or "").lower(): str(w.get("who") or "") for w in answers.get("watchers") or []}
    watch_rows = [{"key": k, "number": label, "who": who.get(k, ""), "report": rep, "cadence": cad} for k, label, rep, cad in WATCH
                  if not (k == "takehome" and not want)]
    today = today or datetime.date.today()
    name = team.get("name") or "Your Team"
    prompt = ("Run the Plan Your 2027 monthly check-in for %s. Use last month's Map Your Spend and Lead Source Review reports and my plan file "
              "(Plan-Your-2027-Plan-File.json). Run checkin.py, then tell me in five lines: closings against the monthly target, GCI against plan, "
              "lead spend against budget, the source furthest behind, and the one thing to decide this month. Do not change any numbers in the plan." % name)
    est_note = None
    if any_est:
        est_note = {"label": "Estimated",
                    "note": "Some of this plan is built on ballpark numbers. Each one is marked Estimated. Rerun the plan once your Map Your Spend and Lead Source Review reports exist, and the marks come off."}
    agents_plan = str((answers.get("agents") or {}).get("plan") or "")
    report = {
        "report": "Plan Your 2027",
        "sample": "Sample team. Every number is made up." if team.get("sample") else None,
        "meta": [{"label": "Team", "value": name}, {"label": "Baseline", "value": team.get("period") or "2026"},
                 {"label": "2027 GCI Goal", "value": usd(gci27)}, {"label": "Closings Needed", "value": num(c27)},
                 {"label": "Agents Planned", "value": num(target_agents)}],
        "headline": headline, "findings": findings,
        "risks": [{"key": r["key"], "title": r["title"], "text": r["text"], "tag": r["tag"], "size": r["size"]} for r in risks[:3]],
        "risksLabel": "Top 3 Risks",
        "estimated": est_note,
        "lockup": "Brought to you by Amplified Impact",
        "goal": {"label": "The 2027 Goal", "finding": "%d closings gets you to %s." % (c27, usd(gci27)),
                 "note": "The goal, worked backward into closings, leads, agents and spend. " + (("Recruiting plan: " + agents_plan) if agents_plan else ""),
                 "tiles": tiles},
        "sources": {"label": "Source By Source Plan", "finding": "Where the %d closings come from." % plan_total,
                    "note": "Each source keeps its own 2026 conversion and its own 2026 cost per lead. Growing a source means buying or earning the leads shown.",
                    "rows": table, "total": total_row,
                    "caption": "Spend on a source paid at closing is a fee owed only when a deal closes. It sits in cost of sale, not advertising."},
        "gapcheck": {"label": "Gap Check", "finding": ("%d of %d checks pass." % (sum(1 for c in checks if c["status"] == "on"), len(checks))),
                     "note": "Where the plan does and does not add up. A check that could not be run says what feeds it.", "rows": checks},
        "months": {"label": "Monthly Targets", "finding": "%s is the peak at %d closings. %s is the low at %d." % (MONTHS[peak], m_close[peak], MONTHS[slow], m_close[slow]) if seasonal
                   else "Twelve even months, about %d closings each." % round(plan_total / 12.0),
                   "note": "Shaped by when your 2026 closings landed." if seasonal else "No 2026 closings by month were on file, so the year is split evenly. Add them and the months take your own shape.",
                   "rows": months, "est": bool(season_est), "max": max(m_close) or 1,
                   "caption": "Lead spend is spread evenly. Leads follow the same shape as closings."},
        "budget": {"label": "Budget Changes", "finding": ("Net operating income moves from %s to %s." % (usd(noi26), usd(noi27))) if None not in (noi26, noi27)
                   else "What the plan does to the lines on file.",
                   "note": "The plan's effect on the spend map. Shares are of 2027 GCI at the plan's own closings.", "rows": [{k: v for k, v in r.items() if k not in ("v26", "v27")} for r in budget],
                   "caption": "" if None not in (noi26, noi27) else "Company dollar, staffing and other operating cost come from Map Your Spend. Lines not on file are left out, never guessed."},
        "watch": {"label": "Who Watches This", "finding": "One name on every number.", "note": "Each number has one person who checks it and one report that feeds it.",
                  "rows": watch_rows, "hint": "Add a name"},
        "doors": {"label": "Where Each Number Came From", "finding": "Every 2026 number, and the door it came through.",
                  "note": "A connected tool, an exported report, Map Your Spend or Lead Source Review output, or an estimate typed in by hand.", "rows": doors_used},
        "checkin": {"label": "Monthly Check-In", "finding": "Compare actual against plan every month.",
                    "note": "Paste this into the assistant after the monthly Map Your Spend and Lead Source Review have run, or schedule it for the 6th.", "prompt": prompt},
        "assumed": assumed,
        "judged": [
            {"term": "Goal To Closings", "text": "The GCI goal divided by average GCI per deal, rounded up to a whole closing."},
            {"term": "Closings To Leads", "text": "Each source's 2027 closings divided by its own 2026 conversion. A source with no lead count is not sized."},
            {"term": "Leads To Spend", "text": "Leads needed times that source's 2026 cost per lead. Fees paid at closing scale with closings."},
            {"term": "The Standard", "text": "Company dollar 50% or more, advertising 5% or less, net operating income 30% or more, from the Standard Chart."},
        ],
        "closing": "A plan is a set of assumptions. Have a person check every number against your books before anyone acts on it.",
        "stamp": "Plan Your 2027. Run %s." % today.strftime("%B %d, %Y").replace(" 0", " "),
    }
    numbers = {
        "gci_2026": gci26, "closings_2026": c26, "agents_2026": agents26, "avg_gci_per_deal": avg, "gci_goal": gci27, "closings_goal": c27,
        "closings_planned": plan_total, "unassigned": unassigned, "leads_2026": leads26_total, "leads_2027": leads27_total, "lead_multiple": lead_mult,
        "advertising_2026": ad26, "advertising_2027": ad27, "fees_2026": fees26, "fees_2027": fees27, "company_dollar_2027": cd27,
        "people_2027": people27, "other_2027": other27, "noi_2026": noi26, "noi_2027": noi27, "take_home_2026": take26, "take_home_2027": take27,
        "take_home_goal": want, "agents_target": target_agents, "agents_needed_at_2026_pace": need_agents,
        "per_agent_2026": per26, "per_agent_2027": per27, "seasonal": seasonal,
        "monthly": [{"month": "2027-%02d" % (i + 1), "closings": m_close[i], "gci": round(gci_plan * m_close[i] / plan_total, 2) if plan_total else 0,
                     "leads": m_leads[i], "lead_spend": round(ad27 / 12.0, 2) if ad27 is not None else None} for i in range(12)],
        "sources": [{"name": r["name"], "decision": r["decision"], "closings_2026": r["c26"], "closings_2027": r["c27"], "leads_2026": r["leads26"],
                     "leads_2027": r["leads27"], "spend_2026": r["spend26"], "spend_2027": r["spend27"], "paid_at_close": r["pac"],
                     "status": r["status"], "flag": r["chip"], "estimated": r["est"]} for r in rows],
    }
    return {"team": team, "numbers": numbers, "checks": checks, "risks_ranked": risks, "report": report, "warnings": warnings}


def main():
    ap = argparse.ArgumentParser(description="Work the 2027 plan backward from the goal.")
    ap.add_argument("facts")
    ap.add_argument("answers")
    ap.add_argument("--out", default="plan.json")
    ap.add_argument("--as-of", help="run date, YYYY-MM-DD (default: today)")
    a = ap.parse_args()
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
        print("\nESTIMATED: some inputs are ballpark numbers. The plan marks each one and asks for a rerun once the reports exist.")
    for x in R["assumed"]:
        print("ASSUMED: %s" % x)
    print("\nWrote %s" % os.path.abspath(a.out))


if __name__ == "__main__":
    main()
