import { k } from '../../../../components/r2/kit';
import type { InsApi } from './api';
import { INS_COPY as C, whenOr } from './insights.vm';
import { Footnote, InsEmpty } from './parts';

// D-278, spec § 14 PR 1: Time before its data exists: its own "before tracking" empty state (spec § 12.4) and its
// footnote. PR 5 (the heartbeat) fills it. Never Clicked has its own view since PR 3 (D-280, `ClicksView.tsx`).

export function TimeView({ api }: { api: InsApi }) {
  return (
    <div className={k.col}>
      <InsEmpty icon="r2Usage" title={C.time.empty(whenOr(api.m.trackingStartedAt))} />
      <Footnote>{C.time.note}</Footnote>
    </div>
  );
}
