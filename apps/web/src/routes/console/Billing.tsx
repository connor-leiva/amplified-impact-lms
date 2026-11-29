import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { SEAT_TIER_GATED } from '@ai/core';
import type { BillingActionResult, ConsoleCap } from '@ai/core';
import { Button } from '../../components/r2/Button';
import type { MenuEntry } from '../../components/r2/Menu';
import { Page } from '../../components/r2/Page';
import { Status } from '../../components/r2/Status';
import { Table } from '../../components/r2/Table';
import type { Column } from '../../components/r2/Table';
import { PageHead, Pill, Sel, Skel, Tabs, Two, k, Stamp } from '../../components/r2/kit';
import { BILLING_READ, masqueradeActive } from '../../data/console';
import type { BillingListKind, BillingRows, ConsoleApi } from '../../data/console';
import { useDb } from '../../data/hooks';
import { useAdminChrome } from '../../shell/admin/chrome';
import { useViewportWidth } from '../../shell/hooks';
import { BillingActionDialog } from './BillingAction';
import { Denied, NotFound } from './Denied';
import { LoadError } from './LoadError';
import { useConsoleGate } from './useConsoleGate';
import { useConsolePages, useConsoleRecord } from './useConsoleData';
import {
  BILLING_COPY as C,
  PAYMENT_TABS,
  actionTarget,
  billingSummaryVM,
  billingTabPath,
  customerVM,
  failedVM,
  filterByProduct,
  invoiceVM,
  isBillingTab,
  isPaymentProduct,
  paymentProductLabel,
  paymentProductOptions,
  refundVM,
  subscriptionVM,
} from './billing.vm';
import type {
  ActionTarget,
  BillingSummaryVM,
  BillingTab,
  CustomerVM,
  FailedVM,
  InvoiceVM,
  RefundVM,
  SubscriptionVM,
} from './billing.vm';

// /admin/billing[/:tab] on R2 (D-163, spec § 7.6): the mockup's `Billing()`. The Summary (MRR,
// subscriptions, failed payments, refunds; the plan lines; the AI Accelerator with its D-154 seat count
// and its view-only cap) and five lists from Stripe. A row opens its workspace when one matches.
// A row's "…" is drawn only where the mockup draws one (Invoices, Failed payments; no chrome it doesn't
// draw, the shepherd's eye check), and there it also offers "View in Stripe". D-164: Invoices' "Refund…"
// and "Void invoice…" open their confirmed dialogs for Owner and Admin (danger items, as the mockup draws
// them), are hidden for Support (spec § 7.6) and locked during a masquerade; afterwards the lists and the
// summary are read again. An invoice on a Team Plan subscription's "…" also draws "Change seat tier…",
// disabled with its reason: its gate failed (spec § 15).

const stripe = (url: string | null): MenuEntry[] =>
  url ? [{ label: C.menu.stripe, onSelect: () => void window.open(url, '_blank', 'noopener') }] : [];

/** Revenue › Payments (`/admin/revenue/payments[/:tab]`): Billing's five lists. */
export function Component() {
  return <Billing />;
}

// D-253: Payments keeps Billing's description (the mockup's words) and its lists as a segmented control, Customers
// first. R-5 Phase 8 (D-269): Revenue › Summary is the mockup's Revenue (`routes/admin/revenue/RevenueSummary.tsx`), so
// Billing's own Summary (its four tiles, Plan economics and the one AI Accelerator card) is drawn nowhere now; the
// summary is still read here for the Failed payments tab's count.
function Billing() {
  const { tab: raw } = useParams();
  const tab: Exclude<BillingTab, 'summary'> | null = raw === undefined ? 'customers' : isBillingTab(raw) && raw !== 'summary' ? raw : null;
  const gate = useConsoleGate('billing');
  const navigate = useNavigate();
  // D-272: the product filter is in the address, so a By Product row can open this list filtered, and a reload keeps it.
  const [params, setParams] = useSearchParams();
  const rawProduct = params.get('product') ?? '';
  const product = isPaymentProduct(rawProduct) ? rawProduct : '';
  const db = useDb();
  const productOptions = useMemo(() => {
    const options = paymentProductOptions(db.cohorts);
    return product && !options.some((o) => o.value === product) ? [...options, { value: product, label: paymentProductLabel(product) }] : options;
  }, [db.cohorts, product]);
  const setProduct = (value: string) => {
    const next = new URLSearchParams(params);
    if (value && isPaymentProduct(value)) next.set('product', value);
    else next.delete('product');
    setParams(next, { replace: true });
  };
  const phone = useViewportWidth() < 768;
  const api = gate.kind === 'ready' ? gate.api : null;
  const { toast } = useAdminChrome();
  // D-164: the open refund or void dialog, and a count that reads Billing again after one succeeds.
  const [acting, setActing] = useState<ActionTarget | null>(null);
  const [version, setVersion] = useState(0);
  const summary = useConsoleRecord(api, (a) => a.billingSummary(), `summary:${version}`);
  // The fixture's sample qualifiers (the mockup's "· sample"); the http client has none.
  const vm = useMemo(
    () => (summary.data ? billingSummaryVM(summary.data, api?.billingSample?.() ?? null) : null),
    [summary.data, api],
  );
  // D-269: the summary was read, so the sidebar's "N failed" is known now.
  useEffect(() => {
    if (summary.data) window.dispatchEvent(new Event(BILLING_READ));
  }, [summary.data]);

  if (gate.kind === 'hidden') return null;
  if (gate.kind === 'denied') return <Denied what={C.title} role={gate.role} />;
  if (tab === null) return <NotFound />;
  // Support reads billing and changes nothing (D3): the head says so, and the actions are hidden.
  // The viewer's capabilities as the server grants them (`/api/console/me`: the role, and the Owner's
  // Roles & Permissions changes, D-160 R2-3b), so an Admin whose refund row is off sees no action.
  const has = (cap: ConsoleCap) => gate.kind === 'ready' && gate.me.caps.includes(cap);
  const canAct = has('billing.refund');
  const ro = gate.kind === 'ready' && !canAct;
  const can = { refund: canAct, void: has('billing.void'), tier: has('billing.seat_tier') };
  const done = (r: BillingActionResult) => {
    setActing(null);
    toast(C.action.toast[r.action]);
    setVersion((n) => n + 1);
  };
  const tabs = PAYMENT_TABS.map((id) => ({
    id,
    label: C.tabs[id],
    ...(id === 'failed' && vm ? { count: vm.failedCount } : {}),
  }));

  return (
    <Page>
      <PageHead title={C.title} meta={ro ? <Pill tone="neutral">{C.readOnly}</Pill> : undefined} description={C.description} />
      <Tabs
        tabs={tabs}
        value={tab}
        onChange={(t) => {
          const q = params.toString();
          navigate(`${billingTabPath(t)}${q ? `?${q}` : ''}`);
        }}
        phone={phone}
        label={C.sections}
      />
      <div className={k.row}>
        <Sel aria-label={C.product.label} value={product} onChange={(e) => setProduct(e.target.value)}>
          {productOptions.map((o) => (
            <option key={o.value || 'all'} value={o.value}>
              {o.label}
            </option>
          ))}
        </Sel>
      </div>
      {gate.kind === 'error' ? (
        <LoadError failure={gate.failure} retry={gate.retry} />
      ) : api ? (
        <List
          key={tab}
          kind={tab}
          api={api}
          can={can}
          version={version}
          product={product}
          skills={vm?.skillPurchases ?? []}
          act={setActing}
          open={(href) => navigate(href)}
        />
      ) : (
        <Skel lines={3} />
      )}
      {acting && api ? (
        <BillingActionDialog api={api} target={acting} onClose={() => setActing(null)} onDone={done} />
      ) : null}
    </Page>
  );
}

/** Today's Skill Purchases list (D-163's summary), drawn under Revenue › Summary when there is one (D-269). */
export function SkillPurchases({ rows }: { rows: BillingSummaryVM['skillPurchases'] }) {
  if (!rows.length) return null;
  const cols: Column<BillingSummaryVM['skillPurchases'][number]>[] = [
    { key: 'skill', label: C.skills.skill, wrap: true, width: 'minmax(220px,2fr)', value: (r) => r.skill },
    { key: 'amt', label: C.skills.amount, num: true, width: '96px', value: (r) => r.amount },
    { key: 'date', label: C.skills.date, width: '120px', noSort: true, value: (r) => r.date },
    {
      key: 'session',
      label: C.skills.session,
      mono: true,
      wrap: true,
      width: 'minmax(180px,1.4fr)',
      value: (r) => r.session,
      cell: (r) => (
        <span title={r.session}>
          {r.session}{' '}
          <button
            type="button"
            className={k.lk}
            onClick={(e) => {
              e.stopPropagation();
              void navigator.clipboard?.writeText(r.session);
            }}
          >
            Copy
          </button>
        </span>
      ),
    },
    { key: 'refunded', label: C.skills.refunded, width: '120px', value: (r) => r.refunded },
  ];
  return (
    <Table
      title={C.skills.title}
      label={C.skills.title}
      cols={cols}
      rows={rows}
      rowKey={(r) => r.key}
      empty={{ icon: 'r2Billing', title: C.skills.title }}
    />
  );
}

const status = (s: { label: string; tone: Parameters<typeof Status>[0]['tone'] }) => (
  <Status tone={s.tone}>{s.label}</Status>
);

function List({
  kind,
  api,
  can,
  version,
  product,
  skills,
  act,
  open,
}: {
  kind: BillingListKind;
  api: ConsoleApi;
  can: { refund: boolean; void: boolean; tier: boolean };
  version: number;
  product: string;
  skills: BillingSummaryVM['skillPurchases'];
  act: (t: ActionTarget) => void;
  open: (href: string) => void;
}) {
  const list = useConsolePages(api, (a, cursor) => a.billingList(kind, cursor), `${kind}:${version}`);
  // A skill is a payment-mode checkout, which has no invoice. The purchases already read for the summary are that list.
  if (product === 'skills' && kind === 'invoices' && skills.length) return <SkillPurchases rows={skills} />;
  if (list.status === 'error' && list.failure)
    return <LoadError failure={list.failure} detail={list.detail} retry={list.retry} />;
  const common = {
    loading: list.status === 'loading',
    filtered: product !== '',
    empty: { icon: kind === 'failed' ? ('r2Check' as const) : ('r2Billing' as const), title: C.empty[kind] },
    footer: list.next ? (
      <div className={k.more}>
        <Button kind="quiet" onClick={list.more} disabled={list.loadingMore}>
          {C.more}
        </Button>
      </div>
    ) : null,
  };
  const openRow = (r: { href: string | null }) => (r.href ? open(r.href) : undefined);
  const customer = (r: { href: string | null }): MenuEntry[] =>
    r.href ? [{ label: C.menu.open, onSelect: () => open(r.href!) }] : [];
  /** This tab's rows (its kind's, as the API answered them), through its view-model, then the product filter. */
  const rows = <R extends BillingRows[BillingListKind], V extends { product: string | null }>(map: (r: R) => V): V[] =>
    filterByProduct((list.rows as R[]).map(map), product);

  if (kind === 'customers') {
    const cols: Column<CustomerVM>[] = [
      {
        key: 'n',
        label: C.columns.customer,
        width: 'minmax(180px,1.4fr)',
        value: (r) => r.name,
        cell: (r) => <Two a={r.name} b={r.id} mono />,
      },
      { key: 'plan', label: C.columns.plan, width: 'minmax(150px,1fr)', value: (r) => r.plan },
      { key: 'mrr', label: C.columns.mrr, width: '96px', num: true, value: (r) => r.mrr },
      {
        key: 'st',
        label: C.columns.status,
        width: '104px',
        value: (r) => r.status.label,
        cell: (r) => status(r.status),
      },
    ];
    return (
      <Table
        label={C.tabs.customers}
        cols={cols}
        rows={rows(customerVM)}
        rowKey={(r) => r.key}
        onRow={openRow}
        {...common}
      />
    );
  }
  if (kind === 'subscriptions') {
    const cols: Column<SubscriptionVM>[] = [
      { key: 'sub', label: C.columns.subscription, mono: true, width: 'minmax(170px,1.2fr)', value: (r) => r.id },
      { key: 'n', label: C.columns.workspace, width: 'minmax(150px,1fr)', value: (r) => r.workspace },
      { key: 'plan', label: C.columns.plan, width: 'minmax(150px,1fr)', hideLap: true, value: (r) => r.plan },
      { key: 'mrr', label: C.columns.mrr, width: '96px', num: true, value: (r) => r.mrr },
      {
        key: 'st',
        label: C.columns.status,
        width: '104px',
        value: (r) => r.status.label,
        cell: (r) => status(r.status),
      },
    ];
    return (
      <Table
        label={C.tabs.subscriptions}
        cols={cols}
        rows={rows(subscriptionVM)}
        rowKey={(r) => r.key}
        onRow={openRow}
        {...common}
      />
    );
  }
  if (kind === 'invoices') {
    const cols: Column<InvoiceVM>[] = [
      { key: 'id', label: C.columns.invoice, mono: true, width: 'minmax(150px,1.2fr)', value: (r) => r.id },
      { key: 'c', label: C.columns.customer, width: 'minmax(150px,1.2fr)', value: (r) => r.customer },
      { key: 'card', label: C.columns.method, width: 'minmax(140px,1fr)', hideLap: true, value: (r) => r.card },
      { key: 'amt', label: C.columns.amount, width: '96px', num: true, value: (r) => r.amount },
      {
        key: 'st',
        label: C.columns.status,
        width: '104px',
        value: (r) => r.status.label,
        cell: (r) => status(r.status),
      },
      { key: 'd', label: C.columns.date, width: '104px', noSort: true, value: (r) => r.at, cell: (r) => r.date },
    ];
    // D-164: the two confirmed actions, danger items as the mockup draws them; hidden for Support (spec
    // § 7.6); locked during a masquerade, as the mockup's guarded items are (the Console is paused then).
    const item = (label: string, action: 'refund' | 'void', r: InvoiceVM): MenuEntry[] => [
      'separator',
      masqueradeActive()
        ? { label, locked: true, title: C.blocked, onSelect: () => {} }
        : { label, danger: true, onSelect: () => act(actionTarget(action, r)) },
    ];
    const actions = (r: InvoiceVM): MenuEntry[] =>
      r.refund && can.refund
        ? item(C.menu.refund, 'refund', r)
        : r.void && can.void
          ? item(C.menu.void, 'void', r)
          : [];
    // D-164: the spec's seat tier (D4), drawn in a Team Plan invoice's "…" (the one row menu the mockup
    // gives a plan; Subscriptions has none) and disabled with its reason: the webhook doesn't re-derive
    // seats on a tier change, so there is no endpoint (spec § 15).
    const tier = (r: InvoiceVM): MenuEntry[] =>
      can.tier && r.teamPlan
        ? ['separator', { label: C.menu.seatTier, unavailable: SEAT_TIER_GATED, onSelect: () => {} }]
        : [];
    return (
      <Table
        label={C.tabs.invoices}
        cols={cols}
        rows={rows(invoiceVM)}
        rowKey={(r) => r.key}
        onRow={openRow}
        menu={(r) => [...customer(r), ...stripe(r.stripe), ...actions(r), ...tier(r)]}
        {...common}
      />
    );
  }
  if (kind === 'failed') {
    const cols: Column<FailedVM>[] = [
      {
        key: 'c',
        label: C.columns.customer,
        width: 'minmax(170px,1.2fr)',
        value: (r) => r.customer,
        cell: (r) => <span className={k.w5}>{r.customer}</span>,
      },
      { key: 'why', label: C.columns.reason, mono: true, width: 'minmax(200px,1.6fr)', value: (r) => r.reason },
      { key: 'amt', label: C.columns.amount, width: '96px', num: true, value: (r) => r.amount },
      { key: 'n', label: C.columns.attempts, width: '80px', value: (r) => r.attempts },
      {
        key: 'next',
        label: C.columns.retry,
        width: '136px',
        noSort: true,
        value: (r) => r.retry,
        cell: (r) => <Stamp v={r.retry} two />,
      },
    ];
    // D-166: the Email Log, opened to this customer's workspace.
    const email = (r: FailedVM): MenuEntry => ({ label: C.menu.email, onSelect: () => open(r.emailLog) });
    return (
      <Table
        label={C.tabs.failed}
        cols={cols}
        rows={rows(failedVM)}
        rowKey={(r) => r.key}
        onRow={openRow}
        menu={(r) => [...customer(r), email(r), ...stripe(r.stripe)]}
        {...common}
      />
    );
  }
  const cols: Column<RefundVM>[] = [
    { key: 'id', label: C.columns.refund, mono: true, width: 'minmax(120px,1fr)', value: (r) => r.id },
    {
      key: 'inv',
      label: C.columns.invoice,
      mono: true,
      width: 'minmax(140px,1fr)',
      hideLap: true,
      value: (r) => r.invoice,
    },
    { key: 'why', label: C.columns.refundReason, width: 'minmax(180px,1.6fr)', value: (r) => r.reason },
    { key: 'by', label: C.columns.by, width: '120px', value: (r) => r.by },
    { key: 'amt', label: C.columns.amount, width: '96px', num: true, value: (r) => r.amount },
    {
      key: 'when',
      label: C.columns.when,
      width: '128px',
      noSort: true,
      value: (r) => r.at,
      cell: (r) => <Stamp v={r.when} two />,
    },
  ];
  return <Table label={C.tabs.refunds} cols={cols} rows={rows(refundVM)} rowKey={(r) => r.key} {...common} />;
}

export default Component;
