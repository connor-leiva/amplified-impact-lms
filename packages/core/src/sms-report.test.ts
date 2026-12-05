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
  ...over,
});

describe('the SMS tick-rate report (D-288)', () => {
  it('lists every form, with zeros and no rate when nobody has used it', () => {
    const report = smsTickReport([], 1);
    expect(report.asOf).toBe(1);
    expect(report.sources.map((s) => [s.source, s.basis, s.rows, s.programPercent, s.marketingPercent, s.versions])).toEqual([
      ['accelerator-checkout', 'submissions', 0, null, null, []],
      ['ai101-waitlist', 'submissions', 0, null, null, []],
      ['learn-account-profile', 'learners', 0, null, null, []],
    ]);
    expect(report.formTotals).toEqual({ rows: 0, withPhone: 0, program: 0, marketing: 0, both: 0, orders: 0, programPercent: null, marketingPercent: null });
  });

  it('gives each box its own rate per source, to one decimal', () => {
    const report = smsTickReport(
      [
        row({ source: 'accelerator-checkout', rows: 3, withPhone: 2, program: 2, marketing: 1, both: 1, orders: 2 }),
        row({ source: 'ai101-waitlist', rows: 8, withPhone: 5, program: 5, marketing: 0 }),
      ],
      2,
    );
    const [checkout, waitlist] = report.sources;
    expect(checkout).toMatchObject({ rows: 3, program: 2, marketing: 1, both: 1, orders: 2, programPercent: 66.7, marketingPercent: 33.3 });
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
        row({ source: 'accelerator-checkout', rows: 2, withPhone: 1, program: 1, orders: 1 }),
        row({ source: 'ai101-waitlist', rows: 2, withPhone: 2, program: 1, marketing: 2, both: 1 }),
        row({ source: 'learn-account-profile', rows: 50, withPhone: 40, program: 30, marketing: 10, both: 10 }),
      ],
      4,
    );
    expect(report.formTotals).toEqual({ rows: 4, withPhone: 3, program: 2, marketing: 2, both: 1, orders: 1, programPercent: 50, marketingPercent: 50 });
    expect(report.sources.find((s) => s.source === 'learn-account-profile')).toMatchObject({ basis: 'learners', programPercent: 60, marketingPercent: 20 });
  });

  it('keeps a source it does not know, after the known ones', () => {
    const report = smsTickReport([row({ source: 'some-later-form', rows: 1, withPhone: 1, program: 1 })], 5);
    expect(report.sources.map((s) => s.source)).toEqual(['accelerator-checkout', 'ai101-waitlist', 'learn-account-profile', 'some-later-form']);
    expect(report.formTotals.rows).toBe(1);
  });
});
