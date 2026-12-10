# Course Skills

Skills taught inside the Amplified AI Accelerator. They are not in the free library: `scripts/skills.mjs` skips every folder that starts with `_`, so nothing here has a page, a catalog row or a download on the site, and nothing here is wired into a week, a step or a Kit.

| Skill | What It Does | Zip |
|---|---|---|
| Plan Your 2027 (working title) | A planning interview that turns 2026's real numbers into a 2027 plan, as one branded, interactive HTML page with a slider for every input | `downloads/plan-your-2027.zip` |

## How A Course Skill Is Built

The same pattern as Map Your Spend and Lead Source Review:

```
<name>/
  SKILL.md             what the assistant reads first
  scripts/             every number is counted here, standard library Python only
  references/          read only when SKILL.md says to
  assets/              the HTML template (never rewritten) and the sample team's files
  tests/run_tests.py   the math tests, also the install check (one of them runs the page's own math in Node against plan.py)
  sample-run/          one kept sample output, with screenshots at 1280 and 390 (not shipped)
```

The scripts do all the math. The assistant asks the questions and writes a few sentences. A build script drops those sentences into the branded template and writes one self-contained HTML file with fonts, styles and data inside it.

The template carries the same tokens, fonts and components as the Map Your Spend and Lead Source Review reports, so the three pages read as one set.

## Setup For A Learner

One zip, either assistant.

**Claude:** Settings, Capabilities, turn on code execution, then Skills, Upload Skill, and choose `plan-your-2027.zip`. Start a chat and say "Plan my 2027".

**ChatGPT:** Create a Project, upload `plan-your-2027.zip` as a project file, and put this in the Project's instructions: "Unzip plan-your-2027.zip, read SKILL.md first, and follow it. Run the scripts for every number." Start a chat in the Project and say "Plan my 2027".

To check an install, ask the assistant to run `python tests/run_tests.py` inside the skill folder. All tests should pass.

## Building And Checking

```
python3 skills/_course/build.py            # writes downloads/<name>.zip
python3 skills/_course/build.py --check    # CI: the committed zip matches its source
python3 skills/_course/plan-your-2027/tests/run_tests.py
```

Never edit a zip in `downloads/` by hand. Edit the source and rebuild. CI runs both the tests and the check.

## Copy Rules

No em dashes or en dashes anywhere, Title Case headings, "AI Implementer" and never "Operator", "the standard" and never "industry standard". The tests hold the skill's files to the first, third and fourth, and `build_plan.py` refuses a sentence that breaks the third or fourth.
