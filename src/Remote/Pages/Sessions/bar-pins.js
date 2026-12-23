/* =====================================================================
 * The pinned programs of one connection, kept per person on the server (ProgramPinServices.cs); no DOM (tests/frontend/session/bar-pins.test.mjs).
 * A change shows at once and is put back when the server says no. Nothing is changed before the list was read, so a failed read never overwrites the pins.
 * ===================================================================== */
import { togglePin, movePin } from './bar-logic.js';

export const URL_BAR_PINS = '/api/remote/program-pins';

/** @param {{ request: (method: string, path: string, body?: object) => Promise<{ok: boolean, data: object}>, connection: string, onChange: () => void }} o  request: door() of session-core.js */
export function createBarPins({ request, connection, onChange }) {
  let ids = [], saved = [], loaded = false, loading = null, queue = Promise.resolve(), seq = 0;

  const set = (next) => { ids = next; onChange(); };

  /** Reads the pins once; a failed read is tried again by the next call. */
  function load() {
    if (loaded) return Promise.resolve(true);
    loading ??= request('GET', `${URL_BAR_PINS}?connection=${encodeURIComponent(connection)}`).then((r) => {
      loading = null;
      if (!r.ok || !Array.isArray(r.data?.programs)) return false;
      loaded = true; saved = r.data.programs.filter((p) => typeof p === 'string'); set(saved);
      return true;
    });
    return loading;
  }

  /** Changes run one after the other, so the server never gets an older list after a newer one. */
  async function change(make) {
    if (!await load()) return false;
    const next = make(ids);
    if (next === ids || next.join('\n') === ids.join('\n')) return true;
    set(next);
    const mine = ++seq;
    const done = queue.then(async () => {
      const r = await request('POST', URL_BAR_PINS, { connection, programs: next });
      if (r.ok) { saved = next; return true; }
      if (mine === seq) set(saved);          // a later change is under way: its answer decides
      return false;
    });
    queue = done;
    return done;
  }

  return {
    get ids() { return ids; },
    get loaded() { return loaded; },
    load,
    toggle: (id) => change((list) => togglePin(list, id)),
    /** The order a person gave them in the desk's taskbar; what is not named keeps its place behind. */
    order: (first) => change((list) => { const known = first.filter((id, i) => list.includes(id) && first.indexOf(id) === i); return [...known, ...list.filter((id) => !known.includes(id))]; }),
    move: (id, to) => change((list) => movePin(list, id, to)),
  };
}
