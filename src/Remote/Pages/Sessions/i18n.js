/* =====================================================================
 * The texts of the session pages (I18N-01). The server writes every text this script shows into the element #rs-texts as attributes (data-t-<key>), in the language of the
 * person (SessionTexts.cs); this module only reads them, so no text lives in a script and nothing is fetched. The modules ported from JulOS keep their old keys: a key that does
 * not begin with "rs." is one of those and is read as "rs.o.<key in lower case>"; the dots and underscores of a key become dashes in the attribute name.
 *   t('app.errNoDecoder')          the text, {name} in it is replaced by the value of the same name in the second argument
 *   tp('x.y', n)                   "x.y.one" for 1, else "x.y.other"; {n} is the number
 *   tk(key)                        marks a key whose text is looked up later (a table); returns the key unchanged
 * A key without a text gives an empty text (never the raw key), as in JulOS.
 * ===================================================================== */
const holder = () => (typeof document === 'undefined' ? null : document.getElementById('rs-texts'));
const attr = (key) => 'data-t-' + (key.startsWith('rs.') ? key : 'rs.o.' + key).toLowerCase().replace(/[._]/g, '-');
const fill = (s, p) => s.replace(/\{(\w+)\}/g, (m, k) => (!p || p[k] === undefined || p[k] === null ? '' : String(p[k])));
const warned = new Set();

export function t(key, params) {
  const el = holder();
  const s = el ? el.getAttribute(attr(key)) : null;
  if (s === null) { if (!warned.has(key)) { warned.add(key); try { console.warn('i18n: text missing:', key); } catch { /* nothing */ } } return ''; }
  return fill(s, params);
}
export function tp(key, n, params) { return t(`${key}.${n === 1 ? 'one' : 'other'}`, { n, ...params }); }
export const tk = (key) => key;
export const hasKey = (key) => { const el = holder(); return !!el && el.hasAttribute(attr(key)); };

export const getLang = () => (typeof document !== 'undefined' && document.documentElement.lang ? document.documentElement.lang.slice(0, 2) : 'de');
export const locale = () => (getLang() === 'en' ? 'en-GB' : 'de-DE');
export const fmtNumber = (n, digits = 0) => Number(n).toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
export function fmtDate(v, opts = { dateStyle: 'medium', timeStyle: 'short' }) {
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d) ? '' : d.toLocaleString(locale(), opts);
}
