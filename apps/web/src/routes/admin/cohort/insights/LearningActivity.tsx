import { useEffect, useMemo, useState } from 'react';
import { insightsModel } from '@ai/core/cohort-insights';
import type { InsightsData } from '@ai/core/cohort-insights';
import { ErrorState, Skel, k } from '../../../../components/r2/kit';
import { useDb, useNow } from '../../../../data/hooks';
import { errorCopy } from '../../../console/console.vm';
import { INS_COPY as C, fixtureInsights } from './insights.vm';
import { LearnerTimeline } from './LearnerTimeline';
import { InsEmpty } from './parts';
import { readInsights } from './read';

// D-283 (spec § 12.7): the person page's Learning Activity tab (`/admin/people/:id?tab=insights`). The learner's timeline,
// as the Insights drawer shows it, over their cohort's Insights (the same five reads, so Time In Range and the step
// states match Cohort › Insights at its default range). A learner with no cohort has nothing recorded to show here.

const FIXTURE = import.meta.env.VITE_DATA_SOURCE === 'fixture';

type Load = { kind: 'loading' } | { kind: 'ready'; data: InsightsData } | { kind: 'failed' };

export function LearningActivity({ userId }: { userId: string }) {
  const db = useDb();
  const now = useNow(60_000);
  const cohortId = db.users.find((u) => u.id === userId)?.cohortId ?? null;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!cohortId) return;
    if (FIXTURE) {
      setLoad({ kind: 'ready', data: fixtureInsights(db, cohortId, now) });
      return;
    }
    let alive = true;
    setLoad({ kind: 'loading' });
    readInsights(cohortId).then(
      (data) => alive && setLoad({ kind: 'ready', data }),
      () => alive && setLoad({ kind: 'failed' }),
    );
    return () => {
      alive = false;
    };
    // `now` moves each minute; the read is the cohort's, once per visit (and per Retry).
  }, [cohortId, tries, db]);

  const data = load.kind === 'ready' ? load.data : null;
  const m = useMemo(() => (cohortId ? insightsModel({ db, cohortId, now, range: '7d', showTest: true, data }) : null), [db, cohortId, now, data]);
  const l = m?.learners.find((x) => x.id === userId) ?? null;

  if (!m || !l) return <InsEmpty icon="r2Audit" title={C.timeline.empty} />;
  if (load.kind === 'failed')
    return (
      <section className={k.cd}>
        <ErrorState copy={errorCopy('failed')} onRetry={() => setTries((n) => n + 1)} />
      </section>
    );
  if (load.kind === 'loading') return <Skel lines={6} />;
  return <LearnerTimeline m={m} l={l} />;
}
