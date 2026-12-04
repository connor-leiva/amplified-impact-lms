// D-280: the steps the fixture's learners have opened, as page views would record them. Set by the parity fixture
// (`parity-r2-insights.ts`, the mockup's "O" cells) when it builds its db; read by Cohort › Insights' fixture rows
// (`fixtureInsights`). FIXTURE ONLY: nothing sets it in the http build, so it stays empty there.

let opened: readonly { userId: string; step: string }[] = [];

export const fixtureOpened = (): readonly { userId: string; step: string }[] => opened;
export function setFixtureOpened(rows: readonly { userId: string; step: string }[]): void {
  opened = rows;
}
