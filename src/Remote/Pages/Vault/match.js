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

const stripSlash = (s) => s.replace(/\/+$/, '');

/** Die Schreibweisen der Ziel-Adresse, gegen die "Beginnt mit", "Genau" und der Ausdruck laufen. */
function candidates(t) {
  const hp = t.port ? `${t.host}:${t.port}` : t.host;
  const out = [`${t.protocol}://${hp}`, `${t.protocol}://${t.host}`, hp, t.host];
  if (t.user) out.push(`${t.protocol}://${t.user}@${hp}`, `${t.protocol}://${t.user}@${t.host}`);
  return [...new Set(out)];
}

/** Passt eine Adresse des Eintrags zum Ziel? -> {score, how} oder null. */
function matchUri(entry, t, defaultMatch) {
  const type = entry.match ?? defaultMatch;
  if (type === MATCH.never) return null;
  const u = parseUri(entry.uri);
  const target = t;

  if (type === MATCH.regex) {
    if (typeof entry.uri !== 'string' || entry.uri.length > 200) return null;
    let re;
    try { re = new RegExp(entry.uri, 'i'); } catch { return null; }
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
