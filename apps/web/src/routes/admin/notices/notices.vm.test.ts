import { describe, expect, it } from 'vitest';
import { MOBILE_NUMBER_NOTICE } from '@ai/core';
import { draftInput, emptyForm, formMatches, formOf } from './notices.vm';

describe('the announcement form (D-293)', () => {
  it('loads the seeded draft and treats it as saved', () => {
    const form = formOf(MOBILE_NUMBER_NOTICE);
    expect(form).toMatchObject({ title: 'Add Your Mobile Number', senderName: 'Connor Leiva', ctaHref: '/learn/account', audience: 'all' });
    expect(formMatches(form, MOBILE_NUMBER_NOTICE)).toBe(true);
    expect(formMatches({ ...form, title: 'Changed' }, MOBILE_NUMBER_NOTICE)).toBe(false);
  });

  it('a new form does not name a cohort when it is for all learners', () => {
    expect(draftInput(emptyForm('Casey Lin')).cohortId).toBeNull();
    expect(draftInput({ ...emptyForm('Casey Lin'), audience: 'cohort', cohortId: 'cohort_a' }).cohortId).toBe('cohort_a');
  });
});
