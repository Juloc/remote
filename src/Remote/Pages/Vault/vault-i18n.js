/* The texts of the vault's scripts (I18N-01): the server writes every text of the keys vt.* into #vt-texts as data-t-... attributes (VaultTexts.cs), in the language of the person; this module only reads them.
 *   vt('search')                   the text of "vt.search"; {name} in it is replaced by the value of the same name in the second argument
 *   vtError(err)                   the text of a failure of the vault modules: the code "vault.login_failed" is the key "vt.err.login_failed"; an unknown code says "vt.err.unknown"
 * A key without a text gives an empty text, never the raw key. No DOM except reading that one element. */
const holder = () => (typeof document === 'undefined' ? null : document.getElementById('vt-texts'));
const attr = (key) => 'data-t-' + key.toLowerCase().replace(/[._]/g, '-');
const fill = (s, p) => s.replace(/\{(\w+)\}/g, (m, k) => (!p || p[k] === undefined || p[k] === null ? '' : String(p[k])));

export function vt(key, params) {
  const el = holder();
  const s = el ? el.getAttribute(attr('vt.' + key)) : null;
  return s === null ? '' : fill(s, params);
}

export function vtError(err) {
  const code = typeof err?.code === 'string' && err.code.startsWith('vault.') ? err.code.slice(6) : '';
  const text = code ? vt('err.' + code, { n: err.triesLeft }) : '';
  return text || vt('err.unknown');
}
