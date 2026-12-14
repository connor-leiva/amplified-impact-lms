# Platforms: Saving, Linking And Setup

Last verified: 2026-12-14. Claude's steps were checked against Anthropic's help pages for the Google Workspace connectors and scheduled tasks. OpenAI's help pages would not load for checking, so every ChatGPT step below is marked "test on a real account".

Drive is the brain's home on both platforms. The Project is a mirror. A scheduled run can read Drive and cannot count on Project files.

## Where Each File Goes

```
AI Office/
  About My Business                        Week 0. Read, never edited.
  How We Work                              Google Doc
  Good Work                                Google Doc
  What Needs The Owner                     Google Doc
  Brain Charter/
    Brain-File-<Team-Name>.json
    Brain-Charter-<Team-Name>.html
    inbox/                                 where the team drops what the skill could not reach
  Morning Brief/
    Morning Brief YYYY-MM-DD               Google Doc, one per weekday (the morning-brief skill writes these)
```

## Saving With The Drive Connector

1. Find the AI Office folder. If Brain Charter or Brain Charter / inbox does not exist, create the folder.
2. Create each of the three pages from its `.html` file with the content type `text/html` and let Drive convert it, so it becomes a Google Doc. Title it exactly How We Work, Good Work or What Needs The Owner.
3. Create the Brain File with the content type `application/json` and the report with `text/html`, both with conversion turned off, in AI Office / Brain Charter.
4. Record every new Drive id: `python scripts/brain_file.py set brain.json --file how_we_work=<id> --file good_work=<id> --file owner_rules=<id> --file report=<id>`. Save the Brain File last so it holds the ids.
5. On a later run, update a file in place only when this connector created it and Drive says it can be edited. Otherwise create a new copy with the date in its name and tell the AI Implementer, in one line, to swap the Project link.

Never edit, move or delete a file this skill did not create. With no Drive connection, hand over the five files and say where each one goes.

## Claude

**Install, once.** The AI Implementer turns on code execution (Settings, Capabilities), then uploads `brain-charter.zip` under Skills.

**Run.** In a chat inside the AI Office Project, type "Run Brain Charter". The owner answers the permission card and walks away for about ten minutes, then comes back, answers the cards, picks the examples and signs pages.

**Link the three Docs into the Project, once.** In the Project's files, click the plus button, choose Google Drive, and pick How We Work, Good Work and What Needs The Owner. A linked Google Doc stays current with Drive. Claude cannot add Project files by itself, so a person does this step.

**Two cautions.** Find is a long run, so progress is saved after every source and "keep going" picks up where it stopped. In a shared Project, linking Drive files is turned off, so the three files are uploaded by hand after each change.

**The Morning Brief schedule** is set up from the morning-brief skill, which carries the schedule prompt. Turn off the Gmail tools that send, reply and forward, and the Calendar tools that create or change events, in the chat that creates the schedule.

## ChatGPT (Test On A Real Account)

Every step in this section is unconfirmed until it has been run once on a real ChatGPT account.

**Install.** Upload the same zip under Plugins, then Skills, if the account has skill upload. If it does not, add the skill's files to the AI Office ChatGPT Project, paste `chatgpt/project-instructions.txt` into the Project's instructions, and start with "Read SKILL.md first, then run Brain Charter". No custom GPT: OpenAI's retirement date for them was December 11, 2026.

**Connect.** Gmail, Calendar and Drive under Settings, then Plugins. Each person connects their own Google account.

**Run.** The same way. The cards arrive as numbered text and the owner answers "1A 2C 3: weekly".

**Save.** If the account can save to Drive, the same folder layout. If it cannot, the skill hands over five files and the AI Implementer drags them into AI Office in Drive.

**Put the brain into the Project.** OpenAI's help says a ChatGPT Project can take Google Drive files and folders as sources by pasting a link. Paste the link to each of the three Docs, or to the AI Office folder, into the Project's sources. Drive added inside a project may not sync ahead of time, so after any change to the brain, open the Project and check that it reads the new line before trusting it. Test on a real account.

**Scheduled runs.** A task made inside a ChatGPT project cannot read that project's files, which is why every skill points at Drive. Whether a scheduled run loads an uploaded skill is unconfirmed.

## Whose Seat Runs It

Connections belong to one person, so it matters whose account runs each step.

| Step | Best Seat | On The Other Seat |
|---|---|---|
| Kitchen Pass | Either | Works the same |
| Calendar | The owner's | Works if the owner shares their calendar with the AI Implementer |
| Mail Pass | The owner's | Skipped. Good Work comes from Drive documents, the inbox folder and the starters. |
| Confirm | The owner answers, on any seat | An AI Implementer's answers are saved under their name, and pages stay unsigned until the owner signs |
| The daily Morning Brief | Whoever opens Drafts each morning | A Gmail draft pings no one, so setup names that one person |
