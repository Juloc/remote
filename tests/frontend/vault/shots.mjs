// DEV ONLY: the pictures of the vault's interface (TEST-02). Needs the fake Vaultwarden (dev-server.mjs) and the app on a real port
// (tests/Remote.Tests/Dev/VaultShotHost.cs), see README.md. Usage: node shots.mjs <host.json> <output folder with a trailing slash>
// 1. cert: openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout <dir>/key.pem -out <dir>/cert.pem (check the names dev-server.mjs reads)
//    then: node dev-server.mjs <dir> 8443   (the fake Vaultwarden: konto@example.com, made-up items)
// 2. a throwaway PostgreSQL, then: BASE_TEST_DB=<connection string> REMOTE_DEV_HOST=<host.json> REMOTE_DEV_STOP=<stop file> dotnet test --project tests/Remote.Tests --filter-class "*VaultShotHost"
// 3. node shots.mjs <host.json> <folder>/   (create the stop file of step 2 afterwards)
// The session page here has no real RDP picture (no host to connect to), so the "connected" path of the page is made to answer true for the toast.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require(execSync('npm root -g').toString().trim() + '/playwright');
const host = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const OUT = process.argv[3];
const base = `http://127.0.0.1:${host.port}`;
const EMAIL = 'konto@example.com', PASSWORD = 'throwaway master password'; // throwaway values of the fake server

const browser = await chromium.launch();
async function open(width, height, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true, colorScheme: scheme });
  await ctx.addCookies([{ name: host.cookie, value: host.token, url: base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/ticket')) console.log('response', r.status(), r.url()); });
  return page;
}
async function pretendConnected(page) {
  await page.route(/(Session|Terminal)Page[^/]*\.js/, async (route) => {
    const res = await route.fetch();
    let body = await res.text();
    body = body.replace('connected: () => !!client && client.connected, type: async (text) => !!client && client.connected && (await client.typeText(text))', 'connected: () => true, type: async (text) => { window.__typed = text; return true; }');
    await route.fulfill({ response: res, body });
  });
}
async function unlock(page) {
  await page.locator('.rs-bar button', { hasText: 'Tresor' }).click();
  await page.fill('.vt-pop input[name=email]', EMAIL);
  await page.fill('.vt-pop input[name=vt-master]', PASSWORD);
  await page.click('.vt-pop .vt-primary');
  await page.waitForSelector('.vt-entry', { timeout: 15000 });
}

const page = await open(1440, 900);
await pretendConnected(page);
await page.goto(`${base}/session/${host.rdp}`);
await page.waitForTimeout(1200);
await page.locator('.rs-bar button', { hasText: 'Tresor' }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: OUT + '1-gesperrt.png' });
await page.locator('.rs-bar button', { hasText: 'Tresor' }).click();
await unlock(page);
await page.waitForTimeout(400);
await page.screenshot({ path: OUT + '2-passend.png' });
await page.locator('.vt-entry.open .vt-act', { hasText: 'Mehr' }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: OUT + '3-mehr.png' });
await page.fill('.vt-pop input[type=search]', 'archiv');
await page.waitForTimeout(300);
await page.screenshot({ path: OUT + '4-suche.png' });
await page.fill('.vt-pop input[type=search]', 'büro-pc');
await page.locator('.vt-entry-head').first().click();
await page.locator('.vt-entry.open .vt-act', { hasText: 'Mehr' }).click();
await page.locator('.vt-entry.open .vt-act', { hasText: 'Anzeigen' }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: OUT + '5-anzeigen.png' });
await page.locator('.vt-head .vt-ib').first().click();
await page.locator('.vt-entry.open .vt-act', { hasText: 'Passwort einsetzen' }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: OUT + '6-eingesetzt-toast.png' });
console.log('typed:', await page.evaluate(() => window.__typed));

const phone = await open(375, 780);
await pretendConnected(phone);
await phone.goto(`${base}/session/${host.rdp}`);
await phone.waitForTimeout(1200);
await unlock(phone);
await phone.waitForTimeout(400);
await phone.screenshot({ path: OUT + '7-handy-passend.png' });

const term = await open(1440, 900);
await term.goto(`${base}/session/${host.ssh}/terminal`);
await term.waitForTimeout(1500);
console.log('terminal toolbar:', await term.evaluate(() => [...document.querySelectorAll('.rs-bar button')].map((b) => b.textContent.trim())));
await term.screenshot({ path: OUT + '8-terminal.png' });

const set = await open(1440, 900);
await set.goto(`${base}/settings`);
await set.waitForTimeout(1200);
await set.screenshot({ path: OUT + '9-einstellungen-geraet.png', fullPage: true });
await browser.close();
