// The page a short join link shows before Join opens, and the one it shows for a code we do not know.
// One script, byte for byte, so its CSP hash can be computed once. The countdown words match
// `joinOpensIn` in @ai/core. No hex: the colours are the same oklch tokens as tokens.css.

import { dueTimeMtCt, joinOpensIn } from '@ai/core';

/** The inline script, stable so production can hash it into script-src. */
export const JOIN_HOLDING_SCRIPT = `(function () {
  var root = document.getElementById('join');
  var count = document.getElementById('count');
  if (!root || !count) return;
  var opens = Number(root.getAttribute('data-opens'));
  var next = root.getAttribute('data-next') || '';
  function unit(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function words(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    if (d === 0 && h === 0 && m === 0) return unit(s, 'second', 'seconds');
    var parts = [];
    if (d) parts.push(unit(d, 'day', 'days'));
    if (h) parts.push(unit(h, 'hour', 'hours'));
    if (m) parts.push(unit(m, 'minute', 'minutes'));
    if (d === 0 && h === 0) parts.push(unit(s, 'second', 'seconds'));
    return parts.join(' ');
  }
  function tick() {
    var left = opens - Date.now();
    if (!(left > 0)) { location.replace(next); return; }
    count.textContent = 'Join opens in ' + words(left) + '.';
  }
  tick();
  setInterval(tick, 1000);
})();`;

/** What `cspScriptHashes` needs: the script element exactly as the page serves it. */
export function joinHoldingScriptTag(): string {
  return `<script>${JOIN_HOLDING_SCRIPT}</script>`;
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}

const STYLE = `
:root {
  color-scheme: light;
  --bg: oklch(0.961 0.008 91);
  --paper: oklch(1 0 0);
  --ink: oklch(0.235 0.019 172);
  --muted: oklch(0.397 0.0175 168);
  --line: oklch(0.922 0.014 89);
  --action: oklch(0.384 0.056 172);
  --on-action: oklch(0.961 0.008 91);
  --font: 'Hanken Grotesk', ui-sans-serif, system-ui, sans-serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font);
  font-size: 18px;
  line-height: 1.45;
}
main {
  max-width: 32rem;
  margin: 0 auto;
  padding: 32px 20px 48px;
}
.brand { margin: 0 0 24px; font-size: 15px; font-weight: 650; letter-spacing: 0.01em; }
h1 { margin: 0 0 8px; font-size: 28px; line-height: 1.2; font-weight: 650; }
h2 { margin: 0 0 16px; font-size: 20px; line-height: 1.3; font-weight: 600; }
p { margin: 0 0 12px; }
.when { color: var(--ink); }
#count { font-weight: 650; }
.note { color: var(--muted); }
a {
  display: inline-block;
  margin-top: 8px;
  padding: 10px 16px;
  border-radius: 8px;
  background: var(--action);
  color: var(--on-action);
  font-weight: 650;
  text-decoration: none;
}
a:focus-visible { outline: 2px solid var(--action); outline-offset: 3px; }
@media (max-width: 420px) {
  main { padding: 24px 16px 40px; }
  h1 { font-size: 24px; }
}
@media (prefers-reduced-motion: reduce) {
  * { scroll-behavior: auto; }
}
`;

function shell(title: string, body: string, extra = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style>${STYLE}</style>
${extra}
</head>
<body>
<main>
<p class="brand">Amplified Impact</p>
${body}
</main>
</body>
</html>
`;
}

/** The holding page. `continuePath` is this site's own `/j/<code>?c=1`. */
export function joinHoldingHtml(input: { title: string; start: number; opensAt: number; now: number; continuePath: string }): string {
  const left = Math.max(0, input.opensAt - input.now);
  const seconds = Math.max(0, Math.ceil(left / 1000));
  const refresh = `<meta http-equiv="refresh" content="${seconds};url=${esc(input.continuePath)}">`;
  const body = `<div id="join" data-opens="${input.opensAt}" data-next="${esc(input.continuePath)}">
<h1>Join Opens Soon</h1>
<h2>${esc(input.title)}</h2>
<p class="when">Starts ${esc(dueTimeMtCt(input.start))}.</p>
<p id="count" aria-live="polite">Join opens in ${esc(joinOpensIn(left))}.</p>
<p class="note">This page opens the meeting when Join opens, 15 minutes before the start.</p>
<a href="/sessions">Open Sessions</a>
</div>
${joinHoldingScriptTag()}`;
  return shell('Join Opens Soon', body, refresh);
}

/** A code that is not one of ours. The tap is not logged. */
export function joinMissingHtml(): string {
  return shell(
    'Join Link Not Found',
    `<h1>Join Link Not Found</h1>
<p>That link does not match a session.</p>
<a href="/sessions">Open Sessions</a>`,
  );
}
