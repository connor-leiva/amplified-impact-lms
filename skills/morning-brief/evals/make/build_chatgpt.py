"""Writes the ChatGPT Project version (chatgpt/) from the Claude skill, so the two never drift.

Run from anywhere: python3 skills/morning-brief/evals/make/build_chatgpt.py
- chatgpt/instructions.md: SKILL.md's body, with the file names a Project uses and no mention of
  Claude, SKILL.md or references/. The Note check is done by hand there: a Project holds no script.
- chatgpt/morning-brief-rules.md: references/brief-rules.md as it is.
- chatgpt/morning-brief-inputs.md: references/inputs.md, with ChatGPT's setup and the schedule prompt.
- chatgpt/morning-brief-brain.md: references/brain-contract.md as it is.
chatgpt/paste.txt is written by hand (1,000 characters or fewer).
"""

import re
from pathlib import Path

SKILL = Path(__file__).resolve().parents[2]


def swap(text: str, old: str, new: str) -> str:
    if old not in text:
        raise SystemExit(f"build_chatgpt: expected text not found: {old[:60]}")
    return text.replace(old, new)


def cut(text: str, start: str, end: str, new: str = "") -> str:
    """Replace everything from `start` up to (not including) `end`."""
    if start not in text or end not in text.split(start, 1)[1]:
        raise SystemExit(f"build_chatgpt: cannot cut from {start[:40]} to {end[:40]}")
    head, rest = text.split(start, 1)
    return head + new + end + rest.split(end, 1)[1]


def instructions() -> str:
    body = (SKILL / "SKILL.md").read_text().split("---\n", 2)[2]
    body = swap(
        body,
        "# Morning Brief\n",
        "# Morning Brief: Instructions\n\nVersion 2.0, by Amplified Impact. Follow these instructions for every request in this project. "
        "The other files in this project are `morning-brief-rules.md` (the rules for owners, dates, the top three, decisions and the open list), "
        "`morning-brief-inputs.md` (what each input is, where it lives in AI Office, and the schedule prompt) and `morning-brief-brain.md` "
        "(what to read from the brain).\n",
    )
    body = body.replace("`references/inputs.md`", "`morning-brief-inputs.md`")
    body = body.replace("`references/brief-rules.md`", "`morning-brief-rules.md`")
    body = body.replace("`references/brain-contract.md`", "`morning-brief-brain.md`")
    body = swap(body, " and `assets/schedule-prompt.txt`", "")
    body = cut(
        body,
        "- **Style changes the wording, never the facts.**",
        "- **No Morning Note picked yet:**",
        "- **Style changes the wording, never the facts.** Every date, number and name in the Note must already be on the Page. "
        "Before saving, check the Note against the Page line by line and say in What I Used that you did. If one is not on the Page, "
        "fix the Note, never the Page.\n",
    )
    body = swap(body, "from the HTML file `check_note.py` wrote ", "")
    body = swap(body, "Subject in Title Case, as the script prints it:", "Subject in Title Case:")
    body = swap(body, "is checked by `check_note.py`", "is checked") if "is checked by `check_note.py`" in body else body
    body = body.split("## Running This In Any Assistant")[0] + (
        "## In This Project\n\nThe brief arrives as plain text. Saving to Google Drive and creating a Gmail draft are reported to work "
        "in ChatGPT and are untested here: if either is not available, give the brief in the chat and say which of the two writes did "
        "not happen. Never send in its place.\n\nNot for a pass over email and meetings, planning the week, the weekly L10 agenda, the "
        "pipeline review itself, or putting tasks into a task tool. Say this project isn't built for those.\n\n"
        "No em dashes or en dashes anywhere in the brief or the note.\n"
    )
    body = body.replace("The risk this skill guards against", "The risk this project guards against")
    body = body.replace("edits a file this skill did not create", "edits a file this project did not create")
    body = body.replace("This skill writes these.", "This project writes these.")
    body = re.sub(r"\bthis skill\b", "this project", body)
    for banned in ("references/", "Claude", "SKILL.md", "check_note", "assets/"):
        if banned in body:
            raise SystemExit(f"build_chatgpt: instructions still mention {banned}")
    return body.lstrip("\n")


def inputs() -> str:
    text = (SKILL / "references" / "inputs.md").read_text()
    text = swap(text, " (Anthropic's help pages for the Google Workspace connectors and scheduled tasks)", "")
    text = cut(text, "In Claude:\n", "In ChatGPT (test on a real account):", "")
    text = swap(text, "In ChatGPT (test on a real account): the same prompt goes into a scheduled task.",
                "Test on a real account: the prompt at the end of this file goes into a scheduled task. Before you create it, make sure "
                "the task cannot send mail or change a calendar.")
    text = swap(text, 'add one line to the prompt: "If the skill does not load, read SKILL.md in AI Office / Skills / morning-brief and follow it."',
                'add one line to the prompt: "If the instructions do not load, read morning-brief-instructions.md in AI Office / Skills / morning-brief and follow it."')
    text = cut(text, "Claude has its own built-in skill named morning.", "\n## 1.", "")
    text = swap(text, "3. Paste `assets/schedule-prompt.txt`, fill in its blanks, and pick the time.\n", "") if "3. Paste `assets/schedule-prompt.txt`" in text else text
    text = swap(text, " If Claude won't take the .ics file, rename it to .txt.", " If ChatGPT won't take the .ics file, rename it to .txt.")
    text = swap(
        text,
        'In Claude, click "+" in the chat box, then "Add files or photos." Source: Claude Help Center, "Upload files to Claude," '
        "https://support.claude.com/en/articles/8241126-uploading-files-to-claude (checked 2026-11-08).",
        "Start the chat inside this project and attach the files in the message box, or paste the text. Files that stay the same "
        "every day (the roster) can go on the project's Sources tab instead. OpenAI's help says a Project can also take Google Drive "
        "files and folders as sources by pasting a link, so the three brain Docs can be added that way. Drive added inside a project "
        "may not sync ahead of time: test on a real account, and ask one question about a new line before you trust it.",
    )
    prompt = (SKILL / "assets" / "schedule-prompt.txt").read_text()
    prompt = prompt.replace("Run the morning-brief skill from Amplified Impact", "Run the Morning Brief from Amplified Impact")
    prompt = prompt.replace("Follow the skill's\nRunning On A Schedule rules", "Follow the\nRunning On A Schedule rules")
    text += "\n## The Schedule Prompt\n\nFill in the blanks and paste it into the scheduled task.\n\n```\n" + prompt + "```\n"
    for banned in ("Claude", "SKILL.md", "assets/"):
        if banned in text:
            raise SystemExit(f"build_chatgpt: inputs still mention {banned}")
    return text


def brain() -> str:
    text = (SKILL / "references" / "brain-contract.md").read_text()
    if "Claude" in text:
        raise SystemExit("build_chatgpt: the brain contract mentions Claude")
    return text


if __name__ == "__main__":
    out = SKILL / "chatgpt"
    (out / "instructions.md").write_text(instructions())
    (out / "morning-brief-rules.md").write_text((SKILL / "references" / "brief-rules.md").read_text().replace(
        "is checked by `check_note.py`, and a miss stops the save", "is checked against the Page before saving, and a miss stops the save"))
    (out / "morning-brief-inputs.md").write_text(inputs())
    (out / "morning-brief-brain.md").write_text(brain())
    print("wrote", out)
