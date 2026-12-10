// Gegenstuecke zu den Vault-Modulen, nur mit node:crypto gebaut (nicht mit den Modulen selbst), damit die Tests unabhaengig sind.
import { pbkdf2Sync, createHmac, createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const hkdfExpand32 = (prk, info) =>
  createHmac('sha256', prk).update(Buffer.concat([Buffer.from(info), Buffer.from([1])])).digest();

export const stretch = (masterKey) => ({ enc: hkdfExpand32(masterKey, 'enc'), mac: hkdfExpand32(masterKey, 'mac') });

export const masterKeyPbkdf2 = (password, email, iterations) =>
  pbkdf2Sync(Buffer.from(password), Buffer.from(email.trim().toLowerCase()), iterations, 32, 'sha256');

export const loginHash = (masterKey, password) => pbkdf2Sync(masterKey, Buffer.from(password), 1, 32, 'sha256').toString('base64');

export function encString(plain, encKey, macKey, iv = randomBytes(16)) {
  const c = createCipheriv('aes-256-cbc', encKey, iv);
  const ct = Buffer.concat([c.update(typeof plain === 'string' ? Buffer.from(plain) : plain), c.final()]);
  const mac = createHmac('sha256', macKey).update(Buffer.concat([iv, ct])).digest();
  return `2.${iv.toString('base64')}|${ct.toString('base64')}|${mac.toString('base64')}`;
}

export function decEString(str, encKey) {
  const [iv, ct] = str.slice(2).split('|').map((p) => Buffer.from(p, 'base64'));
  const d = createDecipheriv('aes-256-cbc', encKey, iv);
  return Buffer.concat([d.update(ct), d.final()]);
}

/** Ein Konto, so wie Bitwarden es anlegt: zufaelliger Kontoschluessel (64 Byte), mit dem gestreckten Master-Key verpackt. */
export function makeAccount({ password = 'correct horse (throwaway)', email = 'Person@Example.com ', iterations = 100000 } = {}) {
  const masterKey = masterKeyPbkdf2(password, email, iterations);
  const s = stretch(masterKey);
  const userEnc = randomBytes(32), userMac = randomBytes(32);
  const key = encString(Buffer.concat([userEnc, userMac]), s.enc, s.mac);
  return { password, email, iterations, masterKey, key, userEnc, userMac, hash: loginHash(masterKey, password) };
}

export const REVISION = '2026-12-01T10:00:00.000000Z';

/** `extra`: more top-level properties of the answer (folderId, favorite, reprompt, passwordHistory, unknown ones), `loginExtra`: more properties of `login`. */
export const cipherLogin = (acc, { id, name, username, password, totp, uris = [], notes = null, fields = [], itemKey = false, revisionDate = REVISION, extra = {}, loginExtra = {} }) => {
  let enc = acc.userEnc, mac = acc.userMac, key = null;
  if (itemKey) {
    const ie = randomBytes(32), im = randomBytes(32);
    key = encString(Buffer.concat([ie, im]), acc.userEnc, acc.userMac);
    enc = ie; mac = im;
  }
  const e = (v) => (v == null ? null : encString(v, enc, mac));
  return {
    object: 'cipherDetails', id, type: 1, organizationId: null, folderId: null, favorite: false, deletedDate: null, key, revisionDate, edit: true,
    name: e(name), notes: e(notes),
    fields: fields.length ? fields.map((f) => ({ name: e(f.name), value: e(f.value), type: f.type ?? 0, ...(f.linkedId !== undefined ? { linkedId: f.linkedId } : {}) })) : null,
    login: { username: e(username), password: e(password), totp: e(totp), uris: uris.map((u) => ({ uri: e(u.uri), match: u.match ?? null })), ...loginExtra },
    secureNote: null, card: null, identity: null,
    ...extra,
  };
};

export const cipherNote = (acc, { id, name, notes, revisionDate = REVISION, extra = {} }) => ({
  object: 'cipherDetails', id, type: 2, organizationId: null, deletedDate: null, key: null, revisionDate, edit: true, ...extra,
  name: encString(name, acc.userEnc, acc.userMac), notes: encString(notes, acc.userEnc, acc.userMac),
  fields: null, login: null, secureNote: { type: 0 },
});

export const sha256 = (s) => createHash('sha256').update(s).digest();
export const hex = (b) => Buffer.from(b).toString('hex');
export const bytes = (b) => new Uint8Array(b);
