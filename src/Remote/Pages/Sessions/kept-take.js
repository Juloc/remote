/* =====================================================================
 * Taking a kept session back (JulOS 0.37, kept.js). The server keeps a picture session for a while after the browser is gone (setting "keep time"); after a reload, or on another device of the same person,
 * the page takes its own waiting one back by itself and asks for any other ("take back" or "start new"). The server part is GET /api/remote/kept?conn=, POST /api/remote/kept/take and /kept/end (SessionServices.cs, KeptTakeRule): only the
 * person's own sessions are listed, and one that is watched from another place is taken only with confirm = true, which this page sends only after the person said yes. Pure logic and one small flow
 * (tests/frontend/session/kept-take.test.mjs); the page gives the doors and the dialog.
 * ===================================================================== */

/** The list of the door as plain items; anything that is not a session of the shape is dropped. */
export function keptItems(data) {
  const list = data && Array.isArray(data.sessions) ? data.sessions : [];
  return list.filter((k) => k && typeof k.id === 'string' && k.id).map((k) => ({
    id: k.id, name: String(k.name || ''), since: Date.parse(k.since) || 0, unwatchedSince: k.unwatchedSince ? Date.parse(k.unwatchedSince) || 0 : 0, device: String(k.device || ''), own: !!k.own,
  }));
}

/**
 * Which kept session does the page offer? The one of this browser's own app session first (a reload), otherwise the newest. null: none.
 * watched: somebody watches it from another place, so taking it needs the person's yes (confirm); a reload of the same browser does not ask the server for one.
 */
export function chooseKept(items) {
  if (!items.length) return null;
  // of the own ones the waiting one first: that is the page the person just left
  const best = [...items].sort((a, b) => (b.own - a.own) || (b.own && a.own ? !!b.unwatchedSince - !!a.unwatchedSince : 0) || (b.since - a.since))[0];
  return { item: best, count: items.length, watched: !best.unwatchedSince && !best.own };
}

export const WAIT_MS = 500, MAX_WAITS = 4;      // after a reload the server needs a breath to see that the old line is gone

/**
 * What to do with it, as in 0.37 (kept.js, decide): 'take' an own session nobody watches (a reload, a tab closed and opened again); 'wait' for an own one that still looks watched because this very tab was just
 * reloaded; 'ask' for everything else (another device, a second tab of this browser), never taken silently.
 */
export const decideKept = (choice, reloaded) => (!choice.item.own ? 'ask' : choice.item.unwatchedSince ? 'take' : reloaded ? 'wait' : 'ask');

/** Minutes since a moment, as a number the text shows ("kept for {n} min"); at least 1. */
export const minutesSince = (since, now) => Math.max(1, Math.round((now - since) / 60000));

/**
 * The whole flow before a new session is made. Returns 'new' (go on with a new session) or 'taken' (the page opened the kept one).
 * d: { door(method, path, body) -> { ok, data }, connId, ask(choice) -> Promise<"take" | "new">, auto? (take without asking), reloaded? (this tab showed this session before), sleep?, open(ticket), say(text), failedText }
 */
export async function offerKept(d) {
  let choice, todo;
  for (let waits = 0; ; waits++) {
    const got = await d.door('GET', '/api/remote/kept?conn=' + encodeURIComponent(d.connId));
    choice = got.ok ? chooseKept(keptItems(got.data)) : null;
    if (!choice) return 'new';
    todo = d.auto ? 'take' : decideKept(choice, !!d.reloaded);      // auto: a window of the same person that asked for it (popout.js)
    if (todo !== 'wait') break;
    if (waits >= MAX_WAITS || !d.sleep) { todo = 'ask'; break; }
    await d.sleep(WAIT_MS);
  }
  const answer = todo === 'take' ? 'take' : await d.ask(choice);
  if (answer === 'take') {
    const r = await d.door('POST', '/api/remote/kept/take', { id: choice.item.id, confirm: todo === 'take' ? false : choice.watched });
    if (r.ok && r.data && r.data.ticket) { d.open(r.data.ticket, choice.item.id); return 'taken'; }
    d.say(d.failedText);                                          // gone meanwhile: a new session instead
    return 'new';
  }
  await d.door('POST', '/api/remote/kept/end', { id: choice.item.id });       // "start new": the old one is let go, so it does not use up a place
  return 'new';
}
