import type { InsightsModel, PeopleFilter, VideoDrawerFilter } from '@ai/core/cohort-insights';
import type { TimeDrawerOf } from '@ai/core/cohort-insights-time';
import type { TimelineChip } from '@ai/core/cohort-insights-timeline';

// D-278: what Cohort › Insights hands each of its views.

/** What a drawer shows: a learner (at a step), a video's learners, a day's sign-ins and lesson plays, or a thing's clicks. */
export type DrawerItem =
  /** D-283: `chips`, the timeline's kinds to start on (a video's list opens on Watching, a thing's on Clicks). */
  | { k: 'learner'; id: string; at?: string; chips?: readonly TimelineChip[] }
  | { k: 'video'; key: string; st: VideoDrawerFilter }
  | { k: 'usage'; day: string }
  /** D-280: a thing worth clicking, with who clicked it, who never did, or both. */
  | { k: 'thing'; id: string; st: 'All' | 'Clicked' | 'Never' }
  /** D-282: the learners behind a time figure: a day's bar, a step's or a surface's. */
  | { k: 'time'; of: TimeDrawerOf };

export interface InsApi {
  m: InsightsModel;
  phone: boolean;
  /** The data is loading, or failed to. */
  load: boolean;
  err: boolean;
  retry: () => void;
  open: (d: DrawerItem) => void;
  /** People, filtered (a tile, a % Done, a team's count). */
  toPeople: (pf: PeopleFilter | null, extra?: { q?: string; team?: string }) => void;
}
