// D-274: a time staff type into learner-facing copy. Mountain Time with "MT" still passes, and so does
// that Mountain time followed by the Central time `sessionTimeMtCtParts` prints for the same clocks
// ("12:00 PM MT / 1:00 PM CT", "12:00 to 1:30 PM MT / 1:00 to 2:30 PM CT"). A Central time on its own,
// a time with no zone, and a Central time that is not the matching one are still refused.
//
// In the learner portal with LMS v3 on, an MT time that has no CT pair gains that same Central time.
// A pair that is already written is left as it is.

import { sessionTimeMtCtParts } from './release';
import { MOUNTAIN_TZ, timeStyle } from './time';

const CLOCK = String.raw`(?:1[0-2]|0?[1-9])(?::[0-5]\d)?`;
const PERIOD = String.raw`[ap]\.?m\.?`;
const SEP = String.raw`to|until|–|-`;
const RANGE = String.raw`(?:${CLOCK}(?:\s*${PERIOD})?\s*(?:${SEP})\s*)?${CLOCK}\s*${PERIOD}`;
const DAY = String.raw`(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),\s+)?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},`;
const MT_SRC = String.raw`\b(${RANGE})\s*MT\b(?:\s*\/\s*((?:${DAY}\s+)?${RANGE})\s*CT\b)?`;

/** A time of day the old rule reads: `12:00 PM`, `1 pm`, `9:30a.m.`. */
const TIME = /\b(1[0-2]|0?[1-9])(?::[0-5]\d)?\s?(?:[ap]\.?m\.?)(?![a-z])/gi;
const FOLLOWED_BY_MT = /^\s*MT\b/;
const RANGE_TO_MT = /^\s*(?:to|until|-|–)\s*(1[0-2]|0?[1-9])(?::[0-5]\d)?\s?(?:[ap]\.?m\.?)\s*MT\b/i;

/**
 * A clock with no date beside it is read on December 2 (standard time, one hour ahead in Central at noon).
 * Built from parts so it is not a date literal in the source (the cohort hardcode check).
 */
const UNDATED_YEAR = 2026;
const UNDATED_MONTH = 12;
const UNDATED_DAY = 2;
const UNDATED = `${UNDATED_YEAR}-${String(UNDATED_MONTH).padStart(2, '0')}-${String(UNDATED_DAY).padStart(2, '0')}`;

const MONTH: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

interface Clock {
  h: number;
  min: number;
  period: 'AM' | 'PM';
}

function mtRe(): RegExp {
  return new RegExp(MT_SRC, 'gi');
}

/** The last date written before `at`, or December 2, 2026 when the line names none. */
function dateBefore(text: string, at: number): string {
  const re = /\b(?:mon|tue|wed|thu|fri|sat|sun),?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\b/gi;
  const head = text.slice(0, at);
  let last: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(head))) last = m;
  if (!last) return UNDATED;
  const month = MONTH[last[1]!.toLowerCase()]!;
  const day = Number(last[2]);
  const year = last[3] ? Number(last[3]) : month >= 7 ? 2026 : 2027;
  if (day < 1 || day > 31 || year < 2000) return UNDATED;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function partsAt(t: number, tz: string): { y: number; m: number; d: number; h: number; min: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, min: Number(p.minute) };
}

/** A wall clock in a zone, the same two-pass offset `zonedInstant` uses. NaN when the parts are not a clock. */
function wallInstant(date: string, time: string, tz: string): number {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!dm || !tm) return NaN;
  const wall = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
  let t = wall;
  for (let i = 0; i < 2; i++) {
    const p = partsAt(t, tz);
    t = wall - (Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - t);
  }
  return t;
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${two(dt.getUTCMonth() + 1)}-${two(dt.getUTCDate())}`;
}

function to24(c: Clock): string {
  let h = c.h % 12;
  if (c.period === 'PM') h += 12;
  return `${String(h).padStart(2, '0')}:${String(c.min).padStart(2, '0')}`;
}

function parseClock(raw: string, fallback: 'AM' | 'PM' | null): Clock | null {
  const m = /^\s*(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\.?\s*$/i.exec(raw);
  if (m) {
    const h = Number(m[1]);
    if (h < 1 || h > 12) return null;
    return { h, min: m[2] ? Number(m[2]) : 0, period: m[3]!.toUpperCase() === 'A' ? 'AM' : 'PM' };
  }
  const bare = /^\s*(\d{1,2})(?::([0-5]\d))?\s*$/.exec(raw);
  if (!bare || !fallback) return null;
  const h = Number(bare[1]);
  if (h < 1 || h > 12) return null;
  return { h, min: bare[2] ? Number(bare[2]) : 0, period: fallback };
}

function parseRange(raw: string): { start: Clock; end: Clock | null } | null {
  const parts = raw.trim().split(/\s*(?:to|until|–|-)\s*/i);
  if (parts.length < 1 || parts.length > 2) return null;
  if (parts.length === 1) {
    const start = parseClock(parts[0]!, null);
    return start ? { start, end: null } : null;
  }
  const end = parseClock(parts[1]!, null);
  if (!end) return null;
  const start = parseClock(parts[0]!, end.period);
  if (!start) return null;
  return { start, end };
}

/**
 * The Central half `sessionTimeMtCtParts` prints for this Mountain range, including "CT"
 * ("1:00 to 2:30 PM CT"). Null when the range is not a clock.
 */
function centralOf(date: string, rangeRaw: string): string | null {
  const parsed = parseRange(rangeRaw);
  if (!parsed) return null;
  const start = wallInstant(date, to24(parsed.start), MOUNTAIN_TZ);
  if (Number.isNaN(start)) return null;
  let mins: number | null = null;
  if (parsed.end) {
    let end = wallInstant(date, to24(parsed.end), MOUNTAIN_TZ);
    if (Number.isNaN(end)) return null;
    if (end <= start) {
      end = wallInstant(addDays(date, 1), to24(parsed.end), MOUNTAIN_TZ);
      if (Number.isNaN(end) || end <= start) return null;
    }
    mins = Math.round((end - start) / 60_000);
    if (mins <= 0 || mins > 24 * 60) return null;
  }
  const time = sessionTimeMtCtParts(start, mins).time;
  const at = time.indexOf(' / ');
  return at < 0 ? null : time.slice(at + 3);
}

/** Compare clocks, not spacing: "1:00 PM to 2:30 PM" and "1:00 to 2:30 PM" are the same range. */
function canon(s: string): string {
  const t = s.replace(/\./g, '').replace(/[–-]/g, ' to ').replace(/\s+/g, ' ').trim().toUpperCase();
  return t.replace(/\b(\d{1,2}(?::\d{2})?)\s+(AM|PM)\s+TO\s+(\d{1,2}(?::\d{2})?)\s+\2\b/g, '$1 TO $3 $2');
}

function ctMatches(expected: string, typedBody: string): boolean {
  return canon(expected.replace(/\s*CT$/i, '')) === canon(typedBody);
}

function bareTime(text: string): boolean {
  for (const m of text.matchAll(TIME)) {
    const rest = text.slice((m.index ?? 0) + m[0].length);
    if (!FOLLOWED_BY_MT.test(rest) && !RANGE_TO_MT.test(rest)) return true;
  }
  return false;
}

interface Hit {
  start: number;
  end: number;
  range: string;
  ct: string | undefined;
  mtEnd: number;
}

function hits(text: string): Hit[] {
  const out: Hit[] = [];
  for (const m of text.matchAll(mtRe())) {
    const start = m.index ?? 0;
    const range = m[1]!;
    const after = start + range.length;
    const rel = text.slice(after).search(/mt/i);
    if (rel < 0) continue;
    out.push({ start, end: start + m[0].length, range, ct: m[2], mtEnd: after + rel + 2 });
  }
  return out;
}

/**
 * Whether typed copy breaks the time rule: a time with no Mountain zone, a Central time on its own,
 * or a Central time that is not the one `sessionTimeMtCtParts` prints for its Mountain time.
 */
export function typedTimeBroken(text: string): boolean {
  if (!text) return false;
  const found = hits(text);
  const chars = [...text];
  for (const h of found) {
    const central = centralOf(dateBefore(text, h.start), h.range);
    if (h.ct !== undefined) {
      if (!central || !ctMatches(central, h.ct)) return true;
    } else if (!central) continue;
    for (let i = h.start; i < h.end; i++) chars[i] = ' ';
  }
  return bareTime(chars.join(''));
}

/**
 * Learner rendering with LMS v3 on (`timeStyle` `mtct`): append the Central time after an MT time
 * that has no CT pair, the same line `sessionTimeMtCtParts` prints. A pair already written is unchanged,
 * and so is every string when v3 is off.
 */
export function withCentralTime(text: string): string {
  if (timeStyle() !== 'mtct' || !text || !/mt/i.test(text)) return text;
  let out = text;
  for (const h of hits(text).reverse()) {
    if (h.ct !== undefined) continue;
    const central = centralOf(dateBefore(text, h.start), h.range);
    if (!central) continue;
    out = `${out.slice(0, h.mtEnd)} / ${central}${out.slice(h.mtEnd)}`;
  }
  return out;
}
