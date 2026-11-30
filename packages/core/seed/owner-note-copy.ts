// SEED, NOT RUNTIME. The Owner Note words: what Weeks 1 and 2 left (`old`) and what Connor approved on Nov 30, 2026 (`next`).

const OLD_TAIL = `Then add a note, with today's date, to the top of AI Office / Owner Desk: the month, the headline, what moved more than 2 points, anything new that needs a home, the one decision, and where the report is saved. Don't change or delete anything else on the page.
If the month's files are missing, say what is missing and where to drop it in that note, and stop. Never fill a missing month with guesses. If anything else fails or looks wrong, say what you saw in the note and stop before scoring.
Read only. You may save drafts, save files in the AI Office and post to its desk pages. Never send an email. Never change the books, a lead, or anything else in a connected app. Don't change or delete any file outside AI Office / Map Your Spend, except adding your note to the top of the Owner Desk.`;

const NEW_TAIL = `Then write the owner's note: today's date, the month, the headline, what moved more than 2 points, anything new that needs a home, the one decision, and a link to that month's report.
Save the note as a Google Doc named "Owner Note YYYY-MM", for the month you ran, in AI Office / Map Your Spend / reports, next to that month's report.
Then, in the Gmail account we picked for these drafts, create a draft email to [OWNER'S EMAIL] with the subject "[TEAM NAME] Owner Note YYYY-MM", the same note as the body, and links to the report and the Owner Note. Leave it in Drafts for the owner to review. Never send it.
If the month's files are missing, say what is missing and where to drop it in that note, save the note and the draft the same way, and stop. Never fill a missing month with guesses. If anything else fails or looks wrong, say what you saw in the note and the draft, and stop before scoring.
Read only. You may save drafts, save files in the AI Office and create email drafts. Never send an email. Never change the books, a lead, or anything else in a connected app. Don't change or delete any file outside AI Office / Map Your Spend.`;

const CLAUDE_HEAD = `You are our Finance Analyst. You report to [OWNER'S NAME]. You run on a schedule with nobody watching, so follow these steps exactly.
Run the Map Your Spend monthly run for [TEAM NAME]. Use the map-your-spend skill and follow references/monthly.md. The team file is AI Office / Map Your Spend / team-file.json.
First run: if AI Office / Map Your Spend / reports has no monthly report yet, run the newest full month in the team file, using the files already in AI Office / Map Your Spend / inbox.
Every run after that: run last month. If today is before the 5th, or last month's report is already in the reports folder, reply "Nothing to run" and stop.
[Connected teams, keep this line:] After the first run, pull last month from QuickBooks and Sisu. If either doesn't answer, say so and use the files in AI Office / Map Your Spend / inbox instead.
[Export teams, keep this line:] After the first run, last month's files are in AI Office / Map Your Spend / inbox.
Map the month, score it with --month for that month, and build the report. Save the report in AI Office / Map Your Spend / reports, and save the updated team file back to AI Office / Map Your Spend.`;

const CHATGPT_HEAD = `Please set up a scheduled task that runs on the 5th of every month at 6:00 AM MT (Mountain time). Don't run it now. Each time it runs, do this:
You are our Finance Analyst. You report to [OWNER'S NAME]. You run on a schedule with nobody watching, so follow these steps exactly.
Run the Map Your Spend monthly run for [TEAM NAME]. Use the @map-your-spend skill and follow references/monthly.md. The team file is AI Office / Map Your Spend / team-file.json.
First run: if AI Office / Map Your Spend / reports has no monthly report yet, run the newest full month in the team file, using the files already in AI Office / Map Your Spend / inbox.
Every run after that: run last month. If today is before the 5th, or last month's report is already in the reports folder, reply "Nothing to run" and stop.
[Connected teams, keep this line:] After the first run, pull last month from QuickBooks and Sisu. If either doesn't answer, say so and use the files in AI Office / Map Your Spend / inbox instead.
[Export teams, keep this line:] After the first run, last month's files are in AI Office / Map Your Spend / inbox.
Map the month, score it with --month for that month, and build the report. Save the report in AI Office / Map Your Spend / reports, and save the updated team file back to AI Office / Map Your Spend.`;

/** The words Weeks 1 and 2 left, and the words Connor approved. A fresh database already holds `next` (the seed). */
export const OWNER_NOTE_COPY = {
  intro: {
    old: `This week maps twelve months of your books onto Connor's Standard Chart and hires your Finance Analyst. At the live build, you put it on a monthly schedule. After the books close each month, it puts last month's numbers on your Owner Desk.`,
    next: `This week maps twelve months of your books onto Connor's Standard Chart and hires your Finance Analyst. At the live build, you put it on a monthly schedule. After the books close each month, it saves last month's numbers as an Owner Note in AI Office / Map Your Spend / reports and leaves the same note in Gmail as a draft to the owner.`,
  },
  hireLab: {
    old: 'Hire Lab: everyone schedules the Finance Analyst, runs it once and checks the Owner Desk',
    next: 'Hire Lab: everyone schedules the Finance Analyst, runs it once and reads its Owner Note and email draft',
  },
  done: {
    old: 'The Finance Analyst is on its monthly schedule, has run once, and its first numbers are on your Owner Desk',
    next: 'The Finance Analyst is on its monthly schedule, has run once, and its first Owner Note is in AI Office / Map Your Spend / reports with an email draft to the owner',
  },
  goal: {
    old: 'Schedule the Finance Analyst and read its first numbers on your Owner Desk.',
    next: 'Schedule the Finance Analyst and read its first Owner Note and email draft.',
  },
  claudeScheduleDetail: {
    old: 'In the Claude app, set up a scheduled task and paste the prompt. Fill in the brackets and keep only the line for your team.',
    next: "In the Claude app, set up a scheduled task and paste the prompt. Fill in the brackets, including the owner's email, and keep only the line for your team.",
  },
  chatgptScheduleDetail: {
    old: 'In your AI Office project chat, paste this. Fill in the brackets, keep only the line for your team, and change the 5th if you picked another day.',
    next: "In your AI Office project chat, paste this. Fill in the brackets, including the owner's email, keep only the line for your team, and change the 5th if you picked another day.",
  },
  claudePrompt: { old: `${CLAUDE_HEAD}\n${OLD_TAIL}`, next: `${CLAUDE_HEAD}\n${NEW_TAIL}` },
  chatgptPrompt: { old: `${CHATGPT_HEAD}\n${OLD_TAIL}`, next: `${CHATGPT_HEAD}\n${NEW_TAIL}` },
  claudeRun: {
    old: "Make sure Google Drive and, for connected teams, QuickBooks and Sisu are on for the task. Click Schedule, then run it once now. Its first run uses the newest month in your team file, so you see real numbers today.",
    next: "Make sure Google Drive, Gmail and, for connected teams, QuickBooks and Sisu are on for the task. Click Schedule, then run it once now. Its first run uses the newest month in your team file, so you see real numbers today.",
  },
  deskTitle: { old: 'Read the note on your Owner Desk', next: 'Read the Owner Note and the email draft' },
  claudeDesk: {
    old: 'Open the Owner Desk. The newest note at the top has the date, the month, the headline, what moved more than 2 points, anything new that needs a home and one decision. Take a screenshot for your checkpoint.',
    next: "Open AI Office / Map Your Spend / reports. The Owner Note for the month has the date, the month, the headline, what moved more than 2 points, anything new that needs a home, the one decision and a link to the report. Then open Drafts in the Gmail account you picked: the same note is there, addressed to the owner. Read it, and send it yourself if you want it in the owner's inbox. Take a screenshot of the Owner Note for your checkpoint.",
  },
  chatgptDesk: {
    old: "Open the Owner Desk. The newest note at the top has the date, the month, the headline, what moved more than 2 points, anything new that needs a home and one decision. Take a screenshot for your checkpoint. If the note came back in ChatGPT but isn't on the Owner Desk, paste it at the top yourself and tell us at office hours.",
    next: "Open AI Office / Map Your Spend / reports. The Owner Note for the month has the date, the month, the headline, what moved more than 2 points, anything new that needs a home, the one decision and a link to the report. Then open Drafts in the Gmail account you picked: the same note is there, addressed to the owner. Read it, and send it yourself if you want it in the owner's inbox. Take a screenshot of the Owner Note for your checkpoint. If the note came back in ChatGPT but isn't in the folder, or there's no draft, check Google Drive and Gmail are on, ask the same chat to save the note and draft the email for that month, and tell us at office hours.",
  },
  aboutFirst: {
    old: 'Your Finance Analyst is Map Your Spend on a monthly schedule. After the books close, it maps last month with the map you confirmed, shows what moved, and puts the numbers on your Owner Desk with one decision for the owner.',
    next: 'Your Finance Analyst is Map Your Spend on a monthly schedule. After the books close, it maps last month with the map you confirmed, shows what moved, and saves an Owner Note with one decision for the owner. The same note waits in Gmail as a draft to the owner.',
  },
  aboutSecond: {
    old: 'It reads and drafts. It never changes the books, and it never fills a missing month with guesses.',
    next: 'It reads and drafts. It never sends an email, it never changes the books, and it never fills a missing month with guesses.',
  },
  noteTitle: { old: 'What Lands on the Owner Desk', next: 'What the Owner Note Says' },
  noteBody: {
    old: "A short note with the date, at the top of the page. The full report is saved in AI Office / Map Your Spend / reports.",
    next: 'A short Google Doc named Owner Note and the month, for example Owner Note 2026-11, saved next to that month\'s report in AI Office / Map Your Spend / reports. The same note waits in Gmail Drafts, addressed to the owner, with links to the report and the note. It never sends itself.',
  },
  reportRow: ['Report', "A link to that month's report in AI Office / Map Your Spend / reports"] as const,
  reportsCell: { old: "Each month's report", next: "Each month's report and Owner Note" },
  checkpoint: {
    old: 'Upload a screenshot of the note on your Owner Desk before the next live build on Wed, Dec 9, 2026 at 12:00 PM MT. The signed seat card comes in through the form.',
    next: "Upload a screenshot of the Finance Analyst's first Owner Note before the next live build on Wed, Dec 9, 2026 at 12:00 PM MT / 1:00 PM CT. The signed seat card comes in through the form.",
  },
  produces: {
    old: "Last month's numbers at the top of the Owner Desk, with the date: the headline, what moved more than 2 points, anything new that needs a home and one decision. The monthly report and the updated team file are saved in AI Office / Map Your Spend",
    next: "Last month's numbers in a dated Owner Note saved in AI Office / Map Your Spend / reports, and the same note as a Gmail draft to the owner: the headline, what moved more than 2 points, anything new that needs a home and one decision. The monthly report and the updated team file are saved in AI Office / Map Your Spend",
  },
  cantDo: {
    old: 'Change the books, or fill a missing month with guesses. It says what is missing and stops',
    next: 'Send an email, change the books, or fill a missing month with guesses. It drafts, says what is missing and stops',
  },
  gmailTitle: 'Turn on Gmail for the drafts',
  claudeGmail: "Owner and AI Implementer, decide together which Gmail account the drafts land in: the owner's, so the owner sees them, or a shared one you both check. Then, in Claude, open Settings, then Connectors, and connect that account. The Finance Analyst only creates drafts. It never sends.",
  chatgptGmail: "Owner and AI Implementer, decide together which Gmail account the drafts land in: the owner's, so the owner sees them, or a shared one you both check. Then, in ChatGPT, connect the Gmail app with that account. The Finance Analyst only creates drafts. It never sends, and ChatGPT asks before any send.",
} as const;
