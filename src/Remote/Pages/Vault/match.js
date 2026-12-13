/**
 * Vault: welche Eintraege passen zu einer Verbindung von Remote (Host, Port, Protokoll rdp/vnc/ssh, Benutzer).
 * Reine Funktion ohne DOM. Die Treffer-Arten der Adressen sind die von Bitwarden (UriMatchType):
 * 0 Domain, 1 Host, 2 Beginnt mit, 3 Genau, 4 Regulaerer Ausdruck, 5 Nie; ohne Angabe gilt `defaultMatch` (Domain).
 *
 * Angenommen: Bitwarden bestimmt die "Domain" mit der Public-Suffix-Liste. Hier gibt es sie nicht; die Domain
 * sind die letzten zwei Namensteile (drei bei co.uk und aehnlichen), IP-Adressen und einteilige Namen vergleichen
 * wir ganz. TODO: Public-Suffix-Liste, wenn die Naehe zu Bitwarden wichtig wird.
 */

export const MATCH = { domain: 0, host: 1, startsWith: 2, exact: 3, regex: 4, never: 5 };

const DEFAULT_PORT = { rdp: 3389, vnc: 5900, ssh: 22, http: 80, https: 443 };
const REMOTE_PROTOCOLS = new Set(['rdp', 'vnc', 'ssh']);
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'or', 'ne']);
const URI_RE = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(?:([^@/?#]*)@)?(\[[^\]]+\]|[^:/?#]*)(?::(\d+))?([/?#].*)?$/i;

/** Zerlegt eine Adresse: "rdp://host:3389", "ssh://user@host", "192.0.2.5", "host:22", "https://www.example.com/x". */
export function parseUri(text) {
  const m = URI_RE.exec(String(text ?? '').trim());
  if (!m || !m[3]) return null;
  return {
    scheme: m[1] ? m[1].toLowerCase() : null,
    user: m[2] ? decodeURIComponent(safeDecode(m[2])) : null,
    host: m[3].toLowerCase().replace(/^\[|\]$/g, ''),
    port: m[4] ? Number(m[4]) : null,
    rest: m[5] ?? '',
  };
}
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

const isIp = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':');

export function baseDomain(host) {
  if (isIp(host)) return host;
  const labels = host.split('.');
  if (labels.length <= 2) return host;
  const last = labels[labels.length - 1];
  const second = labels[labels.length - 2];
  const take = last.length === 2 && SECOND_LEVEL.has(second) ? 3 : 2;
  return labels.slice(-take).join('.');
}

const ANY = Symbol('any');

const stripSlash = (s) => s.replace(/\/+$/, '');

/** Die Schreibweisen der Ziel-Adresse, gegen die "Beginnt mit", "Genau" und der Ausdruck laufen. */
function candidates(t) {
  const hp = t.port ? `${t.host}:${t.port}` : t.host;
  const out = [`${t.protocol}://${hp}`, `${t.protocol}://${t.host}`, hp, t.host];
  if (t.user) out.push(`${t.protocol}://${t.user}@${hp}`, `${t.protocol}://${t.user}@${t.host}`);
  return [...new Set(out)];
}

/**
 * Ein Muster, das den Browser minutenlang beschaeftigen kann (katastrophales Zurueckverfolgen), wird abgelehnt; ein Eintrag stammt aus einem Tresor, den auch ein
 * anderes Geraet fuellen kann. Eine einfache, vorsichtige Pruefung, in der JEDES Wiederholungszeichen zaehlt: + * ? {n} {n,} {n,m}, auch die traege Form (+? *? ?? {n,m}?).
 *  1. Eine Gruppe mit einer Wiederholung, einer Auswahl (|) oder einer solchen Gruppe darin, auf die ein Wiederholungszeichen folgt, wird abgelehnt ((a+)+, (a|a)*, (.?){30}).
 *  2. Zwei Teile hintereinander mit veraenderlicher Wiederholung (? * + {n,} {n,m}), die dieselben Zeichen treffen koennen, werden abgelehnt (.*.*, a?a?, \d+\w*).
 *     Ein Teil, der "alles" trifft (. , eine Zeichenklasse, \d \w \s, eine Gruppe), trifft sich mit jedem; zwei verschiedene Zeichen nicht (a*b*).
 *  3. Hoechstens 3 unbegrenzte Wiederholungen (* + {n,}) und 8 veraenderliche im ganzen Muster: auch durch Zeichen getrennt waechst die Zeit mit n hoch k (.*a.*a.*a.*a...).
 * Auch harmlose Muster wie (a|b)+ oder (a+)? fallen so heraus; ein Eintrag mit "Host" statt Ausdruck geht dann genauso.
 */
const MAX_UNBOUNDED = 3, MAX_VARIABLE = 8;

/** Das Wiederholungszeichen an Stelle i: `{len, variable, unbounded}` oder null. `variable`: die Anzahl ist nicht fest ({n} ist fest). */
function quantifierAt(p, i) {
  let len, variable, unbounded;
  if (p[i] === '?') { len = 1; variable = true; unbounded = false; }
  else if (p[i] === '*' || p[i] === '+') { len = 1; variable = true; unbounded = true; }
  else if (p[i] === '{') {
    const m = /^\{(\d+)(,(\d*))?\}/.exec(p.slice(i, i + 24));
    if (!m) return null;
    len = m[0].length;
    unbounded = m[2] !== undefined && m[3] === '';
    variable = m[2] !== undefined && (m[3] === '' || m[3] !== m[1]);
  } else return null;
  if (p[i + len] === '?') len++;                    // die traege Form
  return { len, variable, unbounded };
}

export function isSafeRegex(pattern) {
  const frame = () => ({ risky: false, last: null });     // risky: enthaelt ein Wiederholungszeichen, eine Auswahl oder eine wiederholte Gruppe; last: der Teil davor `{desc, variable}`
  const stack = [frame()];
  let unbounded = 0, variable = 0;
  const overlap = (a, b) => a === ANY || b === ANY || a === b;
  /** Ein Teil (`desc`) ist zu Ende bei Stelle i: sein Wiederholungszeichen lesen und gegen den Teil davor pruefen. Rueckgabe: die Stelle danach, oder -1 (unsicher). */
  const atom = (desc, i) => {
    const top = stack[stack.length - 1];
    const q = quantifierAt(pattern, i);
    let isVariable = false;
    if (q) {
      i += q.len; top.risky = true; isVariable = q.variable;
      if (q.unbounded) unbounded++;
      if (q.variable) variable++;
    }
    if (isVariable && top.last?.variable && overlap(top.last.desc, desc)) return -1;
    top.last = { desc, variable: isVariable };
    return i;
  };
  for (let i = 0; i < pattern.length;) {
    const ch = pattern[i];
    const top = stack[stack.length - 1];
    if (ch === '\\') {
      const n = pattern[i + 1];
      if (n === undefined) return false;
      if (n === 'b' || n === 'B') { i += 2; continue; }                  // eine Grenze: kein Teil
      i = atom('dDwWsS'.includes(n) || /\d/.test(n) ? ANY : n.toLowerCase(), i + 2);
    } else if (ch === '[') {                                              // eine Zeichenklasse: bis zur schliessenden Klammer, ohne Sonderzeichen darin
      let j = i + 1; if (pattern[j] === '^') j++;
      while (j < pattern.length && pattern[j] !== ']') { if (pattern[j] === '\\') j++; j++; }
      if (j >= pattern.length) return false;
      i = atom(ANY, j + 1);
    } else if (ch === '(') {
      stack.push(frame());
      i++;
      if (pattern[i] === '?') {                                            // (?: (?= (?! (?<= (?<! (?<name>
        if (pattern[i + 1] === '<' && pattern[i + 2] !== '=' && pattern[i + 2] !== '!') { const e = pattern.indexOf('>', i); if (e < 0) return false; i = e + 1; }
        else i += pattern[i + 1] === '<' ? 3 : 2;
      }
    } else if (ch === ')') {
      if (stack.length === 1) return false;                                // unausgewogen: nicht anfassen
      const group = stack.pop();
      if (group.risky && quantifierAt(pattern, i + 1)) return false;
      if (group.risky) stack[stack.length - 1].risky = true;
      i = atom(ANY, i + 1);
    } else if (ch === '|') { top.risky = true; top.last = null; i++; }
    else if (ch === '^' || ch === '$') i++;
    else if (ch === '*' || ch === '+' || ch === '?') return false;        // Wiederholung ohne Teil davor: ungueltig
    else i = atom(ch === '.' ? ANY : ch.toLowerCase(), i + 1);
    if (i < 0) return false;
  }
  return stack.length === 1 && unbounded <= MAX_UNBOUNDED && variable <= MAX_VARIABLE;
}

const regexCache = new Map();                      // Muster -> RegExp oder null (abgelehnt/ungueltig): einmal uebersetzt, nicht bei jeder Suche
const REGEX_CACHE_MAX = 500;

/** Das Muster einer Adresse vom Typ "Regulaerer Ausdruck" als RegExp (ohne Beachtung der Gross-/Kleinschreibung), oder null: zu lang, ungueltig oder unsicher. */
export function compileUriRegex(pattern) {
  if (typeof pattern !== 'string' || pattern.length > 200) return null;
  if (regexCache.has(pattern)) return regexCache.get(pattern);
  let re = null;
  if (isSafeRegex(pattern)) { try { re = new RegExp(pattern, 'i'); } catch { re = null; } }
  if (regexCache.size >= REGEX_CACHE_MAX) regexCache.clear();
  regexCache.set(pattern, re);
  return re;
}

/** Passt eine Adresse des Eintrags zum Ziel? -> {score, how} oder null. */
function matchUri(entry, t, defaultMatch) {
  const type = entry.match ?? defaultMatch;
  if (type === MATCH.never) return null;
  const u = parseUri(entry.uri);
  const target = t;

  if (type === MATCH.regex) {
    const re = compileUriRegex(entry.uri);
    if (!re) return null;
    return candidates(target).some((c) => re.test(c)) ? { score: 10, how: 'regex' } : null;
  }
  if (!u) return null;

  // Ein rdp/vnc/ssh-Eintrag gilt nur fuer sein Protokoll; web-Adressen (http, https) gelten fuer jedes.
  if (u.scheme && REMOTE_PROTOCOLS.has(u.scheme) && u.scheme !== target.protocol) return null;
  // Ein ausdruecklicher Port muss stimmen (ausser bei "Domain", die den Port nicht kennt)
  const portOk = u.port === null || u.port === (target.port ?? DEFAULT_PORT[target.protocol] ?? null);

  let score = 0;
  let how;
  if (type === MATCH.domain) {
    if (baseDomain(u.host) !== baseDomain(target.host)) return null;
    score = u.host === target.host ? 6 : 5;
    how = 'domain';
  } else if (type === MATCH.host) {
    if (u.host !== target.host || !portOk) return null;
    score = 8; how = 'host';
  } else if (type === MATCH.startsWith) {
    const want = stripSlash(entry.uri.trim().toLowerCase());
    if (!candidates(target).some((c) => c.startsWith(want))) return null;
    score = 9; how = 'startsWith';
  } else if (type === MATCH.exact) {
    const want = stripSlash(entry.uri.trim().toLowerCase());
    if (!candidates(target).some((c) => c === want)) return null;
    score = 12; how = 'exact';
  } else {
    return null;
  }
  if (u.scheme === target.protocol) score += 3;
  if (u.port !== null && portOk) score += 1;
  return { score, how, uriUser: u.user };
}

/**
 * @param {Array} items Eintraege aus vault.js (login.uris, login.username, id, name, deletedDate)
 * @param {{host: string, port?: number, protocol: 'rdp'|'vnc'|'ssh', user?: string}} target
 * @param {{remembered?: string|string[], defaultMatch?: number}} [opts] remembered: Eintrag(e), die zu dieser Verbindung gemerkt sind
 * @returns {Array<{item, score: number, how: string, remembered: boolean}>} bester zuerst, gemerkte vor allen
 */
export function matchItems(items, target, opts = {}) {
  const t = {
    host: String(target.host ?? '').trim().toLowerCase().replace(/^\[|\]$/g, ''),
    port: target.port ? Number(target.port) : null,
    protocol: String(target.protocol ?? '').toLowerCase(),
    user: target.user ? String(target.user) : '',
  };
  if (!t.host) return [];
  const defaultMatch = opts.defaultMatch ?? MATCH.domain;
  const remembered = new Set([].concat(opts.remembered ?? []));
  const out = [];
  for (const item of items ?? []) {
    if (item.deletedDate || item.type !== 'login' || !item.login) continue;
    let best = null;
    for (const entry of item.login.uris ?? []) {
      const r = matchUri(entry, t, defaultMatch);
      if (r && (!best || r.score > best.score)) best = r;
    }
    const isRemembered = remembered.has(item.id);
    if (!best && !isRemembered) continue;
    let score = best?.score ?? 0;
    if (best && t.user) {
      const names = [item.login.username, best.uriUser].filter(Boolean).map((s) => s.toLowerCase());
      if (names.includes(t.user.toLowerCase())) score += 4;
    }
    out.push({ item, score, how: best?.how ?? 'remembered', remembered: isRemembered });
  }
  out.sort((a, b) => (b.remembered - a.remembered) || (b.score - a.score) || a.item.name.localeCompare(b.item.name));
  return out;
}
