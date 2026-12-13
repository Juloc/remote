#!/usr/bin/env bash
# The pictures of the README (DOC-04, DOC-05), made again from nothing. Written into docs/screenshots/ as <name>-<phone|wide>-<light|dark>.png.
#
# Why not only the base's walkthrough: the connections of this app live in the JulOS vault, not in its database, so base/tools/walkthrough.sh
# (PAGES below, scripts/walkthrough-seed.sql) can show the forms and settings but never a list of connections or a session.
# So the default mode "host" takes the pictures with the dev host (tests/Remote.Tests/Dev/VaultShotHost.cs): the app on a real port with JulOS in memory,
# a made-up person and the made-up connections Büro-PC 192.0.2.10 and Server 192.0.2.20 (and Test-Desktop / Test-Shell behind the targets below), and a throwaway PostgreSQL.
# The desktop and terminal pictures need two throwaway targets on this machine (127.0.0.1 only), started by hand and removed afterwards:
#   xrdp desktop: docker build -t shots-rdp --label agent.chat=<you> -f deploy/dev/rdp-target/Dockerfile .   (in the julos repository; user ubuntu, password ubuntu)
#                 docker run -d --rm --name shots-rdp --label agent.chat=<you> -p 127.0.0.1:3390:3389 shots-rdp
#   sshd:         a debian image with openssh-server and one user, docker run -d --rm -p 127.0.0.1:2299:22 ...
# and for the picture of the desktop the OpenH264 library (LD_LIBRARY_PATH holding libopenh264.so.7).
# Without SHOTS_RDP / SHOTS_SSH only the list and the form are taken.
#
# Usage: dev/screenshots.sh                           host mode
#        SHOTS_RDP=127.0.0.1:3390,ubuntu,ubuntu SHOTS_SSH=127.0.0.1:2299,user,password dev/screenshots.sh
#        SHOTS_MODE=walkthrough dev/screenshots.sh    the base's walkthrough (PAGES; SHOTS_PAGES overrides), no connections
# Needs Docker (the PostgreSQL), dotnet, and Playwright for node with a Chromium (SHOTS_PLAYWRIGHT = the node_modules folder when it is not global, SHOTS_CHROME = the browser file).
# Every name and address in the pictures must be invented (SEC-06): look at them.
set -euo pipefail
root="$(git rev-parse --show-toplevel 2>/dev/null || (cd "$(dirname "$0")/.." && pwd))"
cd "$root"

out="${SHOTS_OUT:-docs/screenshots}"
# ---- the pages for the walkthrough mode: "name=address" ----
PAGES="${SHOTS_PAGES:-list=/connections new=/connections/new settings=/settings}"

if [ "${SHOTS_MODE:-host}" = walkthrough ]; then
  walk="base/tools/walkthrough.sh"
  [ -x "$walk" ] || { echo "screenshots: no walkthrough found (base/tools/walkthrough.sh; sync the base)" >&2; exit 2; }
  exec "$walk" --pictures "$out" "$PAGES"
fi

work="$(mktemp -d)"; pg="shots-pg-$$"; port="${SHOTS_PORT:-5197}"
trap 'touch "$work/stop" 2>/dev/null; [ -z "${hostpid:-}" ] || wait "$hostpid" 2>/dev/null; docker rm -f "$pg" >/dev/null 2>&1; rm -rf "$work"' EXIT
docker run -d --rm --name "$pg" --label agent.chat=shots -e POSTGRES_USER=base -e POSTGRES_PASSWORD=test-throwaway -e POSTGRES_DB=base -p 127.0.0.1::5432 postgres:18 >/dev/null
for _ in $(seq 1 120); do docker exec "$pg" pg_isready -U base >/dev/null 2>&1 && break; sleep 0.5; done
dbport="$(docker port "$pg" 5432/tcp | head -n1 | sed 's/.*://')"
export BASE_TEST_DB="Host=127.0.0.1;Port=$dbport;Database=base;Username=base;Password=test-throwaway"
export REMOTE_DEV_HOST="$work/host.json" REMOTE_DEV_STOP="$work/stop" REMOTE_DEV_PORT="$port"
[ -z "${SHOTS_RDP:-}" ] || export REMOTE_DEV_RDP="$SHOTS_RDP"
[ -z "${SHOTS_SSH:-}" ] || export REMOTE_DEV_SSH="$SHOTS_SSH"
nice -n 10 dotnet test --project tests/Remote.Tests --filter-class "*VaultShotHost" >"$work/host.log" 2>&1 &
hostpid=$!
for _ in $(seq 1 400); do [ -s "$work/host.json" ] && break; kill -0 "$hostpid" 2>/dev/null || { tail -n 30 "$work/host.log" >&2; exit 2; }; sleep 1; done
[ -s "$work/host.json" ] || { echo "screenshots: the dev host did not start" >&2; exit 2; }
sleep 2

mkdir -p "$out"
cat >"$work/shots.mjs" <<'JS'
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require((process.env.SHOTS_PLAYWRIGHT || execSync('npm root -g').toString().trim()) + '/playwright');
const host = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const OUT = process.argv[3];
const base = `http://127.0.0.1:${host.port}`;
const browser = await chromium.launch(process.env.SHOTS_CHROME ? { executablePath: process.env.SHOTS_CHROME } : {});
const run = async (label, fn) => { try { await fn(); } catch (e) { console.log(label, e.message.split('\n')[0]); } };
for (const [w, h, touch, name] of [[1440, 900, false, 'wide'], [375, 812, true, 'phone']]) for (const scheme of ['light', 'dark']) {
  if (touch && scheme === 'dark') continue;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: touch, isMobile: touch, locale: 'en-US' });
  await ctx.addCookies([{ name: host.cookie, value: host.token, url: base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const shot = async (n) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}${n}-${name}-${scheme}.png` }); };
  await page.goto(`${base}/connections`); await shot('list');
  if (!touch) { await page.goto(`${base}/connections/new`); await shot('new'); }
  if (host.desk) {
    await page.goto(`${base}/session/${host.desk}`);
    await page.waitForTimeout(7000);
    if (touch) await run('sheet', async () => { await page.locator('[aria-label="Menu"], button:has-text("⋮")').first().click({ timeout: 3000 }); await shot('session-sheet'); });
    else await run('menu', async () => { await page.locator('.cbtn').click({ timeout: 3000 }); await shot('session-menu'); });
  }
  if (host.term && !touch) {
    await page.goto(`${base}/session/${host.term}/terminal`);
    await page.waitForTimeout(5000);
    await run('hostkey', async () => { await page.locator('.term-dialog button.primary').first().click({ timeout: 2000 }); await page.waitForTimeout(3000); });
    await run('type', async () => { await page.locator('.xterm').first().click({ timeout: 2000 }); await page.keyboard.type('uname -sr; ls /etc | head -5\n'); await page.waitForTimeout(900); });
    await shot('terminal');
  }
  await ctx.close();
}
await browser.close();
JS
node "$work/shots.mjs" "$work/host.json" "$out/"
echo "screenshots: done, look at every picture in $out (SEC-06)"
