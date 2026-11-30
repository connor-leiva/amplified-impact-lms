// Connor, Nov 30, 2026: the Finance Analyst saves an Owner Note and a Gmail draft. Over what production holds after the
// earlier steps, a database that still has the Owner Desk words is updated, a second run changes nothing, and a field
// someone changed in the builder is left and named. A fresh database already holds the words, so the step is quiet.
import { describe, expect, it } from 'vitest';
import { NO_SELLING_ENV } from '../src';
import type { AccordionBlock, CheckBlock, PathBlock, VideoBlock } from '../src/course-types';
import { checklistIssues, copyIssues, moduleCopyFields } from '../src/course-rules';
import type { AIEmployee, Db, Step } from '../src/types';
import { planAiImplementerV1 } from '../seed/ai-implementer-v1';
import { planContentV2 } from '../seed/content-v2';
import { planCopyV1 } from '../seed/copy-v1';
import { planCopyV2 } from '../seed/copy-v2';
import { planCopyV3 } from '../seed/copy-v3';
import { seedProduction } from '../seed/curriculum';
import { planDecemberRunV1 } from '../seed/december-run-v1';
import { planDecemberSellingV1 } from '../seed/december-selling-v1';
import { planFiveWordsV1 } from '../seed/five-words-v1';
import { planGlossaryV1 } from '../seed/glossary-v1';
import { planIntakeV1 } from '../seed/intake-v1';
import { OWNER_NOTE_COPY } from '../seed/owner-note-copy';
import { planOwnerNoteV1 } from '../seed/owner-note-v1';
import { planProgramV1 } from '../seed/program-v1';
import { planPromiseV1 } from '../seed/promise-v1';
import { planReleaseV1 } from '../seed/release-plan-v1';
import { planIntakeRequiredV1 } from '../seed/required-v1';
import { planSeatCardOneCopyV1 } from '../seed/seat-card-one-copy-v1';
import { planStackV1 } from '../seed/stack-v1';
import { planStartHereV1 } from '../seed/start-here-v1';
import { planUnshownV1 } from '../seed/unshown-v1';
import { WEEKS_1_2_DATA, pathBlocks, planWeeks12V1 } from '../seed/weeks-1-2-steps-v1';
import type { DataCheck } from '../seed/weeks-1-2-steps-v1';

/** What production holds before this step: the seed, then every earlier data step, in the deploy's order. */
function deployed(): Db {
  let db = seedProduction({ owner: { name: 'Connor Leiva', email: 'connor@amplifiedimpact.io' } });
  for (const plan of [
    planReleaseV1,
    planCopyV1,
    planContentV2,
    planCopyV2,
    planCopyV3,
    planGlossaryV1,
    planStartHereV1,
    planIntakeV1,
    planStackV1,
    planPromiseV1,
    planUnshownV1,
    planFiveWordsV1,
    planIntakeRequiredV1,
    planWeeks12V1,
    planSeatCardOneCopyV1,
    planAiImplementerV1,
    planDecemberRunV1,
    (d: Db) => planDecemberSellingV1(d, NO_SELLING_ENV),
    planProgramV1,
  ]) db = plan(db).db;
  return db;
}

const week = (db: Db, n = 1): AIEmployee => db.modules.find((m) => m.id === `accelerator-week-${n}`)!;
const PATHS = ['claude', 'chatgpt'] as const;
const blocks = (step: Step, path: (typeof PATHS)[number]): PathBlock[] => step.paths?.[path]?.blocks ?? [];
const checks = (list: readonly PathBlock[]): CheckBlock[] => list.filter((b): b is CheckBlock => b.type === 'check');
const check = (m: AIEmployee, id: string): CheckBlock => {
  for (const step of m.checklist) for (const path of PATHS) {
    const hit = checks(blocks(step, path)).find((c) => c.id === id);
    if (hit) return hit;
  }
  throw new Error(`no ${id}`);
};
const stepOf = (m: AIEmployee, id: string): Step => {
  const step = m.checklist.find((s) => PATHS.some((p) => checks(blocks(s, p)).some((c) => c.id === id)));
  if (!step) throw new Error(`no step for ${id}`);
  return step;
};
const accordions = (m: AIEmployee, id: string): AccordionBlock[] =>
  PATHS.map((p) => blocks(stepOf(m, id), p).filter((b): b is AccordionBlock => b.type === 'accordion')).flat();
const sentence = (goal: string): string => goal.trim().replace(/\.$/, '');
const pairs = (Object.values(OWNER_NOTE_COPY) as unknown[]).filter((v): v is { old: string; next: string } => {
  if (!v || typeof v !== 'object' || !('old' in v) || !('next' in v)) return false;
  const row = v as { old: unknown; next: unknown };
  return typeof row.old === 'string' && typeof row.next === 'string';
});

/** The live database: Weeks 1 and 2 already ran, with the Owner Desk words still in place and no Gmail item. */
function asLive(db: Db): Db {
  const m = structuredClone(week(db));
  const revert = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(revert);
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (typeof x === 'string') {
          const hit = pairs.find((p) => p.next === x);
          if (hit) (v as Record<string, unknown>)[k] = hit.old;
        } else revert(x);
      }
    }
  };
  revert(m);
  for (const step of m.checklist) if (step.text === sentence(OWNER_NOTE_COPY.goal.next)) step.text = sentence(OWNER_NOTE_COPY.goal.old);
  for (const step of m.checklist) {
    for (const path of PATHS) {
      const list = blocks(step, path);
      if (!step.paths?.[path]) continue;
      step.paths[path]!.blocks = list.filter((b) => b.type !== 'check' || (b.id !== 'w1s5c-gmail' && b.id !== 'w1s5g-gmail'));
      for (const b of step.paths[path]!.blocks) {
        if (b.type === 'check' && b.dependsOn) b.dependsOn = b.dependsOn.filter((d) => d !== 'w1s5c-gmail' && d !== 'w1s5g-gmail');
        if (b.type === 'accordion' && b.table) b.table.rows = b.table.rows.filter((r) => r[0] !== 'Report');
      }
    }
  }
  return { ...db, modules: db.modules.map((x) => (x.id === m.id ? m : x)) };
}

const seededStep = () => WEEKS_1_2_DATA[1].steps.find((s) => s.claude.some((b) => b.type === 'check' && b.id === 'w1s5c-schedule'))!;
const seededCheck = (path: 'claude' | 'chatgpt', id: string): DataCheck => {
  const hit = seededStep()[path].find((b): b is DataCheck => b.type === 'check' && b.id === id);
  if (!hit) throw new Error(`seed has no ${id}`);
  return hit;
};

describe('the Owner Note (Connor, Nov 30, 2026)', () => {
  it('keeps the seed on the approved words, so a fresh database is already done', () => {
    const step = seededStep();
    expect([step.done, step.goal]).toEqual([OWNER_NOTE_COPY.done.next, OWNER_NOTE_COPY.goal.next]);
    expect(seededCheck('claude', 'w1s5c-schedule').button.text).toBe(OWNER_NOTE_COPY.claudePrompt.next);
    expect(seededCheck('chatgpt', 'w1s5g-schedule').button.text).toBe(OWNER_NOTE_COPY.chatgptPrompt.next);
    expect(seededCheck('claude', 'w1s5c-gmail')).toMatchObject({ title: OWNER_NOTE_COPY.gmailTitle, detail: OWNER_NOTE_COPY.claudeGmail, role: 'Each of you', button: { kind: 'No button' } });
    expect(seededCheck('chatgpt', 'w1s5g-gmail').detail).toBe(OWNER_NOTE_COPY.chatgptGmail);
    expect(seededCheck('claude', 'w1s5c-schedule').deps).toEqual(['w1s5c-look', 'w1s5c-day', 'w1s5c-gmail']);
    expect(WEEKS_1_2_DATA[1].cards.find((c) => c.field === 'Seat card, Produces')!.change_to).toBe(OWNER_NOTE_COPY.produces.next);
    expect(WEEKS_1_2_DATA[1].cards.find((c) => c.field === "Seat card, Can't Do")!.change_to).toBe(OWNER_NOTE_COPY.cantDo.next);
    const fresh = planOwnerNoteV1(deployed());
    expect(fresh.changes).toEqual([]);
    expect(fresh.skipped).toEqual([]);
  });

  it('updates Week 1 where it still has the Owner Desk words, and nothing on a second run', () => {
    const before = asLive(deployed());
    expect(check(week(before), 'w1s5c-desk').title).toBe(OWNER_NOTE_COPY.deskTitle.old);
    expect(week(before).checklist.some((s) => PATHS.some((p) => checks(blocks(s, p)).some((c) => c.id === 'w1s5c-gmail')))).toBe(false);

    const out = planOwnerNoteV1(before);
    const m = week(out.db);
    const header = stepOf(m, 'w1s5c-schedule');
    expect([header.doneWhen, header.goal, header.text]).toEqual([OWNER_NOTE_COPY.done.next, OWNER_NOTE_COPY.goal.next, sentence(OWNER_NOTE_COPY.goal.next)]);
    for (const [id, detail, prompt] of [
      ['w1s5c-schedule', OWNER_NOTE_COPY.claudeScheduleDetail.next, OWNER_NOTE_COPY.claudePrompt.next],
      ['w1s5g-schedule', OWNER_NOTE_COPY.chatgptScheduleDetail.next, OWNER_NOTE_COPY.chatgptPrompt.next],
    ] as const) {
      const item = check(m, id);
      expect(item.detail).toBe(detail);
      expect(item.action).toMatchObject({ type: 'copy', text: prompt });
    }
    expect(check(m, 'w1s5c-schedule').dependsOn).toEqual(['w1s5c-look', 'w1s5c-day', 'w1s5c-gmail']);
    expect(check(m, 'w1s5g-schedule').dependsOn).toEqual(['w1s5g-look', 'w1s5g-day', 'w1s5g-gmail']);
    for (const [id, detail] of [
      ['w1s5c-gmail', OWNER_NOTE_COPY.claudeGmail],
      ['w1s5g-gmail', OWNER_NOTE_COPY.chatgptGmail],
    ] as const) {
      const item = check(m, id);
      const built = pathBlocks([seededCheck(id.startsWith('w1s5c') ? 'claude' : 'chatgpt', id)], { kit: new Map(), sessions: new Map(), forms: {} }).blocks[0];
      expect(item).toEqual(built);
      expect(item).toMatchObject({ title: OWNER_NOTE_COPY.gmailTitle, detail, role: 'each' });
      const list = blocks(stepOf(m, id), id.startsWith('w1s5c') ? 'claude' : 'chatgpt');
      expect(list.findIndex((b) => b.type === 'check' && b.id === id)).toBeLessThan(list.findIndex((b) => b.type === 'check' && b.id === id.replace('-gmail', '-schedule')));
    }
    expect(check(m, 'w1s5c-run').detail).toBe(OWNER_NOTE_COPY.claudeRun.next);
    expect(check(m, 'w1s5c-desk')).toMatchObject({ title: OWNER_NOTE_COPY.deskTitle.next, detail: OWNER_NOTE_COPY.claudeDesk.next });
    expect(check(m, 'w1s5g-desk')).toMatchObject({ title: OWNER_NOTE_COPY.deskTitle.next, detail: OWNER_NOTE_COPY.chatgptDesk.next });
    for (const path of PATHS) {
      const list = blocks(stepOf(m, path === 'claude' ? 'w1s5c-schedule' : 'w1s5g-schedule'), path);
      const about = list.find((b): b is AccordionBlock => b.type === 'accordion' && b.title === 'About This Step')!;
      expect(about.body.slice(0, 2)).toEqual([OWNER_NOTE_COPY.aboutFirst.next, OWNER_NOTE_COPY.aboutSecond.next]);
      const note = list.find((b): b is AccordionBlock => b.type === 'accordion' && b.title === OWNER_NOTE_COPY.noteTitle.next)!;
      expect(note.body[0]).toBe(OWNER_NOTE_COPY.noteBody.next);
      expect(note.table?.rows.map((r) => r[0])).toEqual(['Headline', 'What moved', 'New this month', 'The one decision', 'Report']);
      expect(note.table?.rows.at(-1)).toEqual([...OWNER_NOTE_COPY.reportRow]);
      const folder = list.find((b): b is AccordionBlock => b.type === 'accordion' && b.title === 'Your Map Your Spend Folder')!;
      expect(folder.table?.rows.find((r) => r[0] === 'AI Office / Map Your Spend / reports')?.[1]).toBe(OWNER_NOTE_COPY.reportsCell.next);
    }
    const intro = accordions(m, 'w1s1c-run').find((a) => a.body.some((p) => p.startsWith('This week maps twelve months')));
    expect(intro?.body[0]).toBe(OWNER_NOTE_COPY.intro.next);
    expect(intro?.body[1]).toMatch(/AI Implementer/);
    expect(check(m, 'w1s6c-checkpoint').detail).toBe(OWNER_NOTE_COPY.checkpoint.next);
    expect(check(m, 'w1s6g-checkpoint').detail).toBe(OWNER_NOTE_COPY.checkpoint.next);
    expect(m.course?.seatCard).toMatchObject({ produces: OWNER_NOTE_COPY.produces.next, cantDo: OWNER_NOTE_COPY.cantDo.next });
    expect(copyIssues(moduleCopyFields(m))).toEqual([]);
    expect(checklistIssues(m)).toEqual([]);
    expect(out.skipped).toEqual([]);
    expect(planOwnerNoteV1(out.db).changes).toEqual([]);
    expect(planOwnerNoteV1(out.db).skipped).toEqual([]);
  });

  it('leaves a field and a dependency list someone changed in the builder, and names each', () => {
    const before = asLive(deployed());
    const edited = structuredClone(before);
    const desk = check(week(edited), 'w1s5c-desk');
    desk.detail = 'Our own note.';
    const schedule = check(week(edited), 'w1s5g-schedule');
    schedule.dependsOn = ['w1s5g-day'];
    const out = planOwnerNoteV1(edited);
    expect(check(week(out.db), 'w1s5c-desk').detail).toBe('Our own note.');
    expect(check(week(out.db), 'w1s5c-desk').title).toBe(OWNER_NOTE_COPY.deskTitle.next);
    expect(check(week(out.db), 'w1s5g-schedule').dependsOn).toEqual(['w1s5g-day']);
    expect(check(week(out.db), 'w1s5g-gmail').role).toBe('each');
    expect(check(week(out.db), 'w1s5c-schedule').dependsOn).toEqual(['w1s5c-look', 'w1s5c-day', 'w1s5c-gmail']);
    expect(out.skipped.map((s) => s.id)).toEqual(expect.arrayContaining(['accelerator-week-1.w1s5c-desk.detail', 'accelerator-week-1.w1s5g-schedule.deps']));
  });

  it('inserts the Gmail item before Schedule the Finance Analyst without moving a video the builder added', () => {
    const before = asLive(deployed());
    const m = week(before);
    const step = stepOf(m, 'w1s5c-schedule');
    const video: VideoBlock = { type: 'video', source: { url: 'https://example.com/w1.mp4' }, title: 'Schedule the Finance Analyst (Claude)', id: 'w1-05a' };
    step.paths!.claude!.blocks = [video, ...blocks(step, 'claude')];
    const out = planOwnerNoteV1(before);
    const list = blocks(stepOf(week(out.db), 'w1s5c-schedule'), 'claude');
    expect(list[0]).toEqual(video);
    const ids = checks(list).map((c) => c.id);
    expect(ids.indexOf('w1s5c-gmail')).toBe(ids.indexOf('w1s5c-schedule') - 1);
  });

  it('changes nothing else', () => {
    const before = asLive(deployed());
    const out = planOwnerNoteV1(before);
    expect(week(out.db, 2)).toEqual(week(before, 2));
    expect(out.db.modules.filter((m) => m.id !== 'accelerator-week-1')).toEqual(before.modules.filter((m) => m.id !== 'accelerator-week-1'));
    expect(out.db.sessions).toBe(before.sessions);
    const kept = week(out.db);
    expect([kept.status, kept.opens, kept.dueAt, kept.course?.playbookCard, kept.course?.intake]).toEqual([
      week(before).status,
      week(before).opens,
      week(before).dueAt,
      week(before).course?.playbookCard,
      week(before).course?.intake,
    ]);
  });
});
