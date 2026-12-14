# Inputs: What Each One Is And Where It Comes From

With Google Drive connected, the brief reads AI Office. Without it, the AI Implementer attaches or pastes the same things. Last verified: 2026-12-14 for the AI Office layout and the schedule steps; 2026-11-11 for the export click paths below, each with its own date.

## Where Things Live In AI Office

```
AI Office/
  How We Work, Good Work, What Needs The Owner      the brain, as Google Docs
  Brain Charter/Brain-File-<Team-Name>.json         the brain, for skills. Read this first.
  Map Your Spend/reports/Owner Note YYYY-MM         Week 1. The newest one.
  Lead Source Review/Lead-Source-Team-File-<Team-Name>.json
  Lead Desk/Lead Desk Misses YYYY-MM-DD             Week 2. The newest one.
  Morning Brief/Morning Brief YYYY-MM-DD            one Doc per weekday. This skill writes these.
  Morning Brief/inbox/                              a task export, when no task tool is connected
```

- **The Owner Note:** its "One decision" line goes to Decisions Needed, quoted. A note that says "Not run" is reported as written. A note for a month before the last full month is stale.
- **Lead Desk Misses:** the count and the standard, quoted. A data warning at its top is repeated. The by-agent tally is never repeated. More than two business days old is stale.
- **Two files with the same name:** take the newest by its modified time and say so.
- **Yesterday's brief:** the newest earlier Doc in AI Office / Morning Brief. It sets the window ("since the last brief") and feeds Did Yesterday's Three Happen?
- **Google Calendar:** today and the next business day, read only. It ties a priority to a meeting or an open hour. Private and personal events show only as "busy".

## Setting Up The Weekday Run (Once, By The AI Implementer)

Default time: weekdays at 6:40 AM in the team's time zone. Teams on Pacific time use 5:40 AM. It lands before the day starts, and it is off the top of the hour because runs that start on the hour, or between 6 and 9 AM Pacific, can start late. Over a holiday break the schedule is paused, and it does not catch up.

The brief runs on the account of whoever opens Drafts each morning. A Gmail draft pings no one, so name that one person.

Test on a real account: the prompt at the end of this file goes into a scheduled task. Before you create it, make sure the task cannot send mail or change a calendar. A task made inside a ChatGPT project cannot read that project's files, which is why the prompt points at Drive. Whether a scheduled run loads an uploaded skill is unconfirmed, so keep a copy of the skill folder in AI Office / Skills and add one line to the prompt: "If the instructions do not load, read morning-brief-instructions.md in AI Office / Skills / morning-brief and follow it."


## 1. This Week's Numbers (Any One Is Enough)

- **Lead-Source ROI summary.** The Lead-Source ROI Grok Bot template (amplifiedimpact.io/lead-source-roi) runs on the 5th of each month and saves a dated workbook, `lead-source-roi-YYYY-MM`, in Google Drive, with a short chat summary. Attach the chat summary or the workbook's Summary sheet. It is monthly: in the first days of a month, last month's report may not exist yet, which is not stale. Two months old is stale.
- **FUB Pipeline Review.** The output of the FUB Pipeline Review skill (amplifiedimpact.io/fub-pipeline-review), run on this week's Follow Up Boss exports. Attach or paste the whole output, or at least its bottom line and its "needs a decision this week" list. It is weekly: older than seven days is stale.
- **The team's weekly scorecard.** A spreadsheet, or a Ninety or Bloom Growth scorecard export (the same files L10 Meeting Prep reads). Only the latest week is used, with each measurable against the goal as the scorecard gives it.

The brief never recomputes these. It quotes them with their source and period.

## 2. The Current Task Register

One task destination, the one the team already uses. Columns the brief reads, under any of these names:

| What | Column names it recognizes |
|---|---|
| The work | Task, Task Name, Name, Title, Item |
| Owner | Owner, Assignee, Assignees, Assigned To, Responsible |
| Due date | Due, Due Date, Due Date Text, Deadline, Due By |
| Status | Status, State, Done, Completed |
| Definition of done | Done When, Definition of Done, Acceptance, Finished When |
| Source and notes | Source, Notes, Task Content, Description, Comments |
| When it was updated | Updated, Date Updated, Last Updated, Modified |

Where the export comes from:
- **ClickUp:** open the List or Table view, click Customize (upper right), then Export, then All columns, CSV, Download. ClickUp's Free Forever and Unlimited plans allow five view exports in all. Source: ClickUp Help, "Export List and Table views," https://help.clickup.com/hc/en-us/articles/6310174308631-Export-List-and-Table-views (checked 2026-11-08, as on the Perfect Week page). ClickUp writes assignees in brackets, "[Pip Larkhaven]"; that is the name.
- **Asana:** export the project to CSV from the project's menu. Asana's current menu labels were not confirmed (its help center did not load for checking on 2026-11-08); confirm in Asana's help center.
- **A Google Sheet:** File, Download, Comma-separated values (.csv). Source: Google Docs Editors Help, https://support.google.com/docs/answer/49114 (checked 2026-11-08). An Excel file attaches as it is.
- **A pasted list:** one task per line, with the owner, the due date and the status, in any order the user writes them.
- **A connector:** a ClickUp or Asana connector that is already connected is read, never written to.

## 3. One Transcript, Notes Or Email Thread (Optional)

One meeting or one thread per run, and only one the user is allowed to share. The transcript is the source of truth; an AI meeting summary (Granola, Zoom, Otter, Fathom or Teams notes) can drop an owner or change a date, so when both are attached, read the transcript. Granola labels transcript audio as "Microphone" and "System audio," not by person: work out the speaker from names and answers, and say when an owner rests on an inferred speaker.

## 4. Today's Calendar (Optional)

- **Google Calendar export (.ics):** on a computer, open Google Calendar. On the left under "My calendars," point to the calendar, click More, then Settings and sharing, then Export calendar. Source: Google Calendar Help, "Export events from your Google Calendar," https://support.google.com/calendar/answer/37111 (checked 2026-11-08). If ChatGPT won't take the .ics file, rename it to .txt.
- **A connected Google Calendar**, read only, or **today's meetings pasted** as a list.
- Today's and the next business day's events are used: to say when a decision can be made (a pipeline meeting at 10:00 AM) or that today is full. Private and personal events show only as "busy". The brief never moves, creates or declines an event.

## 5. The Team Roster (Optional)

Names and roles, from the brain when there is one, else as a CSV or pasted. It tells a team member from an outside party and matches first names to people. Without it, the brief uses the names as written and says it had no roster.

## Attaching Files

Start the chat inside this project and attach the files in the message box, or paste the text. Files that stay the same every day (the roster) can go on the project's Sources tab instead. OpenAI's help says a Project can also take Google Drive files and folders as sources by pasting a link, so the three brain Docs can be added that way. Drive added inside a project may not sync ahead of time: test on a real account, and ask one question about a new line before you trust it.

## What Not To Attach

Only what the brief needs. Leave out bank details, tax IDs, identity documents, full transaction files and personnel records. Redact a transcript's client financial details before attaching it.

## The Schedule Prompt

Fill in the blanks and paste it into the scheduled task.

```
Run the Morning Brief from Amplified Impact for [Team Name].
This is a scheduled weekday run. Nobody is here to answer questions, so ask none.

Read from Google Drive, read only:
- The brain: AI Office / Brain Charter / Brain-File-[Team-Name].json.
  If it is missing, read How We Work, Good Work and What Needs The Owner in AI Office.
- The newest Owner Note in AI Office / Map Your Spend / reports.
- The newest Lead Desk Misses in AI Office / Lead Desk.
- The newest earlier brief in AI Office / Morning Brief.
- The task list at [where the task list lives].
Read today's and the next business day's Google Calendar, read only.

Then do two things and nothing else:
1. Save the brief as a Google Doc named "Morning Brief YYYY-MM-DD" in AI Office / Morning Brief.
2. Create one Gmail draft to [the owner's email address] with the Note and a link to that Doc.

Draft only. Never send, reply to or forward an email. Never create or change a calendar
event, a task, a lead, the books or any file you did not create. Follow the
Running On A Schedule rules and put what needs a person first.
```
