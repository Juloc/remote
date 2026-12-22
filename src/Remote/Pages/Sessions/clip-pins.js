/* =====================================================================
 * The pinned texts and commands (docs/DECISIONS.md 39), the same on every device of the person; no DOM (tests/frontend/session/clip-pins.test.mjs). Loaded once when the panel opens. Adding and removing show at
 * once and are put right when the server says no.
 * ===================================================================== */
const URL_PINS = '/api/remote/pins';
export const MAX_PINS = 100, MAX_PIN_BYTES = 8 * 1024;

/**
 * @param {{request: (method: string, path: string, body?: object) => Promise<{ok: boolean, status: number, data: object}>, onSignedOut?: () => void}} o  request: door() of session-core.js
 * A pin: { id, text, pending? } (text null: the server cannot open it any more, it can only be removed). Every action resolves { ok: true } or { ok: false, code }.
 */
export function createPins({ request, onSignedOut }) {
  let pins = [], loading = null, seq = 0;
  const listeners = new Set();
  const changed = () => { for (const fn of listeners) fn(); };
  const set = (next) => { pins = next; changed(); };
  const refused = (r) => {
    if (r.status === 401) onSignedOut?.();
    return { ok: false, code: r.status === 401 ? 'signed_out' : r.data?.code || 'failed' };
  };

  function load() {
    loading ??= request('GET', URL_PINS).then((r) => {
      if (!r.ok) { loading = null; return refused(r); }          // the next opening asks again
      set([...r.data.items.map((p) => ({ id: p.id, text: p.text ?? null })), ...pins.filter((p) => p.pending)]);
      return { ok: true };
    });
    return loading;
  }

  async function add(text) {
    const value = String(text ?? '').trim();
    if (!value) return { ok: false, code: 'invalid' };
    if (new TextEncoder().encode(value).length > MAX_PIN_BYTES) return { ok: false, code: 'too_long' };
    await load();
    if (pins.length >= MAX_PINS) return { ok: false, code: 'pins.full' };
    const temp = { id: `tmp-${++seq}`, text: value, pending: true };
    set([...pins, temp]);
    const r = await request('POST', URL_PINS, { text: value });
    if (!r.ok) { set(pins.filter((p) => p !== temp)); return refused(r); }
    set(pins.map((p) => (p === temp ? { id: r.data.id, text: value } : p)));
    return { ok: true, id: r.data.id };
  }

  async function remove(id) {
    const at = pins.findIndex((p) => p.id === id);
    if (at < 0 || pins[at].pending) return { ok: false, code: 'pins.not_found' };
    const pin = pins[at];
    set(pins.filter((p) => p !== pin));
    const r = await request('POST', `${URL_PINS}/remove`, { id });
    if (r.ok || r.data?.code === 'pins.not_found') return { ok: true };          // another device removed it first
    set([...pins.slice(0, at), pin, ...pins.slice(at)]);
    return refused(r);
  }

  /** ids: all pins in their new order. */
  async function reorder(ids) {
    const before = pins, next = ids.map((id) => pins.find((p) => p.id === id));
    if (next.length !== pins.length || next.some((p) => !p || p.pending) || new Set(ids).size !== ids.length) return { ok: false, code: 'pins.changed' };
    set(next);
    const r = await request('POST', `${URL_PINS}/order`, { ids });
    if (r.ok) return { ok: true };
    if (r.data?.code === 'pins.changed') { loading = null; await load(); } else set(before);
    return refused(r);
  }

  return { load, add, remove, reorder, list: () => pins.slice(), onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
}
