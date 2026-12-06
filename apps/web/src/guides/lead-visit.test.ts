// D-291: what the five free-skill pages send about their own visits, and add to their opt-ins. Every other page sends
// nothing and its opt-in body is unchanged; the browser id is random, kept, and never about the person. The guides' copy
// and /voice-profile's (/ai101's script) are held to the same tests and to each other, byte for byte.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEAD_MAGNET_PAGES } from '@ai/core/lead-attribution';
import * as guides from './lead-visit';
import * as ai101 from '../ai101/lead-visit';

const HEX32 = /^[a-f0-9]{32}$/;
const loc = (pathname: string, search = '') => ({ pathname, search });
const MARKER = '// ---- Below this line,';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('the two copies', () => {
  it('are the same below their headers, and import nothing (an inlined page script cannot share a chunk)', () => {
    const body = (rel: string) => {
      const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
      const at = src.indexOf(MARKER);
      expect(at).toBeGreaterThan(0);
      return src.slice(at);
    };
    const a = body('./lead-visit.ts');
    expect(body('../ai101/lead-visit.ts')).toBe(a);
    expect(a).not.toMatch(/^\s*import\s/m);
  });

  it('know the five pages, in the Library’s order', () => {
    expect([...guides.PAGES]).toEqual([...LEAD_MAGNET_PAGES]);
  });
});

for (const [name, m] of [
  ['guides', guides],
  ['ai101', ai101],
] as const) {
  describe(`${name}’s copy`, () => {
    describe('the browser id', () => {
      it('is 32 random hex characters, kept in localStorage and reused', () => {
        const first = m.visitorId();
        expect(first).toMatch(HEX32);
        expect(localStorage.getItem(m.VISITOR_KEY)).toBe(first);
        expect(m.visitorId()).toBe(first);
      });

      it('replaces a stored value that is not one, and still gives one when storage refuses', () => {
        localStorage.setItem(m.VISITOR_KEY, 'someone@example.com');
        expect(m.visitorId()).toMatch(HEX32);
        const blocked = {
          getItem: () => {
            throw new Error('denied');
          },
          setItem: () => {
            throw new Error('quota');
          },
        };
        expect(m.visitorId(blocked)).toMatch(HEX32);
      });
    });

    describe('sendLeadVisit', () => {
      it('sends one same-origin JSON visit from each of the five pages, with the tags as given, src and referrer', () => {
        for (const page of LEAD_MAGNET_PAGES) {
          const send = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
          const sent = m.sendLeadVisit(
            { referrer: 'https://l.instagram.com/' },
            loc(`/${page}/`, '?src=ig&utm_source=Instagram&utm_medium=dm&utm_campaign=free-x&utm_content=brain&utm_term=x'),
            send as unknown as typeof fetch,
          );
          expect(sent).toBe(page);
          expect(send).toHaveBeenCalledTimes(1);
          const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
          expect(url).toBe(m.VISIT_PATH);
          expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' } });
          expect(JSON.parse(String(init.body))).toEqual({
            vid: localStorage.getItem(m.VISITOR_KEY),
            page,
            utmSource: 'Instagram',
            utmMedium: 'dm',
            utmCampaign: 'free-x',
            utmContent: 'brain',
            src: 'ig',
            ref: 'https://l.instagram.com/',
          });
        }
      });

      it('caps a long tag so the body stays small, and sends null for no src or referrer', () => {
        const send = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
        m.sendLeadVisit({ referrer: '' }, loc('/perfect-week', `?utm_campaign=${'a'.repeat(5000)}`), send as unknown as typeof fetch);
        const body = JSON.parse(String((send.mock.calls[0] as unknown as [string, RequestInit])[1].body));
        expect(body.utmCampaign).toHaveLength(200);
        expect(body).toMatchObject({ src: null, ref: null });
        expect(body).not.toHaveProperty('utmSource');
      });

      it('sends nothing from any other page, and never throws when the request fails', () => {
        const send = vi.fn(() => Promise.reject(new Error('offline')));
        for (const path of ['/', '/ai101', '/task-sync-starter', '/learn/skills/ai-brain-setup']) {
          expect(m.sendLeadVisit({ referrer: '' }, loc(path), send as unknown as typeof fetch)).toBeNull();
        }
        expect(send).not.toHaveBeenCalled();
        expect(m.sendLeadVisit({ referrer: '' }, loc('/perfect-week'), send as unknown as typeof fetch)).toBe('perfect-week');
        const throws = vi.fn(() => {
          throw new Error('no fetch');
        });
        expect(m.sendLeadVisit({ referrer: '' }, loc('/perfect-week'), throws as unknown as typeof fetch)).toBeNull();
      });
    });

    describe('leadFields', () => {
      it('adds the browser id and the link’s tags to an opt-in from one of the five pages', () => {
        expect(m.leadFields(loc('/ai-brain-setup', '?utm_source=instagram&utm_campaign=Free AI Brain Setup&utm_medium=%20'))).toEqual({
          vid: localStorage.getItem(m.VISITOR_KEY),
          utmSource: 'instagram',
          utmCampaign: 'Free AI Brain Setup',
        });
      });

      it('adds nothing on any other page, so those forms’ bodies are unchanged', () => {
        expect(m.leadFields(loc('/ai101', '?utm_source=instagram'))).toEqual({});
        expect(m.leadFields(loc('/task-sync-starter'))).toEqual({});
        expect(localStorage.getItem(m.VISITOR_KEY)).toBeNull();
      });
    });
  });
}
