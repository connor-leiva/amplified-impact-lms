import clsx from 'clsx';
import type { ReactNode } from 'react';
import { dayLabel } from '@ai/core';
import { STEP_STATE_LABEL, dayShort } from '@ai/core/cohort-insights';
import type { IconName } from '@ai/core';
import type { InsLearner, StepState } from '@ai/core/cohort-insights';
import { Icon } from '../../../../components/Icon';
import { Button } from '../../../../components/r2/Button';
import { Empty } from '../../../../components/r2/Empty';
import { Pill, Stamp, k } from '../../../../components/r2/kit';
import { INS_COPY, STATE_CLASS } from './insights.vm';
import s from './Insights.module.css';

// D-278: the small pieces every Insights view draws (insights-screens.jsx's `NumLk`, `HCell`, `InsBars`, `InsEmpty`).

/** A number that opens the list it counts (ADMIN-RESTRUCTURE-SPEC § 4 rule 1): the kit's link, `data-number` on it. */
export function NumLk({ v, on, title }: { v: string | number; on: () => void; title?: string }) {
  return (
    <button
      type="button"
      className={clsx(k.lk, s.nl)}
      data-number=""
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        on();
      }}
    >
      {v}
    </button>
  );
}

/** "Dec 8, 9:14 AM" over "MT / 10:14 AM CT", or "Never". */
export const LastStamp = ({ v }: { v: string }) => <Stamp v={v} two />;

/** A learner's name, a Test pill when they are one, and their team under it. */
export function LearnerTwo({ l }: { l: InsLearner }) {
  return (
    <div className={clsx(k.col, k.col0)}>
      <span className={clsx(k.w5, k.el)}>
        {l.name}
        {l.test ? (
          <>
            {' '}
            <Pill>Test</Pill>
          </>
        ) : null}
      </span>
      <span className={clsx(k.me, k.el)}>{l.team}</span>
    </div>
  );
}

/** The heatmap's glyph: a check, a half dot, a dot, a dash or a lock. */
export function HGlyph({ st }: { st: StepState }) {
  if (st === 'done') return <Icon name="r2Check" size={12} strokeWidth={2.6} />;
  if (st === 'locked') return <Icon name="r2Lock" size={11} strokeWidth={1.75} />;
  return <i className={clsx(s.hg, s[STATE_CLASS[st]])} />;
}

/** A heatmap cell: a glyph and a word in its name, never colour alone. A locked cell opens nothing. */
export function HCell({ st, label, dim, on }: { st: StepState; label: string; dim?: boolean; on?: () => void }) {
  const cls = clsx(s.hc, s[STATE_CLASS[st]], dim && s.dim);
  const name = label.endsWith(STEP_STATE_LABEL[st]) ? label : `${label}: ${STEP_STATE_LABEL[st]}`;
  if (st === 'locked' || !on)
    return (
      <span className={cls} role="img" aria-label={name} title={name}>
        <HGlyph st={st} />
      </span>
    );
  return (
    <button type="button" className={cls} aria-label={name} title={name} onClick={on}>
      <HGlyph st={st} />
    </button>
  );
}

export interface BarSeries {
  label: string;
  /** `for` or `info`: the bar's token. */
  tone: 'for' | 'info';
  unit: string;
  v: (day: string) => number;
}

/** Bars by program day: one series (each bar labelled) or two (a legend beside the chart). Each day opens who it counts. */
export function DayBars({ days, series, onDay, label, phone }: { days: readonly string[]; series: readonly BarSeries[]; onDay: (day: string) => void; label: string; phone: boolean }) {
  const max = Math.max(1, ...days.flatMap((d) => series.map((x) => x.v(d))));
  const every = Math.ceil(days.length / (phone ? 4 : 9));
  const says = (d: string) => series.map((x) => `${x.v(d)} ${x.unit}`);
  return (
    <div>
      <div className={s.cbs} role="group" aria-label={label}>
        {days.map((d) => (
          <button key={d} type="button" className={s.cbg} data-number="" aria-label={`${dayShort(d)}: ${says(d).join(', ')}`} onClick={() => onDay(d)}>
            {series.map((x) => (
              <span key={x.label} className={s.cbc}>
                {series.length === 1 ? <span className={clsx(s.cbv, k.tn)}>{x.v(d)}</span> : null}
                <i className={clsx(s.cbr, s[x.tone])} style={{ height: `${(x.v(d) / max) * 100}%`, opacity: x.v(d) ? 1 : 0 }} />
              </span>
            ))}
            <span className={s.cbt}>
              {dayShort(d)} · {says(d).join(' · ')}
            </span>
          </button>
        ))}
      </div>
      <div className={s.cbx} aria-hidden="true">
        {days.map((d, i) => (
          <span key={d}>{i % every === 0 || i === days.length - 1 ? (phone ? dayLabel(d) : dayShort(d)) : ''}</span>
        ))}
      </div>
    </div>
  );
}

/** An empty card: the spec's words, and Clear Filters when filters made it empty. */
export function InsEmpty({ icon, title, clear }: { icon: IconName; title: string; clear?: () => void }) {
  return (
    <section className={k.cd}>
      <Empty icon={icon} title={title}>
        {clear ? <Button onClick={clear}>{INS_COPY.clear}</Button> : null}
      </Empty>
    </section>
  );
}

export const NoMatch = ({ clear }: { clear?: () => void }) => <InsEmpty icon="r2Search" title={INS_COPY.noMatch} clear={clear} />;

/** The muted note under a view. */
export const Footnote = ({ children }: { children: ReactNode }) => <p className={clsx(k.p, k.me)}>{children}</p>;
