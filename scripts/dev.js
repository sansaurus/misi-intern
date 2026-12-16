// npm start: build (dev mode), serve dist/ and rebuild when source files change.
import { watch } from 'node:fs';
import { join } from 'node:path';
import { buildAll, root } from './build.js';
import { serve } from './serve.js';

await buildAll({ dev: true });
await serve(join(root, 'dist'));

let timer;
const rebuild = (file) => {
  clearTimeout(timer);
  timer = setTimeout(() => buildAll({ dev: true, quiet: true })
    .then(() => console.log(`↻ rebuilt (${file || 'change'})`))
    .catch((e) => console.error('Build failed:', e.message)), 150);
};
for (const dir of ['js', 'css', 'public']) watch(join(root, dir), { recursive: true }, (_e, f) => rebuild(f));
for (const f of ['index.html', '.env']) { try { watch(join(root, f), () => rebuild(f)); } catch { /* optional */ } }
console.log('Watching js/, css/, public/, index.html, .env – reload the browser after changes.');
