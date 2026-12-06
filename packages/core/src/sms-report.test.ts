import { describe, expect, it } from 'vitest';
import { smsTickReport } from './sms-report';
import type { SmsTickCounts } from './sms-report';

const row = (over: Partial<SmsTickCounts> & Pick<SmsTickCounts, 'source'>): SmsTickCounts => ({
  version: 'sms-optin-v2',
  rows: 0,
  withPhone: 0,
  program: 0,
  marketing: 0,
  both: 0,
  orders: 0,
  checkouts: 0,
  ...over,
});

describe('the SMS tick-rate report (D-288, D-289)', () => {
  it('lists every form, with zeros and no rate when nobody has used it', () => {
    const report = smsTickReport([], 1);
    expect(report.asOf).toBe(1);
    expect(report.sources.map((s) => [s.source, s.basis, s.rows, s.programPercent, s.marketingPercent, s.versions, s.carts])).toEqual([
      ['pre-checkout', 'submissions', 0, null, null, [], []],
      ['ai101-waitlist', 'submissions', 0, null, null, [], []],
      ['learn-account-profile', 'learners', 0, null, null, [], []],
    ]);
    expect(report.formTotals).toEqual({ rows: 0, withPhone: 0, program: 0, marketing: 0, both: 0, orders: 0, checkouts: 0, programPercent: null, marketingPercent: null });
  });

  it('gives each box its own rate per source, to one decimal', () => {
    const report = smsTickReport(
      [
        row({ source: 'pre-checkout', rows: 3, withPhone: 2, program: 2, marketing: 1, both: 1, orders: 2, checkouts: 2 }),
        row({ source: 'ai101-waitlist', rows: 8, withPhone: 5, program: 5, marketing: 0 }),
      ],
      2,
    );
    const [checkout, waitlist] = report.sources;
    expect(checkout).toMatchObject({ rows: 3, program: 2, marketing: 1, both: 1, orders: 2, checkouts: 2, programPercent: 66.7, marketingPercent: 33.3 });
    expect(waitlist).toMatchObject({ rows: 8, program: 5, marketing: 0, programPercent: 62.5, marketingPercent: 0 });
  });

  it('splits a source by wording version, newest first, and adds the versions up', () => {
    const report = smsTickReport(
      [
        row({ source: 'ai101-waitlist', version: 'sms-optin-v1', rows: 4, withPhone: 4, program: 4 }),
        row({ source: 'ai101-waitlist', version: null, rows: 6 }),
        row({ source: 'ai101-waitlist', version: 'sms-optin-v2', rows: 10, withPhone: 6, program: 5, marketing: 2, both: 2 }),
      ],
      3,
    );
    const waitlist = report.sources.find((s) => s.source === 'ai101-waitlist');
    expect(waitlist?.versions.map((v) => [v.version, v.rows, v.program, v.marketing])).toEqual([
      ['sms-optin-v2', 10, 5, 2],
      ['sms-optin-v1', 4, 4, 0],
      [null, 6, 0, 0],
    ]);
    expect(waitlist).toMatchObject({ rows: 20, withPhone: 10, program: 9, marketing: 2, both: 2, programPercent: 45, marketingPercent: 10 });
  });

  it('adds up the public forms only: /learn/account counts learners, not submissions', () => {
    const report = smsTickReport(
      [
        row({ source: 'pre-checkout', rows: 2, withPhone: 1, program: 1, orders: 1, checkouts: 1 }),
        row({ source: 'ai101-waitlist', rows: 2, withPhone: 2, program: 1, marketing: 2, both: 1 }),
        row({ source: 'learn-account-profile', rows: 50, withPhone: 40, program: 30, marketing: 10, both: 10 }),
      ],
      4,
    );
    expect(report.formTotals).toEqual({ rows: 4, withPhone: 3, program: 2, marketing: 2, both: 1, orders: 1, checkouts: 1, programPercent: 50, marketingPercent: 50 });
    expect(report.sources.find((s) => s.source === 'learn-account-profile')).toMatchObject({ basis: 'learners', programPercent: 60, marketingPercent: 20 });
  });

  it('splits the pre-checkout page by cart, in the order it sells them, and counts every completed checkout (D-289)', () => {
    const report = smsTickReport(
      [
        row({ source: 'pre-checkout', cart: 'skill', rows: 4, withPhone: 2, program: 2, checkouts: 3 }),
        row({ source: 'pre-checkout', cart: 'insiders-monthly', rows: 2, withPhone: 2, program: 2, marketing: 1, both: 1, orders: 1, checkouts: 1 }),
        row({ source: 'pre-checkout', cart: 'cohort-full', rows: 5, withPhone: 3, program: 3, marketing: 2, both: 2, orders: 2, checkouts: 2 }),
        row({ source: 'pre-checkout', cart: 'cohort-full', version: null, rows: 1 }),
      ],
      6,
    );
    const checkout = report.sources.find((s) => s.source === 'pre-checkout');
    expect(checkout?.carts.map((c) => [c.cart, c.rows, c.program, c.marketing, c.orders, c.checkouts, c.programPercent])).toEqual([
      ['cohort-full', 6, 3, 2, 2, 2, 50],
      ['insiders-monthly', 2, 2, 1, 1, 1, 100],
      ['skill', 4, 2, 0, 0, 3, 50],
    ]);
    expect(checkout).toMatchObject({ rows: 12, orders: 3, checkouts: 6 });
    expect(report.sources.find((s) => s.source === 'ai101-waitlist')?.carts).toEqual([]);
  });

  it('keeps a source it does not know, after the known ones', () => {
    const report = smsTickReport([row({ source: 'some-later-form', rows: 1, withPhone: 1, program: 1 })], 5);
    expect(report.sources.map((s) => s.source)).toEqual(['pre-checkout', 'ai101-waitlist', 'learn-account-profile', 'some-later-form']);
    expect(report.formTotals.rows).toBe(1);
  });
});
