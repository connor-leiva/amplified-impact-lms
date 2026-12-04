import clsx from 'clsx';
import { useState } from 'react';
import { NO_STEPS_FILTERS, STEPS_SORTS, STEP_STATE_LABEL, stepLabel, stepsVM } from '@ai/core/cohort-insights';
import type { StepState, StepsFilters, StepsSort } from '@ai/core/cohort-insights';
import { ErrorState, Find, Sel, Skel, k } from '../../../../components/r2/kit';
import { Icon } from '../../../../components/Icon';
import { errorCopy } from '../../../console/console.vm';
import { Seg } from '../parts';
import type { InsApi } from './api';
import { INS_COPY as C, STATE_CLASS } from './insights.vm';
import { Footnote, HCell, HGlyph, InsEmpty, NoMatch, NumLk } from './parts';
import s from './Insights.module.css';

// D-278, spec § 12.3: Steps. Where does the cohort stall? Learners (or teams) down, steps across under their week. A cell
// opens that learner's drawer at the step; % Done opens People, who has not finished it. Opened is drawn only once page
// views are recorded (PR 3), so before then the legend leaves it out.

export function StepsView({ api, rows: mode, setRows }: { api: InsApi; rows: 'learners' | 'teams'; setRows: (v: 'learners' | 'teams') => void }) {
  const { m, open, toPeople, load, err, retry, phone } = api;
  const [f, setF] = useState<Omit<StepsFilters, 'mode'>>(NO_STEPS_FILTERS);
  const set = (p: Partial<StepsFilters>) => setF((x) => ({ ...x, ...p }));
  const clear = () => setF(NO_STEPS_FILTERS);
  const vm = stepsVM(m, { ...f, mode });
  const states: StepState[] = m.opened ? ['done', 'partial', 'opened', 'none', 'locked'] : ['done', 'partial', 'none', 'locked'];

  let body = null;
  if (err) body = <section className={k.cd}><ErrorState copy={errorCopy('failed')} onRetry={retry} /></section>;
  else if (load) body = <Skel lines={6} />;
  else if (vm.noneOpen) body = <InsEmpty icon="r2Curriculum" title={C.steps.noneOpen} />;
  else if (vm.noLearners) body = <InsEmpty icon="r2Learners" title={C.steps.noLearners} />;
  else if (!vm.rows.length) body = <NoMatch clear={clear} />;

  return (
    <div className={k.col}>
      <div className={s.filters}>
        <Seg label="Rows" value={mode} onChange={setRows} options={C.steps.modes} />
        <Sel aria-label="Week" value={f.week ?? ''} onChange={(e) => set({ week: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">{C.videos.allWeeks}</option>
          {m.weeks.map((w) => (
            <option key={w.n} value={w.n}>
              Week {w.n}
            </option>
          ))}
        </Sel>
        <Sel aria-label="Highlight" value={f.highlight ?? ''} onChange={(e) => set({ highlight: (e.target.value || null) as StepState | null })}>
          <option value="">{C.steps.allStates}</option>
          {states.map((x) => (
            <option key={x} value={x}>
              {STEP_STATE_LABEL[x]}
            </option>
          ))}
        </Sel>
        <Sel aria-label="Sort Rows" value={f.sort} onChange={(e) => set({ sort: e.target.value as StepsSort })}>
          {STEPS_SORTS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Sel>
        <Find value={f.q} onChange={(q) => set({ q })} placeholder={C.steps.find} />
      </div>
      {body ?? (
        <section className={clsx(k.cd, phone && s.ph)}>
          <div className={s.hmw} role="region" aria-label="Step heatmap" tabIndex={0}>
            <table className={s.hm}>
              <colgroup>
                <col className={s.c0} />
                {vm.columns.map((c) => (
                  <col key={c.step.key} className={s.cs} />
                ))}
              </colgroup>
              <thead>
                <tr className={s.hr1}>
                  <th className={s.hn} scope="col">
                    <span className={k.me}>{mode === 'teams' ? 'Team' : 'Learner'}</span>
                  </th>
                  {vm.weeks.map((w) => (
                    <th key={w.n} colSpan={w.span} scope="colgroup" className={clsx(s.hw, s.wb)} title={`Week ${w.n}: ${w.title}${w.open ? '' : '. Locked until it opens.'}`}>
                      Week {w.n}: {w.title}
                    </th>
                  ))}
                </tr>
                <tr className={s.hr2}>
                  <th className={s.hn}>
                    <span className={k.me}>Step</span>
                  </th>
                  {vm.columns.map((c) => (
                    <th key={c.step.key} scope="col" className={clsx(s.hs, c.step.s === 1 && s.wb)} title={`${stepLabel(c.step)}: ${c.step.title}`}>
                      {c.step.s}
                    </th>
                  ))}
                </tr>
                <tr className={s.hr3}>
                  <th className={s.hn}>
                    <span className={k.me}>% Done</span>
                  </th>
                  {vm.columns.map((c) => (
                    <th key={c.step.key} className={clsx(s.hp, c.step.s === 1 && s.wb)}>
                      {c.pctDone !== null ? (
                        <NumLk
                          v={c.pctDone}
                          title={`${c.pctDone}% done. Opens who has not finished ${stepLabel(c.step)}`}
                          on={() => toPeople({ k: 'notdone', step: c.step.key }, f.q ? { q: f.q } : undefined)}
                        />
                      ) : (
                        <span className={k.mu} role="img" aria-label="Locked">
                          <Icon name="r2Lock" size={11} strokeWidth={1.75} />
                        </span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {vm.rows.map((r) => (
                  <tr key={r.id}>
                    <th className={s.hn} scope="row">
                      {mode === 'teams' ? (
                        <>
                          <span className={clsx(k.w5, k.el, s.blk)}>{r.name}</span>
                          <span className={clsx(k.me, k.el, s.blk)}>
                            <NumLk v={r.sub} title="Opens People for this team" on={() => toPeople(null, { team: r.name })} />
                          </span>
                        </>
                      ) : (
                        <>
                          <button type="button" className={clsx(k.lk, k.el)} onClick={() => open({ k: 'learner', id: r.id })}>
                            {r.name}
                          </button>
                          <span className={clsx(k.me, k.el, s.blk)}>{r.sub}</span>
                        </>
                      )}
                    </th>
                    {r.cells.map((c) => (
                      <td key={c.step.key} className={c.step.s === 1 ? s.wb : undefined}>
                        <HCell
                          st={c.state}
                          label={c.label}
                          dim={!!f.highlight && c.state !== f.highlight}
                          on={mode === 'teams' ? () => toPeople({ k: 'notdone', step: c.step.key }, { team: r.name }) : () => open({ k: 'learner', id: r.id, at: c.step.key })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={s.hlg}>
            {states.map((x) => (
              <span key={x} className={s.lgi}>
                <span className={clsx(s.hc, s[STATE_CLASS[x]])} aria-hidden="true">
                  <HGlyph st={x} />
                </span>
                {STEP_STATE_LABEL[x]}
              </span>
            ))}
          </div>
        </section>
      )}
      <Footnote>{C.steps.note}</Footnote>
    </div>
  );
}
