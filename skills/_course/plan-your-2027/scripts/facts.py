#!/usr/bin/env python3
"""
facts.py: the first step of Plan Your 2027. It builds facts.json, the 2026 baseline the plan is worked from.

Numbers can come in through five doors, and the doors can be mixed. Every figure remembers its door,
and the finished plan prints it.

    connected   pulled through a connected tool (Sisu, QuickBooks, Google Drive, a CRM)
    export      counted from a report the owner exported (a P&L, a closings list, a lead source export)
    report      read from Map Your Spend or Lead Source Review output: an HTML report or a team file
    ballpark    typed in by hand as a rough number. Printed as Estimated.
    asked       a plain fact the owner simply knows, such as the agent count

Commands (each one adds to the same facts.json, and prints what it now holds):

    python facts.py use <files or folders ...> --out facts.json
        Reads every Map Your Spend and Lead Source Review output it is given: HTML reports and
        team file JSONs, in any mix. Files are recognised by what is inside them, so names do not
        matter. A folder is searched for them.
    python facts.py tally closings.csv --date "Close Date" --gci GCI --source "Lead Source" --agent Agent --year 2026 --from "closings.csv" --out facts.json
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

DOORS = ("connected", "export", "report", "ballpark", "asked")
DOOR_LABEL = {"connected": "Connected Tool", "export": "Exported Report", "report": "Skill Report", "ballpark": "Estimated", "asked": "Asked In The Interview"}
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
    return {"team": {"name": "", "sample": False, "period": ""}, "baseline": {}, "sources": [], "origins": {}, "known_sources": {}, "notes": []}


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
    return label + (": " + o["from"] if o.get("from") and o.get("door") in ("connected", "export", "report") else "")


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


def classify(path):
    """What a file is, by what is inside it: ("spend_report" | "lead_report" | "spend_team" | "lead_team", data) or (None, None)."""
    low = path.lower()
    try:
        if low.endswith((".html", ".htm")):
            with open(path, encoding="utf-8", errors="replace") as f:
                m = DATA.search(f.read())
            if not m:
                return None, None
            R = json.loads(m.group(1))
            kind = {"Map Your Spend": "spend_report", "Lead Source Review": "lead_report"}.get(R.get("report"))
            return (kind, R) if kind else (None, None)
        if low.endswith(".json"):
            with open(path, encoding="utf-8") as f:
                J = json.load(f)
            if not isinstance(J, dict):
                return None, None
            if J.get("kind") == "lead-source-team-file" or (isinstance(J.get("history"), list) and "team" in J and "months" not in J):
                return "lead_team", J
            if isinstance(J.get("months"), dict) and isinstance(J.get("team"), dict) and any(
                    isinstance(v, dict) and ("accounts" in v or "gci" in v) for v in J["months"].values()):
                return "spend_team", J
    except (ValueError, OSError):
        return None, None
    return None, None


def note(facts, text):
    facts.setdefault("notes", [])
    if text not in facts["notes"]:
        facts["notes"].append(text)


def from_spend_team(facts, J):
    """The Map Your Spend team file: the last 12 months it holds, added up on the Standard Chart's own ranges."""
    org = origin("report", "Map Your Spend team file")
    facts["notes"] = [n for n in facts.get("notes") or [] if "% of GCI" not in n]
    keys = sorted(k for k, v in J["months"].items() if isinstance(v, dict))[-12:]
    if not keys:
        return
    tot = {"gci": 0.0, "cos": 0.0, "advertising": 0.0, "people": 0.0, "other": 0.0, "leader": 0.0}
    by_month, has_accounts, has_closings = {}, False, False
    for k in keys:
        m = J["months"][k]
        if m.get("closings") is not None:
            has_closings = True
        by_month[k] = int(m.get("closings") or 0)
        tot["leader"] += float(m.get("leader_pay") or 0)
        acc = m.get("accounts") or {}
        gci_here = 0.0
        for code, amount in acc.items():
            try:
                c, v = int(str(code)[:4]), float(amount or 0)
            except ValueError:
                continue
            has_accounts = True
            if 4000 <= c <= 4039:
                gci_here += v
            elif 5000 <= c <= 5499:
                tot["cos"] += v
            elif 6000 <= c <= 6099:
                tot["advertising"] += v
            elif 8000 <= c <= 8099:
                tot["people"] += v
            elif 6100 <= c <= 8699:
                tot["other"] += v
        tot["gci"] += gci_here if gci_here else float(m.get("gci") or 0)
    if tot["gci"] > 0:
        put(facts, "gci", round(tot["gci"], 2), org)
    if has_closings and sum(by_month.values()) > 0:
        put(facts, "closings", float(sum(by_month.values())), org)
        facts["baseline"]["monthly_closings"] = by_month
        facts["origins"]["monthly_closings"] = org
    if has_accounts and tot["gci"] > 0:
        put(facts, "company_dollar", round(tot["gci"] - tot["cos"], 2), org)
        put(facts, "advertising", round(tot["advertising"], 2), org)
        put(facts, "people", round(tot["people"], 2), org)
        put(facts, "other", round(tot["other"], 2), org)
    team = J.get("team") or {}
    if tot["leader"] > 0 and (team.get("leader") or {}).get("paid_commission", True):
        put(facts, "leader_commission", round(tot["leader"], 2), org)
    if team.get("agents"):
        put(facts, "agents", float(team["agents"]), org)
    if not facts["team"].get("name"):
        facts["team"]["name"] = team.get("name") or ""
    if not facts["team"].get("period"):
        facts["team"]["period"] = "%s to %s" % (keys[0], keys[-1])
    if team.get("sample"):
        facts["team"]["sample"] = True


def from_lead_team(facts, J):
    """The Lead Source Review team file: its latest review, every field it carries."""
    org = origin("report", "Lead Source Review team file")
    team = J.get("team") or {}
    hist = [h for h in (J.get("history") or []) if isinstance(h, dict)]
    H = hist[-1] if hist else {}
    b = facts["baseline"]
    if team.get("agents") and "agents" not in b:
        put(facts, "agents", float(team["agents"]), org)
    closings, gci = H.get("closings"), H.get("gci")
    if closings and "closings" not in b:
        put(facts, "closings", float(closings), org)
    if gci and "gci" not in b:
        put(facts, "gci", float(gci), org)
    if gci and H.get("company_dollar_pct") is not None and "company_dollar" not in b:
        put(facts, "company_dollar", round(float(gci) * float(H["company_dollar_pct"]) / 100.0), org)
        note(facts, "Company dollar is worked from the team file's %s%% of GCI." % H["company_dollar_pct"])
    if gci and H.get("advertising_pct") is not None and "advertising" not in b:
        put(facts, "advertising", round(float(gci) * float(H["advertising_pct"]) / 100.0), org)
        note(facts, "Advertising is worked from the team file's %s%% of GCI." % H["advertising_pct"])
    months = H.get("months") or H.get("by_month")
    if isinstance(months, dict) and "monthly_closings" not in b and sum(int(v or 0) for v in months.values()) > 0:
        b["monthly_closings"] = {k: int(v or 0) for k, v in months.items()}
        facts["origins"]["monthly_closings"] = org
    if not facts["team"].get("name"):
        facts["team"]["name"] = team.get("name") or ""
    if not facts["team"].get("period"):
        facts["team"]["period"] = H.get("period") or ""
    if team.get("sample"):
        facts["team"]["sample"] = True
    # sources: every count the file carries, then the two it always names, then what is left
    known = facts.setdefault("known_sources", {})
    listed = H.get("sources") or {}
    if isinstance(listed, list):
        listed = {str(x.get("name")): x for x in listed if isinstance(x, dict) and x.get("name")}
    for name, x in listed.items():
        if isinstance(x, dict):
            known[name] = {"roi": x.get("return", x.get("roi")), "verdict": x.get("verdict") or "", "bucket": x.get("bucket") or ""}
    if facts["sources"] or not closings:
        return  # a fuller source list is already on file (an HTML report or an export)

    def row(name, n, **extra):
        k = known.get(name) or {}
        r = {"name": name, "bucket": k.get("bucket", ""), "closings": int(n), "leads": None, "spend": None, "paid_at_close": False, "gci": None,
             "kept": None, "roi": k.get("roi"), "verdict": "", "band": k.get("verdict", ""), "origin": org}
        r.update(extra)
        return r

    rows, used = [], 0
    for name, x in listed.items():
        if isinstance(x, dict) and x.get("closings") is not None:
            rows.append(row(name, x["closings"], leads=x.get("leads"), spend=x.get("spend"), kept=x.get("company_dollar", x.get("kept")),
                            paid_at_close=bool(x.get("paid_at_close") or x.get("paidAtClose")), bucket=x.get("bucket") or ""))
            used += int(x["closings"])
    names = {r["name"].lower() for r in rows}
    if H.get("sphere_closings") and "sphere" not in names:
        rows.append(row("Sphere", H["sphere_closings"], bucket="Sphere"))
        used += int(H["sphere_closings"])
    top = H.get("top_company") or {}
    if top.get("name") and top.get("share") and str(top["name"]).lower() not in names and str(top["name"]).lower() != "sphere":
        n = int(round(float(closings) * float(top["share"]) / 100.0))
        n = max(0, min(n, int(closings) - used))
        pac = H.get("pay_at_close_share") is not None and abs(float(H["pay_at_close_share"]) - float(top["share"])) <= 2
        rows.append(row(str(top["name"]), n, paid_at_close=bool(pac), approx=True))
        used += n
        note(facts, "%s closings (%d) are worked from the team file's rounded share, %s%% of %d." % (top["name"], n, top["share"], int(closings)))
    rest = int(closings) - used
    if rest > 0:
        rows.append(row("All Other Sources", rest, remainder=True))
        note(facts, "The team file does not split the other %d closings by source. They are planned as one line until closings by source are added." % rest)
    facts["sources"] = rows
    facts["origins"]["sources"] = org


def gather(paths):
    """Every file under the given paths that is a Map Your Spend or Lead Source Review output."""
    found, seen = [], set()
    for p in paths:
        if os.path.isdir(p):
            cands = []
            for base, dirs, files in os.walk(p):
                dirs[:] = [d for d in dirs if not d.startswith(".") and d != "__pycache__"]
                cands += [os.path.join(base, f) for f in sorted(files) if f.lower().endswith((".html", ".htm", ".json"))]
        elif os.path.exists(p):
            cands = [p]
        else:
            stop("There is no file or folder at %s." % p)
        for c in cands:
            real = os.path.realpath(c)
            if real in seen:
                continue
            seen.add(real)
            kind, data = classify(c)
            if kind:
                found.append((kind, c, data))
    return found


def cmd_use(a):
    facts = load(a.out)
    found = gather(a.paths)
    if not found:
        print("FOUND NOTHING. None of those files is a Map Your Spend or Lead Source Review report or team file. "
              "Nothing was changed. Use another door: a connected tool, an export, or ballpark numbers.")
        show(facts)
        return
    # team files first, then the HTML reports, so the fuller report wins where both exist; newest file last within a kind
    order = {"lead_team": 0, "spend_team": 1, "spend_report": 2, "lead_report": 3}
    found.sort(key=lambda t: (order[t[0]], os.path.getmtime(t[1])))
    label = {"lead_team": "Lead Source Review team file", "spend_team": "Map Your Spend team file",
             "spend_report": "Map Your Spend report", "lead_report": "Lead Source Review report"}
    print("FOUND:")
    for kind, path, data in found:
        print("  %-30s %s" % (label[kind], path))
        if kind == "spend_team":
            from_spend_team(facts, data)
        elif kind == "lead_team":
            from_lead_team(facts, data)
        elif kind == "spend_report":
            from_spend_map(facts, data)
        else:
            from_lead_review(facts, data)
    kinds = {k for k, _, _ in found}
    if not kinds & {"spend_team", "spend_report"}:
        print("  No Map Your Spend output was among them.")
    if not kinds & {"lead_team", "lead_report"}:
        print("  No Lead Source Review output was among them.")
    save(finish(facts), a.out)
    show(facts)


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
    facts["notes"] = [n for n in facts.get("notes") or [] if "% of GCI" not in n]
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
    facts["notes"] = [n for n in facts.get("notes") or [] if "rounded share" not in n and "does not split" not in n]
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
    have = {s["name"].lower() for s in facts["sources"]}
    waiting = [n for n in (facts.get("known_sources") or {}) if n.lower() not in have]
    if waiting and any(s.get("remainder") for s in facts["sources"]):
        print("  Named in the review, with no closings count on file: %s. Ask for rough 2026 closings for each, and add them with facts.py source." % ", ".join(waiting))
    for n in facts.get("notes") or []:
        print("  NOTE: %s" % n)
    missing = [names[k] for k in ("closings", "gci", "agents") if k not in b]
    if missing or not facts["sources"]:
        print("\nSTILL NEEDED before plan.py can run: %s" % ", ".join(missing + ([] if facts["sources"] else ["at least one lead source with closings"])))
    else:
        print("\nReady for plan.py.")


def cmd_reports(a):
    facts = load(a.out)
    if not a.spend and not a.leads:
        stop("Pass --spend, --leads or both.")
    a.paths = [p for p in (a.spend, a.leads) if p]
    for p in a.paths:
        if not os.path.exists(p):
            stop("There is no file at %s." % p)
        if classify(p)[0] is None:
            read_report(p)  # stops with a plain reason
    cmd_use(a)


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
    k = {n.lower(): v for n, v in (facts.get("known_sources") or {}).items()}.get(row["name"].lower())
    if k:
        row["roi"], row["band"] = k.get("roi"), k.get("verdict") or ""
        row["bucket"] = row["bucket"] or k.get("bucket") or ""
    was = next((s for s in facts["sources"] if s["name"].lower() == row["name"].lower()), None)
    facts["sources"] = [s for s in facts["sources"] if s["name"].lower() != row["name"].lower()]
    rest = next((s for s in facts["sources"] if s.get("remainder")), None)
    if rest is not None and row["name"].lower() != "all other sources":
        rest["closings"] = max(0, rest["closings"] + (int(was["closings"]) if was else 0) - row["closings"])
        if rest["closings"] == 0:
            facts["sources"].remove(rest)
    at = facts["sources"].index(rest) if rest in facts["sources"] else len(facts["sources"])
    facts["sources"].insert(at, row)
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
    p = sub.add_parser("use", help="read every Map Your Spend and Lead Source Review report or team file in these files and folders")
    p.add_argument("paths", nargs="+")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_use)
    p = sub.add_parser("reports", help="the same as use, naming the two files")
    p.add_argument("--spend", help="the Map Your Spend HTML report")
    p.add_argument("--leads", help="the Lead Source Review HTML report")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_reports)
    p = sub.add_parser("set", help="add totals from a connected tool, an export, a ballpark, or a fact the owner was asked for")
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
