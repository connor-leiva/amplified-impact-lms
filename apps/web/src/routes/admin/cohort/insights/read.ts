import type { InsightsClicks, InsightsData, InsightsTime, InsightsVideos } from '@ai/core/cohort-insights';

// D-278: Cohort › Insights' five reads, once for the whole cohort. D-283: the person page's Learning Activity tab reads
// the same for the learner's cohort.

export async function readInsights(cohortId: string): Promise<InsightsData> {
  const get = async <T,>(path: string): Promise<T> => {
    const res = await fetch(`/api/console/insights/${encodeURIComponent(cohortId)}/${path}`, { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as T;
  };
  const [summary, usage, clicks, videos, time] = await Promise.all([
    get<InsightsData['summary']>('summary'),
    get<InsightsData['usage']>('usage?range=cohort'),
    get<InsightsClicks>('clicks'),
    get<InsightsVideos>('videos'),
    get<InsightsTime>('time?range=cohort'),
  ]);
  return { summary, usage, clicks, videos, time };
}
