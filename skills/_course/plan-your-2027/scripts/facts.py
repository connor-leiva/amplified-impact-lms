#!/usr/bin/env python3
"""
facts.py: the first step of Plan Your 2027. It builds facts.json, the 2026 baseline the plan is worked from.

Numbers can come in through five doors, and the doors can be mixed. Every figure remembers its door,
and the finished plan prints it.

    connected   pulled through a connected tool (Sisu, QuickBooks, a CRM)
    export      counted from a report the owner exported (a P&L, a closings list, a lead source export)
    report      read from a Map Your Spend or Lead Source Review HTML report
    ballpark    typed in by hand as a rough number. Printed as Estimated.

Commands (each one adds to the same facts.json, and prints what it now holds):

    python facts.py reports --spend Map-Your-Spend-Team.html --leads Lead-Source-Review-Team.html --out facts.json
    python facts.py tally closings.csv --date "Close Date" --gci GCI --source "Lead Source" --agent Agent --year 2026 --door export --from "closings.csv" --out facts.json
    python facts.py set --door connected --from QuickBooks --advertising 192000 --people 312000 --out facts.json
    python facts.py source --door ballpark --name "Open Houses" --closings 15 --leads 600 --spend 24000 --out facts.json
    python facts.py team --name "Northline Realty Team" --out facts.json
    python facts.py show facts.json

Standard library only.
"""
import argparse
import csv
import html
import json
import os
import re
import sys

DOORS = ("connected", "export", "report", "ballpark")
DOOR_LABEL = {"connected": "Connected Tool", "export": "Exported Report", "report": "Skill Report", "ballpark": "Estimated"}
NUMBERS = ["closings", "gci", "avg_gci_per_deal", "avg_sale_price", "agents", "company_dollar", "advertising",
           "people", "other", "leader_commission"]
DATA = re.compile(r'<script type="application/json" id="report-data">(.*?)</script>', re.S)
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def stop(msg):
    sys.stderr.write("FACTS STOPPED. %s\n" % msg)
    sys.exit(1)


def load(path):
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return {"team": {"name": "", "sample": False, "period": ""}, "baseline": {}, "sources": [], "origins": {}}


def save(facts, path):
    out_dir = os.path.dirname(os.path.abspath(path))
    if not os.path.isdir(out_dir):
        os.makedirs(out_dir)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(facts, f, indent=1, ensure_ascii=False)
    print("Wrote %s" % os.path.abspath(path))


def origin(door, source):
    if door not in DOORS:
        stop("--door must be one of: %s." % ", ".join(DOORS))
    return {"door": door, "from": (source or "").strip()}


def origin_text(o):
    if not o:
        return ""
    label = DOOR_LABEL.get(o.get("door"), "")
    return label + (": " + o["from"] if o.get("from") and o.get("door") != "ballpark" else "")


def money(text):
    """'$1,236,000' or '45.5%' or '1,000' to a number. None when it is not one."""
    if text is None or isinstance(text, bool):
        return None
    if isinstance(text, (int, float)):
        return float(text)
    t = str(text).replace(",", "").replace("$", "").replace("%", "").replace("−", "-").strip()
    mult = 1.0
    if t[-1:] in ("M", "m"):
        mult, t = 1e6, t[:-1]
    elif t[-1:] in ("K", "k"):
        mult, t = 1e3, t[:-1]
    try:
        return float(t) * mult
    except ValueError:
        return None


def put(facts, key, value, org):
    if value is None:
        return
    facts["baseline"][key] = value
    facts["origins"][key] = org


def read_report(path):
    if not os.path.exists(path):
        stop("There is no file at %s." % path)
    with open(path, encoding="utf-8", errors="replace") as f:
        page = f.read()
    m = DATA.search(page)
    if not m:
        stop("%s is not a Map Your Spend or Lead Source Review report: it has no report data inside. "
             "Ask for the HTML file the skill wrote, not a PDF or a screenshot." % os.path.basename(path))
    try:
        return json.loads(html.unescape(m.group(1)) if "&quot;" in m.group(1) else m.group(1))
    except ValueError:
        stop("The report data in %s could not be read. Ask the owner to rerun that skill and send the new file." % os.path.basename(path))


def meta(report, label):
    for m in report.get("meta") or []:
        if m.get("label") == label:
            return m.get("value")
    return None


def from_spend_map(facts, R):
    """Map Your Spend: where each number sits in the report it writes."""
    if R.get("report") != "Map Your Spend":
        stop("The --spend file says it is '%s'. Pass the Map Your Spend report here." % R.get("report"))
    org = origin("report", "Map Your Spend")
    base = (R.get("whatif") or {}).get("base") or {}
    rows = {r.get("name"): r for r in (R.get("map") or {}).get("rows") or []}

    def row_amount(name):
        return money((rows.get(name) or {}).get("amount"))

    put(facts, "gci", base.get("gci") or row_amount("Gross Commission Income"), org)
    put(facts, "company_dollar", base.get("cd") or row_amount("Company Dollar"), org)
    put(facts, "advertising", base.get("advertising") if base.get("advertising") is not None else row_amount("Advertising"), org)
    put(facts, "people", base.get("people") if base.get("people") is not None else row_amount("Salaries, Wages And Contract Labor"), org)
    put(facts, "other", base.get("other") if base.get("other") is not None else row_amount("All Other Operating Cost"), org)
    leader = (R.get("whatif") or {}).get("leader") or {}
    if leader.get("amount"):
        put(facts, "leader_commission", leader["amount"], org)
    months = (R.get("months") or {}).get("list") or []
    by_month = {m["key"]: int(m.get("closings") or 0) for m in months if m.get("key")}
    closings = money(meta(R, "Closings"))
    if by_month and sum(by_month.values()) > 0:
        facts["baseline"]["monthly_closings"] = by_month
        facts["origins"]["monthly_closings"] = org
        closings = float(sum(by_month.values()))
    put(facts, "closings", closings, org)
    if not facts["team"].get("name"):
        facts["team"]["name"] = meta(R, "Team") or ""
    facts["team"]["period"] = facts["team"].get("period") or meta(R, "Period") or ""
    if R.get("sample"):
        facts["team"]["sample"] = True
    lines = []
    for name, key in (("Company Dollar", "company_dollar"), ("Advertising", "advertising"),
                      ("Salaries, Wages And Contract Labor", "people"), ("All Other Operating Cost", "other"),
                      ("Total Operating Cost", "operating"), ("Net Operating Income", "noi")):
        r = rows.get(name)
        if r:
            lines.append({"line": key, "name": name, "amount": money(r.get("amount")), "share": money(r.get("share")),
                          "standard": r.get("standard") or "", "status": r.get("status") or ""})
    if lines:
        facts["spend_lines"] = lines


def from_lead_review(facts, R):
    """Lead Source Review: where each number sits in the report it writes."""
    if R.get("report") != "Lead Source Review":
        stop("The --leads file says it is '%s'. Pass the Lead Source Review report here." % R.get("report"))
    org = origin("report", "Lead Source Review")
    W = R.get("whatif") or {}
    rows = (R.get("explore") or {}).get("rows") or []
    price = {r.get("name"): (r.get("v") or {}) for r in (R.get("price") or {}).get("rows") or []}
    if not rows:
        stop("The Lead Source Review report has no sources in it. Ask the owner to rerun the review with closings by source.")
    sources = []
    for r in rows:
        v = price.get(r.get("name")) or {}
        closings = int(r.get("closings") or 0)
        sources.append({
            "name": r.get("name"), "bucket": r.get("bucket") or "", "closings": closings,
            "leads": r.get("leads") if r.get("leads") is not None else v.get("leads"),
            "spend": r.get("spend") if r.get("spend") is not None else v.get("spend"),
            "paid_at_close": bool(r.get("paidAtClose")),
            "gci": r.get("gci"), "kept": r.get("kept"),
            "roi": r.get("roi"), "verdict": r.get("verdict") or "", "band": r.get("band") or "",
            "origin": org,
        })
    facts["sources"] = sources
    facts["origins"]["sources"] = org
    base = facts["baseline"]
    if "closings" not in base:
        put(facts, "closings", float(W.get("n") or sum(s["closings"] for s in sources)), org)
    if "gci" not in base:
        put(facts, "gci", money(W.get("gci")), org)
    if "company_dollar" not in base:
        put(facts, "company_dollar", money(W.get("cd")), org)
    if "advertising" not in base:
        put(facts, "advertising", money(W.get("adv")), org)
    if "monthly_closings" not in base:
        E = R.get("explore") or {}
        keys = E.get("months") or []
        totals = [0] * len(keys)
        for b in E.get("byMonth") or []:
            for i, n in enumerate(b.get("counts") or []):
                if i < len(totals):
                    totals[i] += int(n or 0)
        if keys and sum(totals) > 0:
            base["monthly_closings"] = dict(zip(keys, totals))
            facts["origins"]["monthly_closings"] = org
    if not facts["team"].get("name"):
        facts["team"]["name"] = meta(R, "Team") or ""
    facts["team"]["period"] = facts["team"].get("period") or meta(R, "Period") or ""
    if R.get("sample"):
        facts["team"]["sample"] = True


def finish(facts):
    """Average GCI per deal is always worked out here when it was not given."""
    b = facts["baseline"]
    if "avg_gci_per_deal" not in b and b.get("gci") and b.get("closings"):
        b["avg_gci_per_deal"] = round(b["gci"] / b["closings"], 2)
        doors = {(facts["origins"].get(k) or {}).get("door") for k in ("gci", "closings")}
        facts["origins"]["avg_gci_per_deal"] = (
            {"door": "ballpark", "from": ""} if "ballpark" in doors else facts["origins"].get("gci"))
    return facts


def show(facts):
    b = facts["baseline"]
    print("\nFACTS for %s%s" % (facts["team"].get("name") or "(no team name yet)", " (sample, made-up numbers)" if facts["team"].get("sample") else ""))
    names = {"closings": "2026 closings", "gci": "GCI", "avg_gci_per_deal": "Average GCI per deal", "avg_sale_price": "Average sale price",
             "agents": "Agents", "company_dollar": "Company dollar", "advertising": "Advertising", "people": "Staffing",
             "other": "All other operating cost", "leader_commission": "Leader's own commission"}
    for k in NUMBERS:
        if k in b:
            v = b[k]
            shown = ("%s" % int(v)) if k in ("closings", "agents") else "$%s" % format(int(round(v)), ",")
            print("  %-26s %-14s [%s]" % (names[k], shown, origin_text(facts["origins"].get(k))))
        else:
            print("  %-26s %-14s" % (names[k], "not given"))
    mc = b.get("monthly_closings")
    print("  %-26s %s" % ("Closings by month", ("%d months [%s]" % (len(mc), origin_text(facts["origins"].get("monthly_closings")))) if mc else "not given (the plan spreads months evenly)"))
    print("  Sources:")
    for s in facts["sources"]:
        print("    %-30s closings %-4s leads %-6s spend %-9s%s [%s]" % (
            s["name"], s.get("closings"), s.get("leads") if s.get("leads") is not None else "n/a",
            ("$%s" % format(int(s["spend"]), ",")) if s.get("spend") is not None else "n/a",
            " paid at closing" if s.get("paid_at_close") else "", origin_text(s.get("origin"))))
    if not facts["sources"]:
        print("    none yet")
    missing = [names[k] for k in ("closings", "gci", "agents") if k not in b]
    if missing or not facts["sources"]:
        print("\nSTILL NEEDED before plan.py can run: %s" % ", ".join(missing + ([] if facts["sources"] else ["at least one lead source with closings"])))
    else:
        print("\nReady for plan.py.")


def cmd_reports(a):
    facts = load(a.out)
    if not a.spend and not a.leads:
        stop("Pass --spend, --leads or both.")
    if a.spend:
        from_spend_map(facts, read_report(a.spend))
    if a.leads:
        from_lead_review(facts, read_report(a.leads))
    save(finish(facts), a.out)
    show(facts)


def cmd_set(a):
    facts = load(a.out)
    org = origin(a.door, getattr(a, "from"))
    for k in NUMBERS:
        v = getattr(a, k)
        if v is not None:
            if v < 0:
                stop("--%s cannot be negative." % k.replace("_", "-"))
            put(facts, k, v, org)
    if a.monthly:
        parts = [p.strip() for p in a.monthly.split(",")]
        if len(parts) != 12:
            stop("--monthly needs 12 numbers, January to December, separated by commas.")
        facts["baseline"]["monthly_closings"] = {"2026-%02d" % (i + 1): int(float(p)) for i, p in enumerate(parts)}
        facts["origins"]["monthly_closings"] = org
    if a.monthly_lead_spend is not None:
        put(facts, "advertising", a.monthly_lead_spend * 12, org)
    save(finish(facts), a.out)
    show(facts)


def cmd_source(a):
    facts = load(a.out)
    org = origin(a.door, getattr(a, "from"))
    if a.closings < 0:
        stop("--closings cannot be negative.")
    row = {"name": a.name.strip(), "bucket": a.bucket or "", "closings": int(a.closings), "leads": a.leads, "spend": a.spend,
           "paid_at_close": bool(a.paid_at_close), "gci": None, "kept": a.kept, "roi": None, "verdict": "", "band": "", "origin": org}
    facts["sources"] = [s for s in facts["sources"] if s["name"].lower() != row["name"].lower()] + [row]
    doors = {(s.get("origin") or {}).get("door") for s in facts["sources"]}
    facts["origins"]["sources"] = org if len(doors) == 1 else {"door": "ballpark" if doors == {"ballpark"} else "export", "from": "mixed"}
    save(finish(facts), a.out)
    show(facts)


def cmd_team(a):
    facts = load(a.out)
    if a.name:
        facts["team"]["name"] = a.name
    if a.period:
        facts["team"]["period"] = a.period
    if a.sample:
        facts["team"]["sample"] = True
    save(facts, a.out)
    show(facts)


def cmd_tally(a):
    """One row per closing: counts closings, GCI, sources, months and agents for one year."""
    facts = load(a.out)
    org = origin(a.door, getattr(a, "from") or os.path.basename(a.file))
    with open(a.file, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        stop("%s has no rows." % a.file)
    for col in [c for c in (a.date, a.gci, a.source, a.agent) if c]:
        if col not in rows[0]:
            stop("There is no column named '%s'. The columns are: %s." % (col, ", ".join(rows[0].keys())))
    n, gci, by_source, by_month, agents, skipped = 0, 0.0, {}, {}, set(), 0
    for r in rows:
        d = (r.get(a.date) or "").strip()
        m = re.search(r"(\d{4})-(\d{1,2})-\d{1,2}", d) or None
        if m:
            year, month = int(m.group(1)), int(m.group(2))
        else:
            m = re.search(r"(\d{1,2})/\d{1,2}/(\d{2,4})", d)
            if not m:
                skipped += 1
                continue
            month, year = int(m.group(1)), int(m.group(2))
            year += 2000 if year < 100 else 0
        if year != a.year:
            continue
        n += 1
        if a.gci:
            gci += money(r.get(a.gci)) or 0.0
        if a.source:
            key = (r.get(a.source) or "").strip() or "No Source Given"
            by_source[key] = by_source.get(key, 0) + 1
        by_month["%d-%02d" % (year, month)] = by_month.get("%d-%02d" % (year, month), 0) + 1
        if a.agent and (r.get(a.agent) or "").strip():
            agents.add(r[a.agent].strip())
    if n == 0:
        stop("No closings dated %d were found in %s. Check the --date column and the --year." % (a.year, a.file))
    put(facts, "closings", float(n), org)
    if a.gci:
        put(facts, "gci", round(gci, 2), org)
    facts["baseline"]["monthly_closings"] = {"%d-%02d" % (a.year, i): by_month.get("%d-%02d" % (a.year, i), 0) for i in range(1, 13)}
    facts["origins"]["monthly_closings"] = org
    if agents:
        put(facts, "agents", float(len(agents)), org)
    if by_source:
        known = {s["name"].lower(): s for s in facts["sources"]}
        for name, count in sorted(by_source.items(), key=lambda kv: -kv[1]):
            if name.lower() in known:
                known[name.lower()]["closings"] = count
                known[name.lower()]["origin"] = org
            else:
                facts["sources"].append({"name": name, "bucket": "", "closings": count, "leads": None, "spend": None, "paid_at_close": False,
                                         "gci": None, "kept": None, "roi": None, "verdict": "", "band": "", "origin": org})
        facts["origins"]["sources"] = org
    print("Counted %d closings dated %d. Rows with no readable date: %d." % (n, a.year, skipped))
    save(finish(facts), a.out)
    show(facts)


def main():
    ap = argparse.ArgumentParser(description="Build facts.json, the 2026 baseline for Plan Your 2027.")
    sub = ap.add_subparsers(dest="cmd")
    p = sub.add_parser("reports", help="read Map Your Spend and Lead Source Review HTML reports")
    p.add_argument("--spend", help="the Map Your Spend HTML report")
    p.add_argument("--leads", help="the Lead Source Review HTML report")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_reports)
    p = sub.add_parser("set", help="add totals from a connected tool, an export, or a ballpark")
    p.add_argument("--door", required=True, choices=DOORS)
    p.add_argument("--from", default="", help='where it came from, for example "QuickBooks" or "P&L 2026.pdf"')
    for k in NUMBERS:
        p.add_argument("--" + k.replace("_", "-"), dest=k, type=float)
    p.add_argument("--monthly", help="12 closings counts, January to December, comma separated")
    p.add_argument("--monthly-lead-spend", type=float, help="rough lead spend a month. Stored as 12 times this.")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_set)
    p = sub.add_parser("source", help="add or replace one lead source")
    p.add_argument("--door", required=True, choices=DOORS)
    p.add_argument("--from", default="")
    p.add_argument("--name", required=True)
    p.add_argument("--bucket", default="")
    p.add_argument("--closings", required=True, type=float)
    p.add_argument("--leads", type=float)
    p.add_argument("--spend", type=float, help="2026 spend on this source, in dollars")
    p.add_argument("--kept", type=float, help="company dollar this source brought in, in dollars")
    p.add_argument("--paid-at-close", action="store_true", help="the fee is only owed when a deal closes (Zillow Flex and the like)")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_source)
    p = sub.add_parser("team", help="set the team name")
    p.add_argument("--name")
    p.add_argument("--period")
    p.add_argument("--sample", action="store_true")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_team)
    p = sub.add_parser("tally", help="count a closings export, one row per closing")
    p.add_argument("file")
    p.add_argument("--date", required=True)
    p.add_argument("--gci")
    p.add_argument("--source")
    p.add_argument("--agent")
    p.add_argument("--year", type=int, default=2026)
    p.add_argument("--door", default="export", choices=DOORS)
    p.add_argument("--from", default="")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_tally)
    p = sub.add_parser("show", help="print what a facts file holds")
    p.add_argument("file")
    p.set_defaults(fn=lambda a: show(load(a.file)))
    a = ap.parse_args()
    if not getattr(a, "fn", None):
        ap.print_help()
        sys.exit(2)
    a.fn(a)


if __name__ == "__main__":
    main()
