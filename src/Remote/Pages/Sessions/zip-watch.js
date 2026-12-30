/* =====================================================================
 * A folder download tells the page nothing by itself. The page gives it a number, the server keeps a report under it (ZipReports), and this asks for it until the archive is whole or has failed; then it says what was
 * left out or why it failed. Tests: tests/frontend/session/zip-watch.test.mjs.
 * ===================================================================== */
import { t } from './i18n.js';
import { newSid } from './session-core.js';

export const POLL_MS = 1000, SAY_MS = 10000;
const NOT_THERE_TRIES = 60, LOST_TRIES = 5;          // the server signs in on the computer before there is a report; a line may be gone for a moment

/**
 * @param {{say: (text: string, ms?: number) => void, fetch?: Function, sleep?: (ms: number) => Promise<void>, id?: () => string}} o
 * Returns (address, made?) => address with the report's number; the watching runs on by itself. made() is called when the archive was made (also with entries left out), never for a refused or broken one.
 */
export function createZipWatch(o) {
  const doFetch = o.fetch || ((...a) => fetch(...a));
  const sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  async function watch(id, made) {
    for (let unknown = 0, lost = 0; unknown < NOT_THERE_TRIES && lost < LOST_TRIES;) {
      await sleep(POLL_MS);
      let r, data;
      try { r = await doFetch('/api/remote/zip/' + encodeURIComponent(id), { headers: { 'X-Base': '1' } }); data = r.ok ? await r.json() : null; } catch { lost++; continue; }
      if (r.status === 404) { unknown++; continue; }
      if (!data) { lost++; continue; }
      lost = 0;
      if (data.state === 'running') continue;
      if (data.state === 'failed') return o.say(t('rs.err.' + (data.error || 'files.zip_failed')), SAY_MS);
      const n = (data.leftOut || 0) + (data.links || 0);
      if (n) o.say(t('rs.js.f.zip_left_out', { n }), SAY_MS);
      made?.();
      return;
    }
  }

  return (address, made) => {
    const id = (o.id || newSid)();
    watch(id, made);
    return address + '&report=' + id;
  };
}
