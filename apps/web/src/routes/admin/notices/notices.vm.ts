// D-293: the admin form for an in-app announcement. Publishing is not part of saving.
import type { NoticeRecord } from '@ai/core';

export interface NoticeForm {
  id: string | null;
  title: string;
  body: string;
  senderName: string;
  ctaLabel: string;
  ctaHref: string;
  audience: 'all' | 'cohort';
  cohortId: string;
}

export const emptyForm = (senderName: string): NoticeForm => ({
  id: null,
  title: '',
  body: '',
  senderName,
  ctaLabel: '',
  ctaHref: '',
  audience: 'all',
  cohortId: '',
});

export function formOf(row: NoticeRecord): NoticeForm {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    senderName: row.senderName,
    ctaLabel: row.ctaLabel ?? '',
    ctaHref: row.ctaHref ?? '',
    audience: row.audience,
    cohortId: row.cohortId ?? '',
  };
}

/** True when the form still matches the saved draft, so Publish sends that draft and not unsaved edits. */
export function formMatches(form: NoticeForm, row: NoticeRecord): boolean {
  const saved = formOf(row);
  return (
    form.title === saved.title &&
    form.body === saved.body &&
    form.senderName === saved.senderName &&
    form.ctaLabel === saved.ctaLabel &&
    form.ctaHref === saved.ctaHref &&
    form.audience === saved.audience &&
    form.cohortId === saved.cohortId
  );
}

export function draftInput(form: NoticeForm) {
  return {
    title: form.title,
    body: form.body,
    senderName: form.senderName,
    ctaLabel: form.ctaLabel,
    ctaHref: form.ctaHref,
    audience: form.audience,
    cohortId: form.audience === 'cohort' ? form.cohortId || null : null,
  };
}
