// Node test helper: page modules import the base's parts as '../c/<file>.js' (served that way); on disk the base's script parts live in base/src/Base.Ui/Components/Script.
// Use: node --import ./tests/frontend/kit-resolve.mjs --test "tests/frontend/**/*.test.mjs"
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
import { pathToFileURL } from 'node:url';
import { resolve as res } from 'node:path';
const root = res(process.cwd(), 'base/src/Base.Ui/Components/Script');
export async function resolve(specifier, context, next) {
  const m = /(?:^|\\/)c\\/([A-Za-z0-9_.-]+\\.js)$/.exec(specifier);
  if (m) return next(pathToFileURL(res(root, m[1])).href, context);
  return next(specifier, context);
}
`));
