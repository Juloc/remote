// DEV ONLY: the pictures of the vault on a phone (TEST-02, vault step 4). Same set-up as shots.mjs (the fake Vaultwarden, the dev host of the app), then:
//   node shots-phone.mjs <host.json> <output folder with a trailing slash>
// Playwright's device "Pixel 7" (touch, narrow, coarse pointer), dark colour scheme. A soft keyboard cannot be emulated: the page gets a stand-in for window.visualViewport that a script shrinks (the script of the
// page reacts to it exactly as to a real keyboard), and a drawn keyboard is put into the picture so the row of pills is seen sitting on it. The same hooks as shots.mjs make the session "connected" and read
// the vault's session (to set a PIN); the terminal has no host here, so the text of a password question is written into the terminal as the host would send it.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const pw = require(execSync('npm root -g').toString().trim() + '/playwright');
const host = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const OUT = process.argv[3];
const base = `http://127.0.0.1:${host.port}`;
const EMAIL = 'konto@example.com', PASSWORD = 'throwaway master password', PIN = '246813'; // throwaway values of the fake server

const browser = await pw.chromium.launch();
const log = (...a) => console.log(...a);

const INIT = () => {
  // a stand-in for the visual viewport and a drawn soft keyboard
  let kbd = 0;
  const vv = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, scale: 1 });
  Object.defineProperty(vv, 'height', { get: () => innerHeight - kbd });
  Object.defineProperty(vv, 'width', { get: () => innerWidth });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
  window.__kbd = (h) => {
    document.getElementById('fakekb')?.remove();
    kbd = h;
    if (h) {
      const kb = document.createElement('div'); kb.id = 'fakekb';
      kb.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${h}px;z-index:2147483647;background:#202124;padding:12px 4px;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;pointer-events:none`;
      for (const row of ['qwertzuiopü', 'asdfghjklöä', '⇧yxcvbnm⌫']) {
        const r = document.createElement('div'); r.style.cssText = 'display:flex;gap:4px;justify-content:center';
        for (const ch of row) { const k = document.createElement('span'); k.textContent = ch; k.style.cssText = 'flex:1;max-width:32px;height:44px;border-radius:5px;background:#3a3b40;color:#ececea;display:flex;align-items:center;justify-content:center;font:16px sans-serif'; r.append(k); }
        kb.append(r);
      }
      const sp = document.createElement('div'); sp.style.cssText = 'height:44px;border-radius:5px;background:#3a3b40;margin:0 4px'; kb.append(sp);
      document.body.append(kb);
    }
    vv.dispatchEvent(new Event('resize'));
  };
};

async function open(scheme = 'dark', device = pw.devices['Pixel 7']) {
  const ctx = await browser.newContext({ ...(device ?? {}), ignoreHTTPSErrors: true, serviceWorkers: 'block', colorScheme: scheme, ...(device ? {} : { viewport: { width: 1440, height: 900 } }) });
  await ctx.addCookies([{ name: host.cookie, value: host.token, url: base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => log('pageerror', e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/ticket')) log('response', r.status(), r.url()); });
  return page;
}
async function patch(page) {
  await page.addInitScript(INIT);
  await page.route(/(Session|Terminal)Page[^/]*\.js/, async (route) => {
    const res = await route.fetch();
    let body = await res.text(); if (/Terminal/.test(route.request().url())) log('terminal js patched:', body.includes('function start() {'), route.request().url());
    body = body.replace('connected: () => !!client && client.connected, type: async (text) => !!client && client.connected && (await client.typeText(text))', 'connected: () => true, type: async (text) => { window.__typed = text; return true; }');
    body = body.replace('connected: () => !!view && view.connected,', 'connected: () => true,').replace('type: async (text) => { if (!view || !view.connected) return false; view.sendText(text); return true; }', 'type: async (text) => { window.__typed = text; return true; }');
    body = body.replace(/(?<!async )function start\(\) \{/, 'window.__tv = () => view; function start() {');
    await route.fulfill({ response: res, body });
  });
  await page.route(/vault-ui[^/]*\.js/, async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace('return { open, close, session: s, state, prompt };', 'window.__vt = { session: s, state }; return { open, close, session: s, state, prompt };');
    await route.fulfill({ response: res, body });
  });
}
const shot = async (page, name, opts = {}) => { await page.waitForTimeout(350); await page.screenshot({ path: OUT + name, ...opts }); log('shot', name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the phone ----------
const phone = await open();
await patch(phone);
await phone.goto(`${base}/session/${host.rdp}`);
await phone.waitForSelector('.vt-strip:not([hidden])', { timeout: 15000 });
await shot(phone, 'h-0-gesperrt.png');

// unlock with the master password in the sheet
await phone.locator('.vt-pill', { hasText: 'Tresor entsperren' }).click();
await phone.waitForSelector('.vt-sheet input[name=email]');
await phone.fill('.vt-sheet input[name=email]', EMAIL);
await phone.fill('.vt-sheet input[name=vt-master]', PASSWORD);
await phone.evaluate(() => window.__kbd(300));
await shot(phone, 'h-6a-entsperren-master.png');
await phone.click('.vt-sheet .vt-primary');
await phone.waitForSelector('.vt-pill-item', { timeout: 20000 });
await phone.evaluate(() => window.__kbd(0));
await phone.evaluate(async (pin) => { await window.__vt.session.lock.enablePin(pin); }, PIN);
log('pills:', await phone.locator('.vt-pill-item').allInnerTexts());

// 1. the row on the soft keyboard (drawn), 2. without a keyboard
await phone.evaluate(() => window.__kbd(300));
await shot(phone, 'h-1-pillen-ueber-tastatur.png');
await phone.evaluate(() => window.__kbd(0));
await shot(phone, 'h-2-pillen-ohne-tastatur.png');

// the tap: types the password and copies the code (toast at the top)
await phone.evaluate(() => window.__kbd(300));
await phone.locator('.vt-pill-item').first().click();
await shot(phone, 'h-2b-tippen-toast.png');
log('typed:', await phone.evaluate(() => window.__typed));
await phone.waitForSelector('.vt-toast', { state: 'detached', timeout: 40000 });

// 3. the long press: a small menu above the pill
const box = await phone.locator('.vt-pill-item').first().boundingBox();
await phone.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await phone.mouse.down();
await sleep(700);
await shot(phone, 'h-3-langdruck-menue.png');
await phone.mouse.up();

// 4. View: the sheet with the detail
await phone.evaluate(() => window.__kbd(0));
await phone.locator('.vt-menu-phone .menu-item', { hasText: 'Ansehen' }).click();
await phone.waitForSelector('.vt-sheet .vt-fields');
await shot(phone, 'h-4-ansehen.png');
await phone.mouse.click(200, 120);                                  // outside: the catcher closes the sheet
await phone.waitForSelector('.vt-sheet', { state: 'detached' });

// 5. the search pill: all entries
await phone.locator('.vt-strip-tail .vt-pill-icon').first().click();
await phone.waitForSelector('.vt-sheet .vt-row');
await shot(phone, 'h-5-suche.png');
await phone.evaluate(() => window.__kbd(300));
await phone.fill('.vt-sheet input[type=search]', 'büro');
await shot(phone, 'h-5b-suche-büro.png');
await phone.mouse.click(200, 120);
await phone.evaluate(() => window.__kbd(0));

// 7. the terminal: a password question appears, the row comes up by itself
await phone.goto(`${base}/session/${host.ssh}/terminal`);
await phone.waitForFunction(() => window.__tv && window.__tv() && window.__tv().term, null, { timeout: 20000 }).catch(async (e) => { log('terminal debug', await phone.evaluate(() => [typeof window.__tv, document.querySelector('.rs-session')?.innerText.slice(0, 200)])); throw e; });
await phone.waitForTimeout(800);
log('strip before the question:', await phone.locator('.vt-strip:not([hidden])').count());
await phone.evaluate(() => { document.querySelector('.rs-overlay')?.setAttribute('hidden', ''); });
await phone.evaluate(() => {
  const v = window.__tv();
  v.host.hidden = false; v._fitNow();                                            // the terminal shows its text (the connection itself failed: no host here)
  v.term.write("$ ssh root@192.0.2.20\r\nroot@192.0.2.20's password: ", () => v.opts.onOutput());
});
await phone.waitForSelector('.vt-strip:not([hidden])', { timeout: 5000 });
await phone.evaluate(() => window.__kbd(300));
await shot(phone, 'h-7-terminal-passwortfrage.png');
log('terminal pills:', await phone.locator('.vt-pill-item').allInnerTexts());
await phone.evaluate(() => window.__kbd(0));

// 6. locked again: the PIN pad
await phone.goto(`${base}/session/${host.rdp}`);
await phone.waitForSelector('.vt-pill-item');
await phone.evaluate(() => window.__vt.session.lockNow());
await phone.locator('.vt-pill', { hasText: 'Tresor entsperren' }).click();
await phone.waitForSelector('.vt-pad');
await phone.locator('.vt-key', { hasText: '2' }).click();
await phone.locator('.vt-key', { hasText: '4' }).click();
await shot(phone, 'h-6-entsperren-pin.png');
for (const d of '68') await phone.locator('.vt-key', { hasText: d }).click();
await phone.click('.vt-sheet .vt-primary');
await phone.waitForSelector('.vt-sheet', { state: 'detached', timeout: 15000 });
await phone.waitForSelector('.vt-pill-item');
log('unlocked with the PIN, pills:', await phone.locator('.vt-pill-item').count());

// the row is folded by the chevron and comes back from the toolbar button
await phone.locator('.vt-fold').click();
log('folded:', await phone.locator('.vt-strip:not([hidden])').count() === 0);
await phone.locator('.rs-bar button.vt-button').click();
log('back:', await phone.locator('.vt-strip:not([hidden])').count() === 1);

// ---------- the computer: the detail with the switch row on the edge of the fields ----------
const pc = await open('light', null);
await patch(pc);
await pc.goto(`${base}/session/${host.rdp}`);
await pc.waitForTimeout(1200);
await pc.locator('.rs-bar button', { hasText: 'Tresor' }).click();
await pc.waitForSelector('.vt-pop input[name=vt-master], .vt-pop input[name=pin]');
if (await pc.locator('.vt-pop input[name=pin]').count()) await pc.locator('.vt-pop .vt-link').click();
if (await pc.locator('.vt-pop input[name=email]').count()) await pc.fill('.vt-pop input[name=email]', EMAIL);
await pc.fill('.vt-pop input[name=vt-master]', PASSWORD);
await pc.click('.vt-pop .vt-primary');
await pc.waitForSelector('.vt-row', { timeout: 15000 });
await pc.locator('.vt-row').first().click({ button: 'right' });
await pc.locator('.menu-item', { hasText: 'Ansehen' }).click();
await pc.waitForSelector('.vt-fields');
const edges = await pc.evaluate(() => {
  const x = (sel) => document.querySelector(sel)?.getBoundingClientRect().left;
  return { field: x('.vt-field-label'), remember: x('.vt-remember .switch-text'), fieldSize: getComputedStyle(document.querySelector('.vt-field-value')).fontSize, rememberSize: getComputedStyle(document.querySelector('.vt-remember .switch-text')).fontSize };
});
log('edges (field label vs switch text):', JSON.stringify(edges));
await shot(pc, 'h-8-pc-detail-merken.png');
await browser.close();
