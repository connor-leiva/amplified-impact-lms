#!/usr/bin/env python3
"""
checkin.py: the monthly check-in for Plan Your 2027. Actual against plan, for one month and the year so far.

    python checkin.py plan.json --month 2027-01 --spend Map-Your-Spend-Team-2027-01.html --leads Lead-Source-Review-Team.html
    python checkin.py plan.json --month 2027-01 --closings 9 --gci 151000 --lead-spend 13800

Actuals come from next month's Map Your Spend and Lead Source Review reports, or from numbers typed in
when a report is missing. It reads the plan. It never changes it. Standard library only.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import facts as F  # noqa: E402


def usd(n):
    v = int(round(n))
    return ("-$" if v < 0 else "$") + format(abs(v), ",")


def verdict(actual, plan, higher_is_good=True):
    if plan in (None, 0) or actual is None:
        return "no plan number"
    ratio = actual / float(plan)
    if higher_is_good:
        return "ON PLAN" if ratio >= 0.95 else "WATCH" if ratio >= 0.8 else "BEHIND"
    return "ON PLAN" if ratio <= 1.05 else "WATCH" if ratio <= 1.2 else "OVER"


def main():
    ap = argparse.ArgumentParser(description="Compare one month's actuals with the 2027 plan.")
    ap.add_argument("plan")
    ap.add_argument("--month", required=True, help="YYYY-MM, a month of 2027")
    ap.add_argument("--spend", help="that month's Map Your Spend HTML report")
    ap.add_argument("--leads", help="the latest Lead Source Review HTML report")
    ap.add_argument("--closings", type=float)
    ap.add_argument("--gci", type=float)
    ap.add_argument("--lead-spend", type=float)
    ap.add_argument("--out", help="optional JSON file for the result")
    a = ap.parse_args()
    with open(a.plan, encoding="utf-8") as f:
        plan = json.load(f)
    months = {m["month"]: m for m in plan["numbers"]["monthly"]}
    if a.month not in months:
        sys.exit("CHECK-IN STOPPED. %s is not a month in the plan. Use 2027-01 to 2027-12." % a.month)
    actual = {"closings": a.closings, "gci": a.gci, "lead_spend": a.lead_spend}
    ytd = {"closings": None, "gci": None}
    came = {}
    if a.spend:
        R = F.read_report(a.spend)
        listed = {m.get("key"): m for m in (R.get("months") or {}).get("list") or []}
        if a.month not in listed:
            sys.exit("CHECK-IN STOPPED. The Map Your Spend report has no %s in it. Pass the monthly run for that month." % a.month)
        m = listed[a.month]
        for key, field in (("closings", "closings"), ("gci", "gci"), ("lead_spend", "advertising")):
            if actual[key] is None and m.get(field) is not None:
                actual[key] = float(m[field])
                came[key] = "Map Your Spend"
        year = [v for k, v in listed.items() if k and k.startswith("2027-") and k <= a.month]
        ytd["closings"] = float(sum(v.get("closings") or 0 for v in year))
        ytd["gci"] = float(sum(v.get("gci") or 0 for v in year))
    by_source = []
    if a.leads:
        R = F.read_report(a.leads)
        rows = {r.get("name", "").lower(): r for r in (R.get("explore") or {}).get("rows") or []}
        for s in plan["numbers"]["sources"]:
            r = rows.get(s["name"].lower())
            by_source.append({"name": s["name"], "plan_year": s["closings_2027"], "trailing_12": int(r["closings"]) if r else None})
    target = months[a.month]
    upto = [m for k, m in sorted(months.items()) if k <= a.month]
    plan_ytd = {"closings": sum(m["closings"] for m in upto), "gci": sum(m["gci"] for m in upto)}
    print("CHECK-IN %s for %s" % (a.month, plan["team"].get("name") or "Team"))
    lines = [("Closings", actual["closings"], target["closings"], True, False), ("GCI", actual["gci"], target["gci"], True, True),
             ("Lead spend", actual["lead_spend"], target["lead_spend"], False, True)]
    result = {"month": a.month, "lines": [], "by_source": by_source}
    for name, act, pl, good, dollars in lines:
        if act is None:
            print("  %-12s actual not given. Plan: %s" % (name, usd(pl) if dollars and pl is not None else pl))
            continue
        show = (lambda v: usd(v)) if dollars else (lambda v: "%d" % round(v))
        v = verdict(act, pl, good)
        print("  %-12s actual %-10s plan %-10s gap %-10s %s%s" % (name, show(act), show(pl) if pl is not None else "n/a",
              show(act - pl) if pl is not None else "n/a", v, "  [%s]" % came[name.lower().replace(" ", "_")] if name.lower().replace(" ", "_") in came else ""))
        result["lines"].append({"line": name, "actual": act, "plan": pl, "gap": (act - pl) if pl is not None else None, "verdict": v})
    if ytd["closings"] is not None:
        print("  Year to date: %d closings against %d planned (%s). GCI %s against %s." % (
            ytd["closings"], plan_ytd["closings"], verdict(ytd["closings"], plan_ytd["closings"]), usd(ytd["gci"]), usd(plan_ytd["gci"])))
        result["ytd"] = {"closings": ytd["closings"], "plan_closings": plan_ytd["closings"], "gci": ytd["gci"], "plan_gci": plan_ytd["gci"]}
    else:
        print("  Year to date plan: %d closings, %s GCI." % (plan_ytd["closings"], usd(plan_ytd["gci"])))
    if by_source:
        print("  By source, trailing 12 months against the 2027 plan for the year:")
        for s in by_source:
            print("    %-30s trailing 12: %-5s 2027 plan: %s" % (s["name"], s["trailing_12"] if s["trailing_12"] is not None else "not in the review", s["plan_year"]))
    behind = [l for l in result["lines"] if l["verdict"] in ("BEHIND", "OVER")]
    print("\nDECIDE: %s" % ("%s is the line furthest from plan. Decide what changes this month." % behind[0]["line"] if behind else "Nothing is far from plan. Hold course."))
    print("This reads the plan and the reports. It changes neither.")
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=1)
        print("Wrote %s" % os.path.abspath(a.out))


if __name__ == "__main__":
    main()
