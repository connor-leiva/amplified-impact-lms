import { Stamp, k } from '../../../../components/r2/kit';
import type { InsApi } from './api';
import { INS_COPY as C, whenOr } from './insights.vm';
import { Footnote, InsEmpty } from './parts';

// D-278, spec § 14 PR 1: Time and Never Clicked before their data exists. Each draws its own "before tracking" empty
// state (spec §§ 12.4, 12.6) and its footnote. PR 5 (the heartbeat) fills Time; PR 3 (client events) fills Never Clicked.

export function TimeView({ api }: { api: InsApi }) {
  return (
    <div className={k.col}>
      <InsEmpty icon="r2Usage" title={C.time.empty(whenOr(api.m.trackingStartedAt))} />
      <Footnote>{C.time.note}</Footnote>
    </div>
  );
}

export function ClicksView({ api }: { api: InsApi }) {
  const when = whenOr(api.m.trackingStartedAt);
  return (
    <div className={k.col}>
      <InsEmpty icon="r2Eye" title={C.clicks.empty(when)} />
      <Footnote>
        <Stamp v={C.clicks.note(when)} />
      </Footnote>
    </div>
  );
}
