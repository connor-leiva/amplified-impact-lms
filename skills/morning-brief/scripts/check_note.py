#!/usr/bin/env python3
"""
check_note.py: style changes the wording, never the facts.

The Note is the short top of the Morning Brief, written the way the owner writes. The Page
is the full brief with its sources. This script checks that every date, number and name in
the Note is already on the Page, and stops the save if one is not.

    python check_note.py note.txt page.md --date 2026-12-16 --owner "Jordan Avery"
    python check_note.py note.txt page.md --date 2026-12-16 --owner "Jordan Avery" \\
        --html "Morning Brief 2026-12-16.html" [--team "Team Name"] [--allow Word ...]

note.txt   the Note, as plain text
page.md    the Page, in plain Markdown (headings, lists, tables, bold)
--html     when the check passes, also write the Doc: the Note on top of the Page. Upload
           that file to AI Office / Morning Brief and let Drive convert it to a Google Doc.
--allow    a greeting or sign-off word from the owner's Morning Note example that is not a
           fact ("Cheers"). Use it for style words only, never for a name or a number.

Exit 0: the Note holds nothing the Page does not. It prints the Gmail subject to use.
Exit 1: it lists each number, date or name that is not on the Page. Fix the Note, never the Page.
Standard library only.
"""
import argparse
import datetime
import html
import re
import sys

LAST_LINE = "Draft only. Nothing was sent or changed. A person presses send."
NUMBER = re.compile(r"\$?\d[\d,]*(?:[.:/]\d+)*%?")
WORD = re.compile(r"[A-Za-z][A-Za-z'\u2019]*")
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
# Words that often start a sentence or a line and name nothing.
PLAIN = set("""a an and the this that these those there here it its it's i i'm i'll we we're you your you're my me our us he she they them
one two three four five six seven eight nine ten first second third then next after before also and but or so if when while with without
for from to at by in on of as is are was were be has have had do does did not no nothing none everything anything all any each every
today tomorrow yesterday tonight morning good hi hello hey team thanks thank cheers best regards quick heads up note draft only
open closed past due decide name set call send sign review approve confirm check read book ask who what why where how which
needs need still waiting done new last full page brief morning's priorities priority decisions decision questions question items item
owner owners date dates person people nobody someone yet please see below above link doc
yes ok okay sent changed presses press a.m p.m am pm style mine yours example starter""".split())


def norm_number(tok):
    t = tok.replace(",", "").replace("$", "").rstrip("%").rstrip(".:/")
    if re.match(r"^\d+\.\d+$", t):
        t = t.rstrip("0").rstrip(".")
    return t


def numbers(text):
    return {norm_number(m) for m in NUMBER.findall(text)} - {""}


def strip_list_markers(text):
    return "\n".join(re.sub(r"^\s*(?:\d{1,2}[.)]|[-*])\s+", "", line) for line in text.splitlines())


def proper_words(text):
    """Capitalised words in the Note that could be a name, a place, a weekday or a month."""
    found = []
    for line in strip_list_markers(text).splitlines():
        for sentence in re.split(r"(?<=[.!?:])\s+", line):
            words = WORD.findall(sentence)
            for i, w in enumerate(words):
                base = re.sub(r"['\u2019]s$", "", w)
                if not base[:1].isupper() or len(base) < 2:
                    continue
                if base.lower() in PLAIN:
                    continue
                found.append(base)
    return found


def check(note, page, owner="", allow=()):
    problems = []
    page_numbers = numbers(page)
    for n in sorted(numbers(strip_list_markers(note))):
        if n not in page_numbers:
            problems.append("The number %s is in the Note and not on the Page." % n)
    page_words = {re.sub(r"['\u2019]s$", "", w).lower() for w in WORD.findall(page)}
    free = {w.lower() for w in allow}
    for part in WORD.findall(owner or ""):
        free.add(part.lower())
    seen = set()
    for w in proper_words(note):
        k = w.lower()
        if k in seen or k in free:
            continue
        seen.add(k)
        if k not in page_words:
            problems.append("\"%s\" is in the Note and not on the Page. If it is a name or a date, take it out of the Note." % w)
    if LAST_LINE not in page:
        problems.append("The Page must end with the draft-only line: \"%s\"" % LAST_LINE)
    if re.search("[%s%s]" % (chr(0x2013), chr(0x2014)), note + page):
        problems.append("There is an em or en dash. Use a comma, a colon or \"to\".")
    return problems


def subject_for(date):
    d = datetime.date.fromisoformat(date)
    return "Morning Brief: %s %s %d" % (DAYS[d.weekday()], MONTHS[d.month - 1], d.day)


def inline(text):
    t = html.escape(text)
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    return re.sub(r"(?<!\*)\*(?!\*)(.+?)\*", r"<i>\1</i>", t)


def md_to_html(md):
    out, mode, table = [], None, []

    def close():
        nonlocal mode, table
        if mode in ("ul", "ol"):
            out.append("</%s>" % mode)
        if mode == "table":
            rows = [r for r in table if not re.match(r"^\s*\|?[\s:|-]+\|?\s*$", r)]
            out.append("<table>")
            for i, r in enumerate(rows):
                cells = [c.strip() for c in r.strip().strip("|").split("|")]
                tag = "th" if i == 0 else "td"
                out.append("<tr>%s</tr>" % "".join("<%s>%s</%s>" % (tag, inline(c), tag) for c in cells))
            out.append("</table>")
            table = []
        mode = None

    for line in md.splitlines():
        if line.strip().startswith("|"):
            if mode != "table":
                close()
                mode = "table"
            table.append(line)
            continue
        m = re.match(r"^(#{1,3})\s+(.*)$", line)
        ul = re.match(r"^\s*[-*]\s+(.*)$", line)
        ol = re.match(r"^\s*\d{1,2}[.)]\s+(.*)$", line)
        if m:
            close()
            out.append("<h%d>%s</h%d>" % (len(m.group(1)) + 1, inline(m.group(2)), len(m.group(1)) + 1))
        elif ul or ol:
            want = "ul" if ul else "ol"
            if mode != want:
                close()
                out.append("<%s>" % want)
                mode = want
            out.append("<li>%s</li>" % inline((ul or ol).group(1)))
        elif not line.strip():
            close()
        else:
            close()
            out.append("<p>%s</p>" % inline(line.strip()))
    close()
    return "\n".join(out)


CSS = """body{margin:0;background:#f1f0eb;color:#0a0d0c;font:400 16px/1.55 "Geist",system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:820px;margin:0 auto;padding:32px clamp(20px,5vw,48px) 56px}
.eyebrow{font:400 12px/1.4 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.16em;text-transform:uppercase;color:#1f4d40}
h1{font-weight:500;font-size:clamp(30px,5vw,44px);line-height:1.05;letter-spacing:-.035em;margin:10px 0 6px}
.meta{color:#4d5350;font-size:15px;margin:0 0 24px}
.note{background:#0a0d0c;color:#f1f0eb;border-radius:8px;padding:clamp(20px,3vw,32px);white-space:pre-wrap;font-size:17px;line-height:1.5}
.note-label{display:block;color:#6fd3a5;margin-bottom:12px;white-space:normal}
h2{font-weight:500;font-size:24px;letter-spacing:-.025em;margin:40px 0 10px;padding-top:24px;border-top:1px solid #dad8d0}
h3{font-weight:500;font-size:18px;margin:22px 0 6px}
p{margin:8px 0}ul,ol{margin:8px 0;padding-left:22px}li{margin:6px 0}
table{width:100%;border-collapse:collapse;font-size:14.5px;margin:10px 0;display:block;overflow-x:auto}
th{text-align:left;font:400 11px/1.4 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.1em;text-transform:uppercase;color:#5e6461;padding:0 12px 8px 0;border-bottom:1px solid #7c8580}
td{padding:10px 12px 10px 0;border-bottom:1px solid #dad8d0;vertical-align:top}
.last{margin-top:36px;padding-top:16px;border-top:1px solid #7c8580;font-weight:500}
@media (prefers-color-scheme:dark){body{background:#0a0d0c;color:#f5f5f2}.eyebrow{color:#6fd3a5}.meta{color:#a3aba7}.note{background:#111614;border:1px solid #1e2522}h2{border-color:#1e2522}td{border-color:#1e2522}th{color:#a3aba7}}"""


def doc_html(note, page, date, team):
    title = "Morning Brief %s" % date
    body = page.replace(LAST_LINE, "").rstrip()
    return """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><title>%s</title><style>%s</style></head><body><main>
<span class="eyebrow">Morning Brief</span>
<h1>%s</h1>
<p class="meta">%s%s</p>
<div class="note"><span class="eyebrow note-label">The Note</span>%s</div>
%s
<p class="last">%s</p>
</main></body></html>
""" % (html.escape(title), CSS, html.escape(subject_for(date).split(": ", 1)[1] + ", " + date[:4]),
       html.escape(team + ". " if team else ""), "For the owner. The Note is the body of the Gmail draft. The Page below is the record.",
       html.escape(note.strip()), md_to_html(body), LAST_LINE)


def main():
    ap = argparse.ArgumentParser(description="Check that every date, number and name in the Note is on the Page.")
    ap.add_argument("note")
    ap.add_argument("page")
    ap.add_argument("--date", required=True, help="the brief's date, YYYY-MM-DD")
    ap.add_argument("--owner", default="")
    ap.add_argument("--team", default="")
    ap.add_argument("--allow", action="append", default=[])
    ap.add_argument("--html")
    args = ap.parse_args()
    note = open(args.note, encoding="utf-8").read()
    page = open(args.page, encoding="utf-8").read()
    problems = check(note, page, args.owner, args.allow)
    if problems:
        sys.stderr.write("STOP: the Note holds something the Page does not. Nothing was saved.\n")
        for p in problems:
            sys.stderr.write("  - %s\n" % p)
        sys.exit(1)
    print("The Note checks out: every date, number and name is on the Page.")
    print("Doc name: Morning Brief %s" % args.date)
    print("Gmail subject: %s" % subject_for(args.date))
    print("Draft body: the Note, a link to the Doc, then: %s" % LAST_LINE)
    if args.html:
        with open(args.html, "w", encoding="utf-8") as f:
            f.write(doc_html(note, page, args.date, args.team))
        print("Wrote %s" % args.html)


if __name__ == "__main__":
    main()
