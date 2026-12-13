// DEV ONLY: a tiny Chrome DevTools Protocol driver with no packages (node 22 has WebSocket built in). Used by dev/screenshots.sh.
// The browser: SHOTS_CHROME, else /usr/bin/chromium, else the newest Chromium in ~/.cache/ms-playwright. The page language is en-US (the README is English).
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';

function findChrome() {
  if (process.env.SHOTS_CHROME) return process.env.SHOTS_CHROME;
  if (existsSync('/usr/bin/chromium')) return '/usr/bin/chromium';
  const dir = homedir() + '/.cache/ms-playwright/';
  const cr = existsSync(dir) ? readdirSync(dir).filter((d) => d.startsWith('chromium-')).sort().pop() : null;
  if (cr) return `${dir}${cr}/chrome-linux64/chrome`;
  throw new Error('no Chromium found (set SHOTS_CHROME)');
}

export async function launch(port = 9333) {
  const prof = mkdtempSync(tmpdir() + '/cdp-');
  const p = spawn(findChrome(), ['--headless=new', '--no-sandbox', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--no-first-run', '--hide-scrollbars', '--lang=en-US', '--accept-lang=en-US,en', 'about:blank'], { stdio: 'ignore' });
  const stop = () => { p.kill(); try { rmSync(prof, { recursive: true, force: true }); } catch {} };
  for (let i = 0; i < 50; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const t = l.find((x) => x.type === 'page'); if (t) return { proc: p, ws: t.webSocketDebuggerUrl, stop }; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  stop(); throw new Error('Chromium did not start');
}

export async function connect(url) {
  const ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map(); const handlers = [];
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && wait.has(m.id)) { const [res, rej] = wait.get(m.id); wait.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } else handlers.forEach((h) => h(m)); };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, [res, rej]); ws.send(JSON.stringify({ id: i, method, params })); });
  return { send, on: (h) => handlers.push(h), close: () => ws.close() };
}
