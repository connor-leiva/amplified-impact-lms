// SEED, NOT RUNTIME. Connor, Nov 30, 2026, on the Finance Analyst's monthly note: "This is good". The Owner Desk
// page came out of Week 0 on Nov 24, so the monthly run no longer posts there. It saves a Google Doc named
// "Owner Note YYYY-MM" in AI Office / Map Your Spend / reports and creates a Gmail draft to the owner, which it
// never sends. The owner and the AI Implementer pick that Gmail account together during the build.
//
// Weeks 1 and 2 were loaded once (`weeks-1-2-steps-v1.ts`). This step, once, on Week 1 only, writes the approved
// words where a record still holds what that load left:
//   - the week intro and the Hire Lab row, on both paths
//   - step 5's done-when, goal and the line under the title, both paths' items and accordions, and a new
//     "Turn on Gmail for the drafts" item (Each of you: the checklist role for the Owner and the AI Implementer
//     together) placed before "Schedule the Finance Analyst" and added to that item's dependencies
//   - step 6's checkpoint item, and the seat card's Produces and Can't Do (the card the step 6 table reads)
// A field that no longer holds those words was edited in the Week Builder. It is left as it is and named.
// Items are matched by id. Nothing else changes. Nothing is published or scheduled.

import { isWeekModule } from '../src/course';
import type { AccordionBlock, CheckBlock, PathBlock } from '../src/course-types';
import type { RichText } from '../src/rich-text';
import type { AIEmployee, Db, Step } from '../src/types';
import type { DataChange, DataSkip, DataStepOutcome } from './data-step';
import { OWNER_NOTE_COPY } from './owner-note-copy';

export const OWNER_NOTE_V1 = '2026-11-30-owner-note';

const WEEK_ID = 'accelerator-week-1';

/** Compared by their words: case, curly apostrophes, punctuation and spacing aside. */
const words = (s: string): string => s.normalize('NFKC').replace(/[‘’]/g, "'").toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const sentence = (goal: string): string => goal.trim().replace(/\.$/, '');

const PATHS = ['claude', 'chatgpt'] as const;
type PathName = (typeof PATHS)[number];

const SCHEDULE: Record<string, { gmail: string; detail: string; prompt: { old: string; next: string }; deps: readonly string[]; path: PathName; name: string }> = {
  'w1s5c-schedule': {
    gmail: 'w1s5c-gmail',
    detail: OWNER_NOTE_COPY.claudeGmail,
    prompt: OWNER_NOTE_COPY.claudePrompt,
    deps: ['w1s5c-look', 'w1s5c-day'],
    path: 'claude',
    name: 'Claude',
  },
  'w1s5g-schedule': {
    gmail: 'w1s5g-gmail',
    detail: OWNER_NOTE_COPY.chatgptGmail,
    prompt: OWNER_NOTE_COPY.chatgptPrompt,
    deps: ['w1s5g-look', 'w1s5g-day'],
    path: 'chatgpt',
    name: 'ChatGPT',
  },
};

interface Pair { old: string; next: string }
type Fate = 'already' | 'update' | 'skip';
const classify = (stored: string | undefined, pair: Pair): Fate => {
  if (typeof stored !== 'string') return 'skip';
  const have = words(stored);
  if (have === words(pair.next)) return 'already';
  if (have === words(pair.old)) return 'update';
  return 'skip';
};

const richPlain = (doc: RichText | undefined): string | undefined =>
  doc ? doc.content.map((p) => (p.content ?? []).map((n) => n.text).join('')).join('\n') : undefined;

const isCheck = (b: PathBlock): b is CheckBlock => b.type === 'check';
const isAccordion = (b: PathBlock): b is AccordionBlock => b.type === 'accordion';
const blocksOf = (step: Step, path: PathName): PathBlock[] | undefined => step.paths?.[path]?.blocks;

function findCheck(m: AIEmployee, id: string): { step: Step; blocks: PathBlock[]; block: CheckBlock } | undefined {
  for (const step of m.checklist) {
    for (const path of PATHS) {
      const blocks = blocksOf(step, path);
      const block = blocks?.find((b): b is CheckBlock => isCheck(b) && b.id === id);
      if (block && blocks) return { step, blocks, block };
    }
  }
  return undefined;
}

const hasCheck = (m: AIEmployee, id: string): boolean =>
  m.checklist.some((s) => PATHS.some((p) => blocksOf(s, p)?.some((b) => isCheck(b) && b.id === id)));

/** The plan. Over Week 1, only the fields that still hold the Owner Desk words. */
export function planOwnerNoteV1(db: Db): DataStepOutcome {
  const changes: DataChange[] = [];
  const skipped: DataSkip[] = [];
  const found = db.modules.find((x) => x.id === WEEK_ID);
  if (!found || !isWeekModule(found)) {
    skipped.push({ id: WEEK_ID, reason: 'Week 1 is not in this database' });
    return { db, changes, skipped };
  }
  const draft = structuredClone(found);
  const name = draft.name;

  const skip = (id: string, what: string) => skipped.push({ id, reason: `its ${what} was changed in the builder; left as it is` });
  const changed = (label: string, before: unknown, after: unknown) =>
    changes.push({ target: { type: 'module', id: WEEK_ID, label: `${name}, ${label}` }, before, after });

  /**
   * Set one string when it still holds `pair.old`. A formatted twin is the same words when `richScope` (the plain
   * text it formats, the whole accordion body when the field is one paragraph of it) matches. Anything else was
   * edited in the builder and is left.
   */
  function setPlain(plain: string | undefined, rich: RichText | undefined, pair: Pair, id: string, what: string, label: string, write: (next: string) => void, richScope?: string): void {
    if (rich && words(richPlain(rich) ?? '') !== words(richScope ?? plain ?? '')) {
      skip(id, what);
      return;
    }
    const fate = classify(plain, pair);
    if (fate === 'skip') skip(id, what);
    else if (fate === 'update') {
      write(pair.next);
      changed(label, plain ?? '', pair.next);
    }
  }

  // The week intro and the Hire Lab row, on each path.
  const seen = { intro: new Set<PathName>(), hire: new Set<PathName>() };
  for (const step of draft.checklist) {
    for (const path of PATHS) {
      for (const acc of blocksOf(step, path)?.filter(isAccordion) ?? []) {
        acc.body.forEach((para, i) => {
          if (classify(para, OWNER_NOTE_COPY.intro) === 'skip') return;
          seen.intro.add(path);
          setPlain(para, acc.bodyRich, OWNER_NOTE_COPY.intro, `${WEEK_ID}.intro.${path}`, 'week intro', `${path === 'claude' ? 'Claude' : 'ChatGPT'} path, week intro`, (next) => {
            acc.body = acc.body.map((p, j) => (j === i ? next : p));
            delete acc.bodyRich;
          }, acc.body.join('\n'));
        });
        (acc.table?.rows ?? []).forEach((row, i) => {
          if (classify(row[1], OWNER_NOTE_COPY.hireLab) === 'skip') return;
          seen.hire.add(path);
          const fate = classify(row[1], OWNER_NOTE_COPY.hireLab);
          if (fate === 'update' && acc.table) {
            acc.table = { ...acc.table, rows: acc.table.rows.map((r, j) => (j === i ? [r[0] ?? '', OWNER_NOTE_COPY.hireLab.next] : r)) };
            changed(`${path === 'claude' ? 'Claude' : 'ChatGPT'} path, Hire Lab`, row[1], OWNER_NOTE_COPY.hireLab.next);
          }
        });
      }
    }
  }
  for (const path of PATHS) {
    const who = path === 'claude' ? 'Claude' : 'ChatGPT';
    if (!seen.intro.has(path)) skipped.push({ id: `${WEEK_ID}.intro.${path}`, reason: `the ${who} week intro no longer has the seeded sentence; left as it is` });
    if (!seen.hire.has(path)) skipped.push({ id: `${WEEK_ID}.hire-lab.${path}`, reason: `the ${who} Hire Lab row no longer has the seeded sentence; left as it is` });
  }

  // Step 5's header, on the step that holds the schedule item.
  const headerSteps = new Set<Step>();
  for (const id of Object.keys(SCHEDULE)) {
    const hit = findCheck(draft, id);
    if (hit) headerSteps.add(hit.step);
    else skipped.push({ id: `${WEEK_ID}.${id}`, reason: 'the schedule item is not on Week 1; left as it is' });
  }
  const goal = OWNER_NOTE_COPY.goal;
  for (const step of headerSteps) {
    setPlain(step.doneWhen, undefined, OWNER_NOTE_COPY.done, `${WEEK_ID}.step-5.doneWhen`, 'done when', 'step 5, done when', (next) => {
      step.doneWhen = next;
    });
    setPlain(step.goal, undefined, goal, `${WEEK_ID}.step-5.goal`, 'goal', 'step 5, goal', (next) => {
      step.goal = next;
    });
    setPlain(step.text, undefined, { old: sentence(goal.old), next: sentence(goal.next) }, `${WEEK_ID}.step-5.text`, 'title line', 'step 5, title line', (next) => {
      step.text = next;
    });
  }

  // The new Gmail item, then the schedule item's own words and dependencies.
  for (const [scheduleId, spec] of Object.entries(SCHEDULE)) {
    const hit = findCheck(draft, scheduleId);
    if (!hit) continue;
    const at = `${WEEK_ID}.${spec.gmail}`;
    if (!hasCheck(draft, spec.gmail)) {
      const item: CheckBlock = { type: 'check', id: spec.gmail, title: OWNER_NOTE_COPY.gmailTitle, detail: spec.detail, role: 'each' };
      const atSchedule = hit.blocks.findIndex((b) => isCheck(b) && b.id === scheduleId);
      hit.blocks.splice(atSchedule, 0, item);
      changed(`${spec.name} path, ${OWNER_NOTE_COPY.gmailTitle}`, null, { id: spec.gmail, role: 'each' });
    } else if (!hit.blocks.some((b, i) => isCheck(b) && b.id === spec.gmail && i < hit.blocks.findIndex((x) => isCheck(x) && x.id === scheduleId))) {
      skipped.push({ id: at, reason: 'the Gmail item is not before Schedule the Finance Analyst; left where it is' });
    }
    const schedule = findCheck(draft, scheduleId);
    if (!schedule) continue;
    const detailPair = spec.path === 'claude' ? OWNER_NOTE_COPY.claudeScheduleDetail : OWNER_NOTE_COPY.chatgptScheduleDetail;
    setPlain(schedule.block.detail, schedule.block.detailRich, detailPair, `${WEEK_ID}.${scheduleId}.detail`, 'detail', `${spec.name} path, Schedule the Finance Analyst, detail`, (next) => {
      schedule.block.detail = next;
      delete schedule.block.detailRich;
    });
    const prompt = schedule.block.action?.type === 'copy' ? schedule.block.action.text : undefined;
    if (schedule.block.action && schedule.block.action.type !== 'copy') skip(`${WEEK_ID}.${scheduleId}.prompt`, 'prompt');
    else {
      setPlain(prompt, undefined, spec.prompt, `${WEEK_ID}.${scheduleId}.prompt`, 'prompt', `${spec.name} path, Schedule the Finance Analyst, prompt`, (next) => {
        const action = schedule.block.action;
        if (action?.type === 'copy') schedule.block.action = { ...action, text: next };
      });
    }
    const deps = schedule.block.dependsOn ?? [];
    if (!deps.includes(spec.gmail)) {
      const same = deps.length === spec.deps.length && spec.deps.every((d, i) => deps[i] === d);
      const gmailAt = schedule.blocks.findIndex((b) => isCheck(b) && b.id === spec.gmail);
      const scheduleAt = schedule.blocks.findIndex((b) => isCheck(b) && b.id === scheduleId);
      if (!same) skip(`${WEEK_ID}.${scheduleId}.deps`, 'dependencies');
      else if (gmailAt < 0 || gmailAt > scheduleAt) skipped.push({ id: `${WEEK_ID}.${scheduleId}.deps`, reason: 'the Gmail item is not before Schedule the Finance Analyst, so it was not added as a dependency' });
      else {
        schedule.block.dependsOn = [...spec.deps, spec.gmail];
        changed(`${spec.name} path, Schedule the Finance Analyst, dependencies`, deps, schedule.block.dependsOn);
      }
    }
  }

  // The run item, the desk item, and step 5's accordions, per path.
  const runDetail: Record<string, Pair | undefined> = { 'w1s5c-run': OWNER_NOTE_COPY.claudeRun };
  const deskDetail: Record<string, Pair> = { 'w1s5c-desk': OWNER_NOTE_COPY.claudeDesk, 'w1s5g-desk': OWNER_NOTE_COPY.chatgptDesk };
  for (const [id, pair] of Object.entries(runDetail)) {
    const hit = findCheck(draft, id);
    if (!hit || !pair) {
      if (pair) skipped.push({ id: `${WEEK_ID}.${id}`, reason: 'the item is not on Week 1; left as it is' });
      continue;
    }
    setPlain(hit.block.detail, hit.block.detailRich, pair, `${WEEK_ID}.${id}.detail`, 'detail', `${id.startsWith('w1s5c') ? 'Claude' : 'ChatGPT'} path, Save the task and run it once`, (next) => {
      hit.block.detail = next;
      delete hit.block.detailRich;
    });
  }
  for (const [id, pair] of Object.entries(deskDetail)) {
    const hit = findCheck(draft, id);
    const who = id.startsWith('w1s5c') ? 'Claude' : 'ChatGPT';
    if (!hit) {
      skipped.push({ id: `${WEEK_ID}.${id}`, reason: 'the item is not on Week 1; left as it is' });
      continue;
    }
    setPlain(hit.block.title, undefined, OWNER_NOTE_COPY.deskTitle, `${WEEK_ID}.${id}.title`, 'title', `${who} path, Read the Owner Note and the email draft, title`, (next) => {
      hit.block.title = next;
    });
    setPlain(hit.block.detail, hit.block.detailRich, pair, `${WEEK_ID}.${id}.detail`, 'detail', `${who} path, Read the Owner Note and the email draft`, (next) => {
      hit.block.detail = next;
      delete hit.block.detailRich;
    });
  }

  for (const scheduleId of Object.keys(SCHEDULE)) {
    const hit = findCheck(draft, scheduleId);
    if (!hit) continue;
    const who = SCHEDULE[scheduleId]!.name;
    const about = hit.blocks.filter(isAccordion).find((a) => words(a.title) === words('About This Step'));
    if (!about) skipped.push({ id: `${WEEK_ID}.${scheduleId}.about`, reason: 'About This Step is not on this path; left as it is' });
    else {
      const aboutScope = () => about.body.join('\n');
      setPlain(about.body[0], about.bodyRich, OWNER_NOTE_COPY.aboutFirst, `${WEEK_ID}.${scheduleId}.about.0`, 'About This Step', `${who} path, About This Step`, (next) => {
        about.body = [next, ...about.body.slice(1)];
        delete about.bodyRich;
      }, aboutScope());
      setPlain(about.body[1], about.bodyRich, OWNER_NOTE_COPY.aboutSecond, `${WEEK_ID}.${scheduleId}.about.1`, 'About This Step', `${who} path, About This Step, reads and drafts`, (next) => {
        about.body = [about.body[0] ?? '', next, ...about.body.slice(2)];
        delete about.bodyRich;
      }, aboutScope());
    }
    const note = hit.blocks.filter(isAccordion).find((a) => classify(a.title, OWNER_NOTE_COPY.noteTitle) !== 'skip');
    if (!note) skipped.push({ id: `${WEEK_ID}.${scheduleId}.note`, reason: 'What the Owner Note Says is not on this path; left as it is' });
    else {
      setPlain(note.title, undefined, OWNER_NOTE_COPY.noteTitle, `${WEEK_ID}.${scheduleId}.note.title`, 'title', `${who} path, What the Owner Note Says`, (next) => {
        note.title = next;
      });
      setPlain(note.body[0], note.bodyRich, OWNER_NOTE_COPY.noteBody, `${WEEK_ID}.${scheduleId}.note.body`, 'paragraph', `${who} path, What the Owner Note Says`, (next) => {
        note.body = [next, ...note.body.slice(1)];
        delete note.bodyRich;
      }, note.body.join('\n'));
      const rows = note.table?.rows ?? [];
      const reportAt = rows.findIndex((r) => words(r[0] ?? '') === 'report');
      if (reportAt >= 0) {
        const cell = rows[reportAt]?.[1];
        const fate = classify(cell, { old: OWNER_NOTE_COPY.reportRow[1], next: OWNER_NOTE_COPY.reportRow[1] });
        if (fate === 'skip') skip(`${WEEK_ID}.${scheduleId}.note.report`, 'Report row');
      } else {
        const after = rows.findIndex((r) => words(r[0] ?? '') === words('The one decision'));
        if (after < 0 || !note.table) skip(`${WEEK_ID}.${scheduleId}.note.report`, 'Report row');
        else {
          const row = [...OWNER_NOTE_COPY.reportRow];
          note.table = { ...note.table, rows: [...rows.slice(0, after + 1), row, ...rows.slice(after + 1)] };
          changed(`${who} path, What the Owner Note Says, Report`, null, row);
        }
      }
    }
    const folder = hit.blocks.filter(isAccordion).find((a) => words(a.title) === words('Your Map Your Spend Folder'));
    if (!folder) skipped.push({ id: `${WEEK_ID}.${scheduleId}.folder`, reason: 'Your Map Your Spend Folder is not on this path; left as it is' });
    else {
      const rows = folder.table?.rows ?? [];
      const at = rows.findIndex((r) => words(r[0] ?? '') === words('AI Office / Map Your Spend / reports'));
      if (at < 0 || !folder.table) skip(`${WEEK_ID}.${scheduleId}.folder.reports`, 'reports row');
      else {
        const cell = rows[at]?.[1];
        const fate = classify(cell, OWNER_NOTE_COPY.reportsCell);
        if (fate === 'skip') skip(`${WEEK_ID}.${scheduleId}.folder.reports`, 'reports row');
        else if (fate === 'update') {
          folder.table = { ...folder.table, rows: rows.map((r, i) => (i === at ? [r[0] ?? '', OWNER_NOTE_COPY.reportsCell.next] : r)) };
          changed(`${who} path, Your Map Your Spend Folder, reports`, cell, OWNER_NOTE_COPY.reportsCell.next);
        }
      }
    }
  }

  // Step 6's checkpoint, and the seat card the table reads.
  for (const id of ['w1s6c-checkpoint', 'w1s6g-checkpoint']) {
    const hit = findCheck(draft, id);
    const who = id.startsWith('w1s6c') ? 'Claude' : 'ChatGPT';
    if (!hit) {
      skipped.push({ id: `${WEEK_ID}.${id}`, reason: 'the checkpoint item is not on Week 1; left as it is' });
      continue;
    }
    setPlain(hit.block.detail, hit.block.detailRich, OWNER_NOTE_COPY.checkpoint, `${WEEK_ID}.${id}.detail`, 'detail', `${who} path, Turn in your checkpoint`, (next) => {
      hit.block.detail = next;
      delete hit.block.detailRich;
    });
  }
  const card = draft.course?.seatCard;
  if (!card) skipped.push({ id: `${WEEK_ID}.seatCard`, reason: 'the week has no seat card' });
  else {
    setPlain(card.produces, undefined, OWNER_NOTE_COPY.produces, `${WEEK_ID}.seatCard.produces`, 'Produces', 'Seat card, Produces', (next) => {
      card.produces = next;
    });
    setPlain(card.cantDo, undefined, OWNER_NOTE_COPY.cantDo, `${WEEK_ID}.seatCard.cantDo`, "Can't Do", "Seat card, Can't Do", (next) => {
      card.cantDo = next;
    });
  }
  for (const step of draft.checklist) {
    for (const path of PATHS) {
      const table = blocksOf(step, path)?.find((b): b is AccordionBlock => isAccordion(b) && /seat card$/i.test(b.title.trim()));
      if (!table) continue;
      if (table.seatCard && (table.table?.rows.length ?? 0) === 0) continue;
      for (const key of ['Produces', "Can't Do"] as const) {
        const pair = key === 'Produces' ? OWNER_NOTE_COPY.produces : OWNER_NOTE_COPY.cantDo;
        const rows: string[][] = table.table?.rows ?? [];
        const at = rows.findIndex((r) => words(r[0] ?? '') === words(key));
        const id = `${WEEK_ID}.seat-table.${path}.${key === 'Produces' ? 'produces' : 'cantDo'}`;
        if (at < 0 || !table.table) {
          if (!table.seatCard) skipped.push({ id, reason: `the ${key} row is not on this table; left as it is` });
          continue;
        }
        const cell = rows[at]?.[1];
        const fate = classify(cell, pair);
        if (fate === 'skip') skip(id, `${key} row`);
        else if (fate === 'update') {
          table.table = { ...table.table, rows: rows.map((r, i) => (i === at ? [r[0] ?? '', pair.next] : r)) };
          changed(`${path === 'claude' ? 'Claude' : 'ChatGPT'} path, Seat card table, ${key}`, cell, pair.next);
        }
      }
    }
  }

  if (!changes.length) return { db, changes, skipped };
  return { db: { ...db, modules: db.modules.map((x) => (x.id === WEEK_ID ? draft : x)) }, changes, skipped };
}
