// Node test helper: page modules import the base's parts as '../c/<file>.js' (served that way); on disk the base's script parts live in base/src/Base.Ui/Components/Script.
// The page scripts are served flat (one folder for all pages, page-imports.test.mjs), so a './x.js' of a session page may live in another page folder on disk (desk-open.js in Connections): it is looked up there.
// Use: node --import ./tests/frontend/kit-resolve.mjs --test "tests/frontend/**/*.test.mjs"
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
import { pathToFileURL } from 'node:url';
import { resolve as res } from 'node:path';
const root = res(process.cwd(), 'base/src/Base.Ui/Components/Script');
export async function resolve(specifier, context, next) {
  const m = /(?:^|\\/)c\\/([A-Za-z0-9_.-]+\\.js)$/.exec(specifier);
  if (m) {
    // most shared scripts live in Components/Script, the script of a part in the folder of the part
    const { existsSync, readdirSync } = await import('node:fs');
    const parts = res(root, '..'), at = [root, ...readdirSync(parts).map((d) => res(parts, d))].find((d) => existsSync(res(d, m[1])));
    return next(pathToFileURL(res(at || root, m[1])).href, context);
  }
  try { return await next(specifier, context); } catch (e) {
    const flat = /^\\.\\/([A-Za-z0-9_.-]+\\.js)$/.exec(specifier), pages = res(process.cwd(), 'src/Remote/Pages');
    if (!flat || !context.parentURL || !context.parentURL.includes('/src/Remote/Pages/')) throw e;
    const { readdirSync, existsSync } = await import('node:fs');
    for (const d of readdirSync(pages)) { const f = res(pages, d, flat[1]); if (existsSync(f)) return next(pathToFileURL(f).href, context); }
    throw e;
  }
}
`));
