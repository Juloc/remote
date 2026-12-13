/* =====================================================================
 * Taking a kept session back (JulOS 0.37, kept.js). The server keeps a picture session for a while after the browser is gone (setting "keep time"); after a reload, or on another device of the same person,
 * the page asks before it opens a new one: "take back" or "start new". The server part is GET /api/remote/kept?conn=, POST /api/remote/kept/take and /kept/end (SessionServices.cs, KeptTakeRule): only the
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
  const best = [...items].sort((a, b) => (b.own - a.own) || (b.since - a.since))[0];
  return { item: best, count: items.length, watched: !best.unwatchedSince && !best.own };
}

/** Minutes since a moment, as a number the text shows ("kept for {n} min"); at least 1. */
export const minutesSince = (since, now) => Math.max(1, Math.round((now - since) / 60000));

/**
 * The whole flow before a new session is made. Returns 'new' (go on with a new session) or 'taken' (the page opened the kept one).
 * d: { door(method, path, body) -> { ok, data }, connId, ask(choice) -> Promise<"take" | "new">, auto? (take without asking), open(ticket), say(text), failedText }
 */
export async function offerKept(d) {
  const got = await d.door('GET', '/api/remote/kept?conn=' + encodeURIComponent(d.connId));
  const choice = got.ok ? chooseKept(keptItems(got.data)) : null;
  if (!choice) return 'new';
  const answer = d.auto ? 'take' : await d.ask(choice);      // auto: a window of the same person that asked for it (popout.js)
  if (answer === 'take') {
    const r = await d.door('POST', '/api/remote/kept/take', { id: choice.item.id, confirm: d.auto ? false : choice.watched });
    if (r.ok && r.data && r.data.ticket) { d.open(r.data.ticket); return 'taken'; }
    d.say(d.failedText);                                          // gone meanwhile: a new session instead
    return 'new';
  }
  await d.door('POST', '/api/remote/kept/end', { id: choice.item.id });       // "start new": the old one is let go, so it does not use up a place
  return 'new';
}
