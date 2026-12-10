// DEV ONLY (not part of the image): a fake Vaultwarden over https with a self-signed certificate, for a look at the interface in a real browser
// (shots.mjs). Same answers as the one of the tests (fake-vaultwarden.mjs), with CORS for the app's origin and made-up entries. Run:
//   node dev-server.mjs <folder for the certificate> <port> <origin of the app>
// It prints one line of JSON with the throwaway login and stays up until it is stopped.
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeAccount, cipherLogin, cipherNote } from './helpers.mjs';
import { makeVaultServer } from './fake-vaultwarden.mjs';

const [dir, portText = '8443', appOrigin = 'http://127.0.0.1:5188'] = process.argv.slice(2);
if (!dir) { console.error('usage: node dev-server.mjs <cert folder> [port] [app origin]'); process.exit(2); }
mkdirSync(dir, { recursive: true });
const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'ignore' });

const acc = makeAccount({ email: 'konto@example.com', password: 'throwaway master password', iterations: 100000 });
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ciphers = [
  cipherLogin(acc, { id: id(1), name: 'Büro-PC Admin', username: 'admin', password: 'p^4´`~äÖß€-made-up', totp: 'JBSWY3DPEHPK3PXP', uris: [{ uri: 'rdp://192.0.2.10' }], notes: 'Lokales Konto, nicht in der Domäne.', fields: [{ name: 'BIOS (eigenes Feld)', value: 'bios-made-up', type: 1 }] }),
  cipherLogin(acc, { id: id(2), name: 'Windows Domäne', username: 'verwaltung@example.com', password: 'domain-made-up', uris: [{ uri: 'rdp://192.0.2.10' }] }),
  cipherLogin(acc, { id: id(3), name: 'Büro-Drucker', username: 'service', password: 'printer-made-up', uris: [{ uri: 'https://192.0.2.50' }] }),
  cipherLogin(acc, { id: id(4), name: 'Büro-NAS', username: 'backup', password: 'nas-made-up', uris: [{ uri: 'ssh://192.0.2.20' }] }),
  cipherLogin(acc, { id: id(7), name: 'Büro-NAS root', username: 'root', password: 'nas-root-made-up', totp: 'JBSWY3DPEHPK3PXP', uris: [{ uri: 'ssh://192.0.2.20' }] }),
  cipherLogin(acc, { id: id(5), name: 'Mailserver', username: 'postmaster@example.com', password: 'mail-made-up', uris: [{ uri: 'https://mail.example.com' }] }),
  cipherNote(acc, { id: id(6), name: 'Büro WLAN', notes: 'Netz: Buero-Gast\nSchlüssel: wifi-made-up' }),
  ...Array.from({ length: 30 }, (_, i) => cipherLogin(acc, { id: id(10 + i), name: ['Archiv', 'Berichte', 'Cloud', 'Dienste', 'Export', 'Firewall'][i % 6] + ' ' + (i + 1), username: `user${i}@example.com`, password: `pw-${i}-made-up`, uris: [{ uri: `https://host${i}.example.com` }] })),
];
const server = makeVaultServer({ account: acc, ciphers });
const cors = { 'Access-Control-Allow-Origin': appOrigin, 'Access-Control-Allow-Headers': 'authorization,content-type,auth-email,bitwarden-client-name,bitwarden-client-version,device-type', 'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS', 'Access-Control-Max-Age': '600', Vary: 'Origin' };

https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const elsewhere = /^\/dev\/elsewhere\/([\w-]+)$/.exec(new URL(req.url, 'https://x').pathname);
    if (elsewhere) { server.changeElsewhere(elsewhere[1]); res.writeHead(204, cors); res.end(); return; }   // DEV ONLY: a change made on another device
    const r = server.handle({ method: req.method, pathname: new URL(req.url, 'https://x').pathname, headers: req.headers, body });
    res.writeHead(r.status, { ...cors, 'Content-Type': 'application/json' });
    res.end(JSON.stringify(r.body));
  });
}).listen(Number(portText), '127.0.0.1', () => {
  console.log(JSON.stringify({ origin: `https://127.0.0.1:${portText}`, email: acc.email, password: acc.password, totpSecret: 'JBSWY3DPEHPK3PXP' }));
});
