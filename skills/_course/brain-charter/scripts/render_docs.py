#!/usr/bin/env python3
"""
render_docs.py: prints the three brain pages from the Brain File, in a fixed layout.

    python render_docs.py brain.json --out out/

Writes, for each of How We Work, Good Work and What Needs The Owner:
    <Name>.html   upload this to AI Office with the Drive connector. Drive converts it to a Google Doc.
    <Name>.txt    the same page as plain text, for a chat handover when Drive is not connected.

The layout never changes: one label per line, the tag on the next line in square brackets.
That is what lets a person fix a line by typing over it, and lets a later run read it back.
Standard library only.
"""
import argparse
import datetime
import html
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import brain_file as bf  # noqa: E402

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def nice_date(iso):
    try:
        d = datetime.date.fromisoformat(str(iso)[:10])
    except (ValueError, TypeError):
        return str(iso or "")
    return "%s %d, %d" % (MONTHS[d.month - 1], d.day, d.year)


def src_name(brain, sid):
    s = bf.source_by_id(brain, sid)
    return s["name"] if s else "a person"


def tag(brain, line):
    st = line["status"]
    if st == "found":
        return "[Found: %s, %s]" % (src_name(brain, line.get("source")), line.get("where", ""))
    if st == "guessed":
        b = line.get("because", "")
        return "[Guessed: %s]" % (b[:1].lower() + b[1:]).rstrip(".")
    if st == "conflict":
        return "[Conflict: \"%s\" (%s) or \"%s\" (%s)]" % (
            line["a"]["text"], src_name(brain, line["a"].get("source")), line["b"]["text"], src_name(brain, line["b"].get("source")))
    if st == "missing":
        return "[Missing: %s]" % line.get("question", "")
    word = {"confirmed": "Confirmed", "corrected": "Corrected", "not_yet": "Not Yet, said"}[st]
    seat = " (AI Implementer, not the owner)" if line.get("seat") else ""
    return "[%s by %s%s, %s]" % (word, line.get("by", ""), seat, nice_date(line.get("on")))


def box_labels(page):
    if page["key"] == "who_we_are":
        return [(k, n) for k, n, _q in bf.WHO_BOXES]
    if page["key"] == "team_and_roles":
        return [(k, n) for k, n, _q in bf.TEAM_BOXES]
    return bf.PART_BOXES


def slot_info(key):
    for k, name, page, week in bf.SLOTS:
        if k == key:
            return name, page, week
    return key, None, None


class Doc(object):
    """Collects a page once and prints it as text and as simple HTML."""

    def __init__(self, title):
        self.title = title
        self.items = [("h1", title)]

    def add(self, kind, *parts):
        self.items.append((kind,) + parts)

    def text(self):
        out = []
        for it in self.items:
            k = it[0]
            if k == "h1":
                out.append(it[1])
            elif k == "h2":
                out += ["", it[1] if len(it) < 3 or not it[2] else "%-42s %s" % (it[1], it[2])]
            elif k == "p":
                out.append(it[1])
            elif k == "line":
                out.append("%s: %s" % (it[1], it[2]))
                out.append("  " + it[3])
            elif k == "li":
                out.append("- " + it[1])
            elif k == "quote":
                out += ["  " + l for l in it[1].split("\n")]
            elif k == "table":
                out.append(" | ".join(it[1]))
                out += [" | ".join(str(c) for c in row) for row in it[2]]
        return "\n".join(out) + "\n"

    def html(self):
        e = html.escape
        out = ["<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>%s</title></head><body>" % e(self.title)]
        in_list = False
        for it in self.items:
            k = it[0]
            if in_list and k != "li":
                out.append("</ul>")
                in_list = False
            if k == "h1":
                out.append("<h1>%s</h1>" % e(it[1]))
            elif k == "h2":
                extra = " <span style=\"color:#5e6461;font-weight:normal\">%s</span>" % e(it[2]) if len(it) > 2 and it[2] else ""
                out.append("<h2>%s%s</h2>" % (e(it[1]), extra))
            elif k == "p":
                out.append("<p>%s</p>" % e(it[1]))
            elif k == "line":
                out.append("<p><b>%s:</b> %s<br><span style=\"color:#5e6461\">%s</span></p>" % (e(it[1]), e(it[2]), e(it[3])))
            elif k == "li":
                if not in_list:
                    out.append("<ul>")
                    in_list = True
                out.append("<li>%s</li>" % e(it[1]))
            elif k == "quote":
                out.append("<blockquote>%s</blockquote>" % e(it[1]).replace("\n", "<br>"))
            elif k == "table":
                out.append("<table border=\"1\" cellpadding=\"6\" style=\"border-collapse:collapse\"><tr>%s</tr>" % "".join("<th>%s</th>" % e(h) for h in it[1]))
                for row in it[2]:
                    out.append("<tr>%s</tr>" % "".join("<td>%s</td>" % e(str(c)) for c in row))
                out.append("</table>")
        if in_list:
            out.append("</ul>")
        out.append("</body></html>")
        return "\n".join(out) + "\n"


def gate_line(brain):
    g = brain["gate"]
    return "Ready For Morning Brief: %d of %d." % (g["passed"], g["of"])


def how_we_work(brain):
    d = Doc("How We Work")
    conf = brain["run"].get("last_confirm")
    who = brain["team"].get("owner") or "the owner"
    d.add("p", "%s. %s %s" % (brain["team"]["name"], ("Last confirmed %s by %s." % (nice_date(conf), who)) if conf else "Draft. Not confirmed yet.", gate_line(brain)))
    d.add("p", "To fix a line, type over it here or tell your AI \"fix the brain\".")
    for page in brain["pages"]:
        signed = page.get("signed")
        d.add("h2", page["name"], "Signed: %s" % ("%s, %s" % (signed["by"], nice_date(signed["on"])) if signed else "not yet"))
        for key, label in box_labels(page):
            line = page["lines"][key]
            d.add("line", label, line.get("text", ""), tag(brain, line))
        if page["key"] == "who_we_are":
            b = brain.get("brand") or {}
            if b.get("status") not in (None, "missing"):
                colors = ", ".join("%s %s" % (c.get("name", "Color"), c.get("hex", "")) for c in b.get("colors") or []) or "none found"
                word = {"guessed": "Guessed: read from the website, not confirmed", "confirmed": "Confirmed", "corrected": "Corrected"}[b["status"]]
                d.add("line", "Brand", "Colors: %s. Fonts: %s. Logo: %s" % (colors, ", ".join(b.get("fonts") or []) or "none found", b.get("logo_url") or "none found"),
                      "[%s%s]" % (word, (" by %s, %s" % (b["by"], nice_date(b["on"]))) if b.get("by") else ""))
                for c in b.get("corrections") or []:
                    d.add("li", "Owner's fix: " + c)
        if page["key"] == "team_and_roles":
            d.add("p", "People")
            d.add("table", ["Name", "Role"], [[p["name"], p.get("role") or "[role not found]"] for p in brain["people"]])
            d.add("p", "AI Employee Roster. One row for each AI employee. It gains a row every week.")
            d.add("table", ["Name", "Job", "Person In Charge", "Runs When", "Status", "Last Checked"],
                  [[r["name"], r.get("job", ""), r.get("in_charge", "Nobody yet"), r.get("runs_when", ""), r.get("status", ""), nice_date(r.get("last_checked"))]
                   for r in brain["ai_employees"]] or [["None yet", "", "", "", "", ""]])
        if "slot" in page:
            name, _p, week = slot_info(page["slot"])
            g = bf.picked(brain, page["slot"])
            if g:
                d.add("p", "Good Work Example: %s. See Good Work, %s." % (g["title"], name))
            else:
                d.add("p", "Good Work Example: none yet.%s" % (" Comes in Week %d." % week if week and week > 3 else ""))
            d.add("p", "Where It Lives: %s" % (", ".join(page.get("where_it_lives") or []) or "no connected tool found"))
    d.add("h2", "Lines We Never Cross", "")
    d.add("p", "Every AI employee reads these before it writes anything.")
    for l in brain["lines_never_cross"]:
        if l["status"] == "struck":
            continue
        word = {"proposed": "Proposed, not confirmed yet", "kept": "Kept", "added": "Added"}[l["status"]]
        d.add("li", "%s   [%s%s]" % (l["text"], word, (" by %s, %s" % (l["by"], nice_date(l["on"]))) if l.get("by") else ""))
    struck = [l for l in brain["lines_never_cross"] if l["status"] == "struck"]
    if struck:
        d.add("p", "Struck by the owner: %s" % "; ".join("%s (%s, %s)" % (l["id"], l["by"], nice_date(l["on"])) for l in struck))
    return d


def good_work(brain):
    d = Doc("Good Work")
    d.add("p", "One real example for each kind of work. AI copies the style. It never copies the facts.")
    for key, name, page, week in bf.SLOTS:
        g = bf.picked(brain, key)
        pname = bf.page_of(brain, page)["name"].split(" (")[0]
        if not g:
            d.add("h2", name, "Empty.%s" % (" Comes in Week %d." % week if week and week > 3 else ""))
            continue
        d.add("h2", name, pname)
        if g["status"] == "starter":
            d.add("p", "Starter, picked by %s, %s. Swap it for a real note when you have one you like." % (g["picked_by"], nice_date(g["picked_on"])))
        else:
            d.add("p", "Picked by %s, %s.%s" % (g["picked_by"], nice_date(g["picked_on"]),
                                               (" From an email sent %s." % nice_date(g["dated"])) if g.get("dated") else ""))
        d.add("p", "Copy this:")
        for c in g.get("copy_this") or []:
            d.add("li", c)
        d.add("p", "The example:")
        d.add("quote", g["text"])
    v = brain.get("voice") or {}
    d.add("h2", "How We Sound", "")
    if v.get("status") in (None, "missing"):
        d.add("p", "[Missing: no sent mail was read, so there is no voice profile yet.]")
    else:
        word = {"guessed": "Guessed: drafted from sent mail, not confirmed", "confirmed": "Confirmed", "corrected": "Corrected"}[v["status"]]
        d.add("p", "[%s%s]" % (word, (" by %s, %s" % (v["by"], nice_date(v["on"]))) if v.get("by") else ""))
        for label, key in (("Tone", "tone"), ("Openers", "openers"), ("Sign-Offs", "signoffs"), ("Words We Use", "words_used"),
                           ("Words Never Seen", "words_never_seen")):
            d.add("line", label, "; ".join(v.get(key) or []) or "none found", "[From %s]" % src_name(brain, v.get("source")))
        for c in v.get("corrections") or []:
            d.add("li", "Owner's fix: " + c)
        for i, smp in enumerate(v.get("samples") or [], 1):
            d.add("p", "Sample %d (names and details swapped for placeholders):" % i)
            d.add("quote", smp)
    return d


def owner_rules(brain):
    d = Doc("What Needs The Owner")
    d.add("p", "%s. The Morning Brief reads this page every weekday." % brain["team"]["name"])
    groups = (("always", "Always Bring Me"), ("only_when", "Only When"), ("leave_out", "Leave Out Of My Brief"))
    for key, name in groups:
        d.add("h2", name, "")
        rows = [r for r in brain["owner_rules"] if r.get("group") == key]
        for r in rows:
            d.add("li", "%s   [%s %s]" % (r["text"], r.get("status", "confirmed").capitalize(), nice_date(r.get("on"))))
        if not rows:
            d.add("p", "None yet.")
    d.add("h2", "Ask Them First", "")
    for k, name, _w, _s in bf.PARTS:
        line = bf.page_of(brain, k)["lines"]["in_charge"]
        short = name.split(" (")[0]
        if line["status"] in ("found", "confirmed", "corrected"):
            d.add("li", "%s: %s" % (short, line["text"]))
        elif line["status"] == "not_yet":
            d.add("li", "%s: nobody yet, so it comes to the owner" % short)
        else:
            d.add("li", "%s: not confirmed yet" % short)
    b = brain.get("baseline")
    if b:
        d.add("h2", "Baseline", "")
        d.add("p", "Morning sort today: %s. The owner's own estimate, asked %s. Asked again in Week 8." % (b["morning_minutes"], nice_date(b["asked_on"])))
    return d


def main():
    ap = argparse.ArgumentParser(description="Print the three brain pages from the Brain File.")
    ap.add_argument("brain")
    ap.add_argument("--out", default=".")
    args = ap.parse_args()
    brain = bf.rescore(bf.load(args.brain))
    if not os.path.isdir(args.out):
        os.makedirs(args.out)
    for doc in (how_we_work(brain), good_work(brain), owner_rules(brain)):
        for ext, body in ((".html", doc.html()), (".txt", doc.text())):
            for label, rx in bf.BANNED:
                if rx.search(body):
                    bf.die("%s holds %s. Fix the line in the Brain File." % (doc.title, label))
            path = os.path.join(args.out, doc.title + ext)
            with open(path, "w", encoding="utf-8") as f:
                f.write(body)
            print("Wrote %s" % path)
    print("Next: python redact.py check on every file, then save them to AI Office.")


if __name__ == "__main__":
    main()
