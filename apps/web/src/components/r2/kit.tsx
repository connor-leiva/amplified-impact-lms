import type { ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { Fragment } from 'react';
import clsx from 'clsx';
import { Link } from 'react-router';
import type { AdminStatus, SeatBar } from '@ai/core';
import { Icon } from '../Icon';
import { Button, ButtonLink } from './Button';
import { Empty } from './Empty';
import { useInArea } from './area-context';
import k from './kit.module.css';

// The R2 kit's small pieces (D-160 R2-1c), each the mockup's own (AdminRedesign.jsx): the page head
// (`Head`), `Pill`, `Bar`, the avatar, `Two`, `Facts`, `KV`, `Tabs`, the fields (`Find`, `Sel`, a
// textarea), the staff note and the timeline. `k` is the kit's stylesheet, for a screen's own layout.

export { k };

/**
 * `Head`: an optional way back, the h1 with its status, the description, and the actions. D-253: inside one of the
 * four pages' tabs a page shows its title once (the mockup's `AreaCtx`, `.shd`): it keeps its description and its
 * actions, and drops its own h1 and its way back. Its status stays, beside its actions (Connor, Nov 25, 2026: Support's
 * "Read-only for your role" on Revenue › Payments; the mockup drops it). Billing is the only page in a tab with one.
 */
export function PageHead({
  title,
  meta,
  description,
  right,
  back,
}: {
  title: ReactNode;
  meta?: ReactNode;
  description?: string;
  right?: ReactNode;
  back?: { to: string; label: string };
}) {
  const inArea = useInArea();
  if (inArea)
    return description || meta || right ? (
      <div className={k.shd}>
        {description ? <p className={clsx(k.p, k.s2)}>{description}</p> : <span />}
        {meta || right ? (
          <div className={k.row}>
            {meta}
            {right}
          </div>
        ) : null}
      </div>
    ) : null;
  return (
    <div className={clsx(k.col, k.colM)}>
      {back ? (
        <ButtonLink kind="quiet" to={back.to} className={k.back} icon="r2Back">
          {back.label}
        </ButtonLink>
      ) : null}
      <div className={k.hd}>
        <div className={clsx(k.col, k.colS, k.hdText)}>
          <div className={k.row} style={{ gap: 10 }}>
            <h1 className={k.h1}>{title}</h1>
            {meta}
          </div>
          {description ? <p className={clsx(k.p, k.s2, k.desc)}>{description}</p> : null}
        </div>
        {right ? <div className={k.row}>{right}</div> : null}
      </div>
    </div>
  );
}

const PILL_TONE: Record<AdminStatus['tone'], string | undefined> = {
  ok: k.ok,
  info: k.info,
  run: k.info,
  bad: k.bad,
  warn: k.warn,
  off: undefined,
  neutral: undefined,
};

/** `Pill`: a soft status pill (`.pl`), its tone the status's (running reads as info, off as neutral). */
export function Pill({
  status,
  tone,
  children,
}: {
  status?: AdminStatus;
  tone?: AdminStatus['tone'];
  children?: ReactNode;
}) {
  return <span className={clsx(k.pl, PILL_TONE[tone ?? status?.tone ?? 'neutral'])}>{children ?? status?.label}</span>;
}

/**
 * `Bar`: 6px, green; amber when nearly full; grey when a fixed-seat plan is full. Never red. `pct2`
 * is a second, blue segment after the first (the Overview funnel's "In progress", R2-3).
 */
export function Bar({ pct, pct2, kind = 'ok' }: { pct: number; pct2?: number; kind?: SeatBar }) {
  return (
    <span className={clsx(k.bar, kind === 'hot' && k.hot, kind === 'full' && k.full)}>
      <i style={{ width: `${pct}%` }} />
      {pct2 !== undefined ? <i className={k.b2} style={{ width: `${pct2}%` }} /> : null}
    </span>
  );
}

/**
 * `Stat` (R2-3): a KPI tile, the label over the figure over a muted line, which `tone` colours. A tile
 * that goes somewhere is a link to it, drawn as the mockup's `button.stat`. D-269: one that opens a section of its own
 * page is that button (`onClick`, Revenue's Still to collect and Total revenue), and `info` is the mockup's blue line.
 */
export function Stat({
  label,
  value,
  sub,
  tone,
  to,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'ok' | 'warn' | 'bad' | 'info' | null;
  to?: string | null;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={clsx(k.mu, k.stl)}>{label}</span>
      <span className={k.fig} data-number="">
        {value}
      </span>
      {sub ? (
        <span
          className={clsx(k.me, tone === 'ok' && k.toneOk, tone === 'warn' && k.toneWarn, tone === 'bad' && k.toneBad, tone === 'info' && k.toneInfo)}
        >
          {sub}
        </span>
      ) : null}
    </>
  );
  if (!to && onClick)
    return (
      <button type="button" className={clsx(k.cd, k.stat, k.go, k.statButton)} onClick={onClick}>
        {body}
      </button>
    );
  return to ? (
    <Link to={to} className={clsx(k.cd, k.stat, k.go)}>
      {body}
    </Link>
  ) : (
    <div className={clsx(k.cd, k.stat)}>{body}</div>
  );
}

/** `Skel` (R2-3): a card of shimmering lines while a screen loads (the mockup's `Gate` loading state). */
export function Skel({ lines = 5 }: { lines?: number }) {
  return (
    <div className={clsx(k.cd, k.skel)} role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className={k.sk} style={{ width: `${88 - i * 12}%` }} />
      ))}
    </div>
  );
}

/**
 * `ErrorState` (R2-3b): the mockup's `ErrBox`, a list that didn't load, its words the Console's own
 * (`errorCopy`: "Too many requests." on a 429), and Retry.
 */
export function ErrorState({
  copy,
  onRetry,
}: {
  copy: { title: string; body: string; retry: string };
  onRetry: () => void;
}) {
  return (
    <Empty icon="r2Incidents" tone="bad" role="alert" title={copy.title} body={copy.body}>
      <Button icon="r2Refresh" className={k.retry} onClick={onRetry}>
        {copy.retry}
      </Button>
    </Empty>
  );
}

/**
 * `TapCheck` (R2-3a): a checkbox in a 44px target, for a phone. The box is drawn by a decorative
 * checkbox; the real control is a transparent one over the whole target (the table's phone pattern).
 */
export function TapCheck({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <span className={k.tapBox}>
      <input
        type="checkbox"
        className={k.chk}
        checked={checked}
        disabled={disabled}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        type="checkbox"
        className={k.hit}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
    </span>
  );
}

/**
 * `CheckCell` (R2-3b): a permission matrix's box and its word ("Yes", "No"). With `onToggle` it is the
 * mockup's toggle (D-160 R2-3b, editable Roles): a click asks the caller, which confirms before anything
 * changes, so the box stays as it is until then. Without, it is disabled, with `title` saying why. A box
 * fixed by product rules carries the lock and says so in its title and accessible name. On a phone the
 * word comes first ("Allowed", "Not allowed"), as the mockup's card, and a toggle's real control is a
 * transparent box over the whole 44px row (`TapCheck`'s pattern) behind the drawn one, so the drawing
 * is the mockup's and the target is the row's.
 */
export function CheckCell({
  label,
  on,
  locked,
  word,
  phone,
  title,
  onToggle,
}: {
  /** The box's accessible name: `{capability}, {role}`. */
  label: string;
  on: boolean;
  locked?: boolean;
  word: string;
  phone?: boolean;
  /** Why a disabled box is disabled. */
  title?: string;
  onToggle?: () => void;
}) {
  const live = !!onToggle && !locked;
  const name = locked ? `${label}. Fixed by product rules` : label;
  const box =
    live && phone ? (
      <>
        <input
          type="checkbox"
          className={clsx(k.chk, k.drawn)}
          checked={on}
          readOnly
          tabIndex={-1}
          aria-hidden="true"
        />
        <input type="checkbox" className={k.hit} aria-label={name} checked={on} onChange={onToggle} />
      </>
    ) : live ? (
      <input type="checkbox" className={k.chk} checked={on} onChange={onToggle} aria-label={name} />
    ) : (
      <input type="checkbox" className={k.chk} checked={on} disabled readOnly aria-label={name} />
    );
  const group = locked ? (
    <span className={clsx(k.row, k.nw, k.mu, k.lockGroup)}>
      {box}
      <Icon name="r2Lock" size={14} strokeWidth={1.75} />
    </span>
  ) : (
    box
  );
  const why = locked ? 'Fixed by product rules' : live ? undefined : title;
  return phone ? (
    <span className={clsx(k.row, k.nw, k.check)} title={why}>
      {word}
      {group}
    </span>
  ) : (
    <label className={clsx(k.row, k.nw, k.check, live && k.live)} title={why}>
      {group}
      <span className={k.mu}>{word}</span>
    </label>
  );
}

export function Avatar({ initials }: { initials: string }) {
  return (
    <span className={k.av} aria-hidden="true">
      {initials}
    </span>
  );
}

/** "elena@northshoregroup.example" may break after the @ (the mockup's `brk`). */
export const breakAt = (s: string): ReactNode =>
  s.includes('@')
    ? s.split('@').map((p, i) => (
        <Fragment key={i}>
          {i > 0 ? (
            <>
              @<wbr />
            </>
          ) : null}
          {p}
        </Fragment>
      ))
    : s;

/**
 * D-267 (PR #286's review): words with a time in MT and CT, "Dec 9, 9:14 PM MT / 10:14 PM CT" (`adminStamp`), as the R2
 * reference's `Stamp` draws them. `two`: a table's narrow column, the MT moment over its zones ("Dec 9, 9:14 PM" over
 * "MT / 10:14 PM CT"); `fx`: a key fact's, one line, and those two on a phone. Otherwise a line never breaks inside a
 * time, between a time and its zone, or before the "/". Words with no MT / CT read as they are ("Invite pending").
 */
export function Stamp({ v, two, fx }: { v: string; two?: boolean; fx?: boolean }) {
  const i = v.indexOf(' MT / ');
  if (i < 0) return <>{v}</>;
  if (fx)
    return (
      <span className={k.tzp}>
        <span>{v.slice(0, i)}</span> <span>{v.slice(i + 1)}</span>
      </span>
    );
  if (two)
    return (
      <span className={k.tz2}>
        <span>{v.slice(0, i)}</span> <span>{v.slice(i + 1)}</span>
      </span>
    );
  return (
    <>
      {v.split(/(\d{1,2}:\d{2} [AP]M MT \/|\d{1,2}:\d{2} [AP]M CT)/).map((p, j) =>
        j % 2 ? (
          <span key={j} className={k.nowrap}>
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

/** Hyphenated words stay whole when the line wraps ("Fair-Housing-checked"): the mockup's `nb` (R2-2). */
export const keepHyphens = (s: string): ReactNode =>
  s.includes('-')
    ? s.split(/(\S+-\S+)/).map((p, i) =>
        i % 2 ? (
          <span key={i} className={k.nowrap}>
            {p}
          </span>
        ) : (
          p
        ),
      )
    : s;

/** `Two`: a name over a muted second line. `to` makes the name a link. */
export function Two({ a, b, mono, to }: { a: string; b: string; mono?: boolean; to?: string }) {
  return (
    <div className={clsx(k.col, k.col0)}>
      {to ? (
        <Link to={to} className={clsx(k.w5, k.el, k.nm)}>
          {a}
        </Link>
      ) : (
        <span className={clsx(k.w5, k.el)}>{a}</span>
      )}
      <span className={clsx(k.me, k.el, mono && k.mo)}>{breakAt(b)}</span>
    </div>
  );
}

/** `Facts`: the key-facts strip. */
export function Facts({ items }: { items: readonly { label: string; value: ReactNode; wide?: boolean }[] }) {
  return (
    <div className={k.fx}>
      {items.map((f) => (
        <div key={f.label} className={f.wide ? k.fxw : undefined}>
          <span className={k.me}>{f.label}</span>
          <span className={clsx(k.w5, k.el)} data-number="">
            {typeof f.value === 'string' ? <Stamp v={f.value} fx /> : f.value}
          </span>
        </div>
      ))}
    </div>
  );
}

/** `KV`: label and value pairs. `stacked` is the mockup's `.kvs .kv`: each label over its value (D-169). */
export function KV({ rows, stacked }: { rows: readonly { label: string; value: ReactNode }[]; stacked?: boolean }) {
  return (
    <dl className={clsx(k.kv, stacked && k.kvs)}>
      {rows.map((r) => (
        <Fragment key={r.label}>
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

export interface TabDef<T extends string> {
  id: T;
  label: string;
  count?: number | string;
}

/**
 * `Tabs`: an underlined tab list; on a phone, one select (the mockup's "Section"). D-253: inside one of the four pages'
 * tabs, a page's own tabs are a segmented control (the mockup's `.sgm.stb`), and on a phone still the select.
 */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  phone,
  label,
  className,
}: {
  tabs: readonly TabDef<T>[];
  value: T;
  onChange: (v: T) => void;
  phone: boolean;
  label: string;
  /** The tab list's (or the phone's select's) own class: one of the four pages' tabs scroll sideways (D-253). */
  className?: string;
}) {
  const inArea = useInArea();
  if (phone)
    return (
      <select
        className={clsx(k.in, k.select, k.full, className)}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {tabs.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
    );
  if (inArea)
    return (
      <div className={k.sgm} role="tablist" aria-label={label}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={value === t.id}
            className={clsx(value === t.id && k.on)}
            onClick={() => onChange(t.id)}
          >
            {t.label}
            {t.count !== undefined ? (
              <span className={k.sgmCount} data-number="">
                {t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    );
  return (
    <div className={clsx(k.tabs, className)} role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          className={clsx(k.tab, value === t.id && k.on)}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.count !== undefined ? (
            <span className={clsx(k.mu, k.count)} data-number="">
              {t.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/** `Find`: the filter box with its search glyph. */
export function Find({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <span className={k.sin}>
      <Icon name="r2Search" size={16} strokeWidth={1.75} />
      <input
        className={k.in}
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  );
}

/** `Sel`: a select with the mockup's chevron. */
export function Sel({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={clsx(k.in, k.select, className)} {...rest} />;
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={clsx(k.in, k.area, className)} {...rest} />;
}

/** A staff note: who and when, then the words. */
export function Note({ who, when, body }: { who: string; when: string; body: string }) {
  return (
    <div className={clsx(k.note, k.col, k.colS)}>
      <span>
        <span className={k.w5}>{who}</span>{' '}
        <span className={k.me}>
          · <Stamp v={when} />
        </span>
      </span>
      <p className={clsx(k.p, k.s2)}>{body}</p>
    </div>
  );
}

/**
 * The activity timeline (`.tl`). D-283: an item may carry `extra` (muted, after a dot), its `step` (`data-step`, so a
 * drawer opened at a step scrolls to it) and `hit` (`.tl.tlHit`, the mockup's `.tl.hit`: the step's items marked); `when` null draws no stamp
 * (a sign-in whose day alone is recorded).
 */
export function Timeline({ items }: { items: readonly { key: string; text: ReactNode; when: string | null; extra?: string | null; step?: string | null; hit?: boolean }[] }) {
  return (
    <>
      {items.map((a) => (
        <div key={a.key} className={clsx(k.tl, a.hit && k.tlHit)} data-step={a.step ?? undefined}>
          <div>
            {a.text}
            {a.extra ? <span className={k.me}> · {a.extra}</span> : null}
          </div>
          {a.when !== null ? (
            <div className={clsx(k.me, k.mo)}>
              <Stamp v={a.when} />
            </div>
          ) : null}
        </div>
      ))}
    </>
  );
}

/** A lock and the reason a value can't change here (the mockup's Seat tier lines). */
export function Locked({ children }: { children: ReactNode }) {
  return (
    <span className={k.row} style={{ gap: 6 }}>
      <Icon name="r2Lock" size={16} strokeWidth={1.75} />
      {children}
    </span>
  );
}
