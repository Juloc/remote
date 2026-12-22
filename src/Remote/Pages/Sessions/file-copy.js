/* =====================================================================
 * The browser's side of writing to a computer (docs/DECISIONS.md 40), without any DOM: a copy from computer to computer and an upload into a folder, for the page with the two file lists. The server decides everything; this only speaks to
 * its doors: POST /api/remote/copy, GET /api/remote/copy/{id}, POST /api/remote/copy/{id}/cancel and POST /api/remote/sftp/{id}/upload (the file is the body). Every answer is { ok: true, ... } or
 * { ok: false, code, text, name?, side?, partLeft? }. An existing target is refused ("files.exists"): the page asks one short question and only then sends keepBoth or replace. Tests: tests/frontend/session/file-copy.test.mjs.
 * ===================================================================== */
import { t } from './i18n.js';

export const CONFLICT = { ask: 'ask', keepBoth: 'keepBoth', replace: 'replace' };
export const MAX_UPLOAD = 2 * 1024 ** 3;

/** The text of a code; an unknown code gets the general one. */
export function errorText(code, say = t) { return say('rs.err.' + code) || say('rs.err.files.upload_failed'); }

/**
 * @param {{fetch?: Function, xhr?: () => any, say?: (key: string) => string}} [o]  fetch and XMLHttpRequest are given in by the tests; upload uses XMLHttpRequest because fetch tells no upload progress.
 */
export function createFileCopy(o = {}) {
  const doFetch = o.fetch || ((...a) => fetch(...a));
  const makeXhr = o.xhr || (() => new XMLHttpRequest());
  const say = o.say || t;

  const refused = (data, status) => {
    const code = (data && data.error) || (status === 413 ? 'files.upload_too_big' : 'files.upload_failed');
    const f = (data && data.fields) || {};
    return { ok: false, code, text: errorText(code, say), name: f.name, side: f.side, partLeft: f.partLeft };
  };

  async function call(method, url, body) {
    try {
      const headers = { 'X-Base': '1' };
      if (body) headers['Content-Type'] = 'application/json';
      const r = await doFetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
      return r.ok ? { ok: true, data } : refused(data, r.status);
    } catch { return refused({ error: 'files.unreachable' }); }
  }

  const jobUrl = (id) => '/api/remote/copy/' + encodeURIComponent(id);

  return {
    /** Starts a copy; { ok: true, id }. */
    async copy({ from, path, to, folder, conflict = CONFLICT.ask }) {
      const r = await call('POST', '/api/remote/copy', { from, path, to, folder, conflict });
      return r.ok ? { ok: true, id: r.data.id } : r;
    },
    /** Where it stands: { ok: true, state, files, totalFiles, bytes, totalBytes, links, skipped, name, error, errorText, errorName, partLeft }. */
    async state(id) {
      const r = await call('GET', jobUrl(id));
      if (!r.ok) return r;
      const s = r.data;
      return { ok: true, ...s, errorText: s.error ? errorText(s.error, say) : '' };
    },
    async cancel(id) {
      const r = await call('POST', jobUrl(id) + '/cancel');
      return r.ok ? { ok: true } : r;
    },
    /** Puts a File or Blob into a folder of a connection; { ok: true, name, bytes }. onProgress(sent, total); an AbortSignal cancels (the server removes the part). */
    upload({ conn, folder, file, name = file.name, conflict = CONFLICT.ask, onProgress, signal }) {
      if (file.size > MAX_UPLOAD) return Promise.resolve(refused({ error: 'files.upload_too_big', fields: { name } }));
      if (signal?.aborted) return Promise.resolve({ ok: false, code: 'cancelled', text: '' });
      const url = `/api/remote/sftp/${encodeURIComponent(conn)}/upload?path=${encodeURIComponent(folder || '')}&name=${encodeURIComponent(name)}&conflict=${encodeURIComponent(conflict)}`;
      return new Promise((resolve) => {
        const x = makeXhr();
        const stop = () => x.abort();
        const end = (result) => { signal?.removeEventListener('abort', stop); resolve(result); };
        x.open('POST', url);
        x.setRequestHeader('X-Base', '1');
        x.setRequestHeader('Content-Type', 'application/octet-stream');
        if (onProgress && x.upload) x.upload.onprogress = (e) => onProgress(e.loaded, e.lengthComputable ? e.total : file.size);
        x.onload = () => {
          let data = {};
          try { data = JSON.parse(x.responseText); } catch { /* an answer without JSON: the status speaks */ }
          end(x.status >= 200 && x.status < 300 ? { ok: true, name: data.name, bytes: data.bytes } : refused(data, x.status));
        };
        x.onerror = () => end(refused({ error: 'files.unreachable' }));
        x.onabort = () => end({ ok: false, code: 'cancelled', text: '' });
        signal?.addEventListener('abort', stop, { once: true });
        x.send(file);
      });
    },
  };
}
