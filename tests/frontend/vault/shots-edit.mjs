// DEV ONLY: the pictures of editing an entry (TEST-02, vault step 5): computer (light, 1440), the form with its errors, a save, a conflict, and the phone (Pixel 7, dark). Same set-up as shots.mjs
// (the fake Vaultwarden of dev-server.mjs, which also answers POST /dev/elsewhere/<id> = a change made on another device, and the dev host of the app), then:
//   node shots-edit.mjs <host.json> <output folder with a trailing slash>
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
const ELSEWHERE = 'https://127.0.0.1:8443/dev/elsewhere/00000000-0000-4000-8000-000000000001';
const ok = (what, cond) => log(cond ? 'ok  ' : 'FAIL', what);

// ---------- the computer ----------
const pc = await open('light', null);
await patch(pc);
await pc.goto(`${base}/session/${host.rdp}`);
await pc.waitForTimeout(1200);
await pc.locator('.rs-bar button', { hasText: 'Tresor' }).click();
await pc.waitForSelector('.vt-pop input[name=vt-master], .vt-pop input[name=pin]');
if (await pc.locator('.vt-pop input[name=email]').count()) await pc.fill('.vt-pop input[name=email]', EMAIL);
await pc.fill('.vt-pop input[name=vt-master]', PASSWORD);
await pc.click('.vt-pop .vt-primary');
await pc.waitForSelector('.vt-row', { timeout: 15000 });
await pc.click('text=/Alle \\d+ Einträge/');
await pc.fill('.vt-pop input[type=search]', 'büro-pc');
await pc.locator('.vt-row').first().click();
await pc.waitForSelector('.vt-fields');
const pencil = pc.locator('.vt-head .vt-ib').last();
ok('the pencil is enabled', (await pencil.getAttribute('aria-disabled')) === null);
await pencil.click();
await pc.waitForSelector('.vt-edit');
await shot(pc, 'e-1-pc-bearbeiten.png');
log('fields:', await pc.locator('.vt-edit input, .vt-edit textarea').evaluateAll((l) => l.map((i) => `${i.name}=${i.type === 'password' ? '••' : i.value}`)));

// every wrong field at once
await pc.fill('#vt-e-name', ' ');
await pc.fill('#vt-e-uri0', 'two words');
await pc.click('.vt-edit-foot .vt-primary');
await pc.waitForSelector('.vt-ferr:not(:empty)');
log('errors:', await pc.locator('.vt-ferr:not(:empty)').allInnerTexts());
await shot(pc, 'e-2-pc-fehler.png');
ok('the form is still there, nothing was sent', await pc.locator('.vt-edit').count() === 1);

// right again, plus a changed password with its eye, a new address and a new hidden field; then save
await pc.fill('#vt-e-name', 'Büro-PC Admin (neu)');
await pc.fill('#vt-e-uri0', 'rdp://192.0.2.10:3390');
ok('the error went when the field was right', (await pc.locator('.vt-ferr:not(:empty)').count()) === 0);
await pc.click('.vt-edit .vt-add >> text=Adresse hinzufügen');
await pc.fill('#vt-e-uri1', 'ssh://192.0.2.10');
await pc.fill('#vt-e-password', 'new-made-up-pw-ä€');
await pc.locator('#vt-e-password').locator('xpath=following-sibling::button').click();
ok('the eye shows the password', (await pc.locator('#vt-e-password').getAttribute('type')) === 'text');
await pc.click('.vt-edit .vt-add >> text=Verstecktes Feld hinzufügen');
await pc.fill('#vt-e-cfn1', 'Seriennummer');
await pc.fill('#vt-e-cfv1', 'SN-0815');
await pc.locator('.vt-edit').evaluate((e) => { e.scrollTop = e.scrollHeight; });
await shot(pc, 'e-3-pc-unten.png');
await pc.click('.vt-edit-foot .vt-primary');
await pc.waitForSelector('.vt-fields', { timeout: 15000 });
await pc.waitForSelector('.vt-toast');
log('toast:', await pc.locator('.vt-toast').innerText());
log('detail name:', await pc.locator('.vt-headname').innerText());
await shot(pc, 'e-4-pc-gespeichert.png');

// the saved values come back after a reload (cache and server)
await pc.reload();
await pc.waitForTimeout(1500);
const saved = await pc.evaluate(() => window.__vt.session.items.find((i) => i.id === '00000000-0000-4000-8000-000000000001'));
ok('after a reload the saved values are there', saved && saved.name === 'Büro-PC Admin (neu)' && saved.login.password === 'new-made-up-pw-ä€' && saved.login.uris.length === 2 && saved.fields.some((f) => f.name === 'Seriennummer' && f.type === 1));
ok('the TOTP secret and the notes were kept', saved.login.totp === 'JBSWY3DPEHPK3PXP' && saved.notes === 'Lokales Konto, nicht in der Domäne.');

// a change made somewhere else in the meantime
await pc.locator('.rs-bar button', { hasText: 'Tresor' }).click();
await pc.waitForSelector('.vt-pop');
await pc.click('text=/Alle \\d+ Einträge/');
await pc.fill('.vt-pop input[type=search]', 'büro-pc');
await pc.locator('.vt-row').first().click();
await pc.waitForSelector('.vt-fields');
await pc.locator('.vt-head .vt-ib').last().click();
await pc.waitForSelector('.vt-edit');
const r = await pc.request.post(ELSEWHERE);
ok('the other device saved (204)', r.status() === 204);
await pc.fill('#vt-e-name', 'Mein Name');
await pc.click('.vt-edit-foot .vt-primary');
await pc.waitForSelector('.vt-edit-foot .vt-err:not(:empty)');
log('conflict text:', await pc.locator('.vt-edit-foot .vt-err').innerText());
await shot(pc, 'e-5-pc-konflikt.png');
ok('save is off after a conflict, reload is offered', (await pc.locator('.vt-edit-foot .vt-primary').isDisabled()) && (await pc.locator('.vt-edit-foot .vt-btn', { hasText: 'Neu laden' }).count()) === 1);
await pc.locator('.vt-edit-foot .vt-btn', { hasText: 'Neu laden' }).click();
await pc.waitForSelector('.vt-fields');
log('after reload the name is:', await pc.locator('.vt-headname').innerText());

// a click beside a form with changes keeps the form
await pc.locator('.vt-head .vt-ib').last().click();
await pc.waitForSelector('.vt-edit');
await pc.fill('#vt-e-name', 'Nicht verlieren');
await pc.mouse.click(100, 300);
ok('a click beside the form keeps it', await pc.locator('.vt-edit').count() === 1 && (await pc.inputValue('#vt-e-name')) === 'Nicht verlieren');
await pc.keyboard.press('Escape');
ok('Escape does not throw changes away either', await pc.locator('.vt-edit').count() === 1);
await pc.locator('.vt-edit-foot .vt-btn', { hasText: 'Abbrechen' }).click();
await pc.waitForSelector('.vt-fields');
ok('Abbrechen goes back to the detail without a change', (await pc.locator('.vt-headname').innerText()) !== 'Nicht verlieren');
await pc.close();

// ---------- the phone ----------
const phone = await open();
await patch(phone);
await phone.goto(`${base}/session/${host.rdp}`);
await phone.waitForSelector('.vt-strip:not([hidden])', { timeout: 15000 });
await phone.locator('.vt-pill', { hasText: 'Tresor entsperren' }).click();
await phone.waitForSelector('.vt-sheet input[name=email]');
await phone.fill('.vt-sheet input[name=email]', EMAIL);
await phone.fill('.vt-sheet input[name=vt-master]', PASSWORD);
await phone.click('.vt-sheet .vt-primary');
await phone.waitForSelector('.vt-pill-item', { timeout: 20000 });
await phone.evaluate(() => window.__kbd(300));
// the long press menu: Bearbeiten is there
const box = await phone.locator('.vt-pill-item').first().boundingBox();
await phone.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await phone.mouse.down();
await sleep(700);
await shot(phone, 'e-6-handy-menue.png');
await phone.mouse.up();
await phone.evaluate(() => window.__kbd(0));
await phone.locator('.vt-menu-phone .menu-item', { hasText: 'Bearbeiten' }).click();
await phone.waitForSelector('.vt-sheet .vt-edit');
await phone.fill('#vt-e-notes', 'Neue Notiz\nzweite Zeile');
await shot(phone, 'e-7-handy-bearbeiten.png');
log('touch targets (height of inputs, buttons):', await phone.evaluate(() => [...document.querySelectorAll('.vt-sheet .vt-ef input, .vt-sheet .vt-edit-foot .vt-btn, .vt-sheet .vt-ef-row .vt-ib, .vt-sheet .vt-add')].map((b) => Math.round(b.getBoundingClientRect().height))));
await phone.evaluate(() => window.__kbd(300));
await phone.locator('#vt-e-name').click();
await shot(phone, 'e-8-handy-mit-tastatur.png');
await phone.evaluate(() => window.__kbd(0));
await phone.locator('.vt-sheet .vt-edit-foot .vt-primary').click();
await phone.waitForSelector('.vt-sheet .vt-fields', { timeout: 15000 });
await shot(phone, 'e-9-handy-gespeichert.png');
log('phone notes saved:', await phone.evaluate(() => window.__vt.session.items.find((i) => i.id === '00000000-0000-4000-8000-000000000001').notes));
// the pencil of the view sheet
ok('the view sheet has a working pencil', (await phone.locator('.vt-sheet .vt-head .vt-ib').last().getAttribute('aria-disabled')) === null);
await browser.close();
