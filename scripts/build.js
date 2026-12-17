// Production build -> dist/
//   dist/index.html, css/, js/app.js (bundled), manifest, service worker, icons  (deploy this folder)
//   dist/misi-intern.html  (single self-contained file, no PWA/offline caching)
//
// Supabase settings come from environment variables or a .env file:
//   SUPABASE_URL, SUPABASE_ANON_KEY  (public anon / publishable key ONLY)
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';

export const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const out = join(root, 'dist');

/** Read .env (KEY=VALUE lines) without extra dependencies; real env vars win. */
export function loadEnv() {
  const env = {};
  for (const f of ['.env', '.env.local']) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  const pick = (...names) => names.map((n) => process.env[n] ?? env[n]).find((v) => v) || '';
  return {
    url: pick('SUPABASE_URL', 'VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL').replace(/\/+$/, ''),
    key: pick('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'),
  };
}

/** Refuse anything that would leak admin rights into the browser bundle. */
export function checkPublicKey(key) {
  if (!key) return;
  if (key.startsWith('sb_secret_')) throw new Error('SUPABASE_ANON_KEY is a SECRET key (sb_secret_…). Use the publishable / anon public key instead.');
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload.role === 'service_role') throw new Error('SUPABASE_ANON_KEY is the service_role key. Never use it in the website – use the "anon public" key.');
    } catch (e) {
      if (/service_role/.test(e.message)) throw e;
    }
  }
}

/**
 * Netlify `_headers`. The Content-Security-Policy only allows this site, Google Fonts
 * and this project's Supabase (https + realtime websocket). It applies to the app page
 * and the service worker; the single-file copy (misi-intern.html) has inline code and
 * is meant to be opened from disk, so it is left out.
 */
export function securityHeaders(url) {
  const fonts = 'https://fonts.googleapis.com https://fonts.gstatic.com';
  const cloud = url ? ` ${url} ${url.replace(/^http/, 'ws')}` : '';
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data: blob:",
    `connect-src 'self' ${fonts}${cloud}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  const all = [
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  ];
  const block = (path, lines) => `${path}\n${lines.map((l) => `  ${l}`).join('\n')}\n`;
  return [
    block('/*', all),
    block('/', [`Content-Security-Policy: ${csp}`]),
    block('/index.html', [`Content-Security-Policy: ${csp}`]),
    block('/sw.js', [`Content-Security-Policy: ${csp}`]),
  ].join('\n');
}

export async function buildAll({ dev = false, quiet = false } = {}) {
  const { url, key } = loadEnv();
  checkPublicKey(key);
  if (url && !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) throw new Error(`SUPABASE_URL must start with https:// (got ${url})`);
  if (!!url !== !!key) throw new Error('Set BOTH SUPABASE_URL and SUPABASE_ANON_KEY (or neither for local-only mode).');
  // On a hosting build (Netlify, Vercel, Cloudflare Pages, CI) a missing key would
  // silently publish the no-login, this-device-only version. Fail loudly instead.
  // Set ALLOW_LOCAL_ONLY=1 to publish a local-only site on purpose.
  const hosted = process.env.NETLIFY === 'true' || process.env.VERCEL === '1' || process.env.CF_PAGES === '1' || process.env.CI === 'true';
  if (hosted && !url && process.env.ALLOW_LOCAL_ONLY !== '1') {
    throw new Error(
      'SUPABASE_URL and SUPABASE_ANON_KEY are not set for this build, so the site would have no login.\n' +
      '  Netlify: Site configuration → Environment variables → add both (scope: Builds; deploy contexts: all),\n' +
      '  then Deploys → Trigger deploy → Clear cache and deploy site.'
    );
  }

  const result = await build({
    entryPoints: [join(root, 'js/app.js')],
    bundle: true,
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    format: 'iife',
    target: 'es2019',
    write: false,
    define: {
      __SUPABASE_URL__: JSON.stringify(url),
      __SUPABASE_ANON_KEY__: JSON.stringify(key),
      __DEV__: JSON.stringify(dev),
    },
    logLevel: 'silent',
  });
  const js = result.outputFiles[0].text;
  const css = await readFile(join(root, 'css/style.css'), 'utf8');
  const html = await readFile(join(root, 'index.html'), 'utf8');
  const version = createHash('sha256').update(js + css + html).digest('hex').slice(0, 10);

  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, 'js'), { recursive: true });
  await mkdir(join(out, 'css'), { recursive: true });
  await cp(join(root, 'public'), out, { recursive: true });
  await writeFile(join(out, 'js/app.js'), js);
  await writeFile(join(out, 'css/style.css'), css);
  await writeFile(join(out, 'index.html'), html.replace('<script type="module" src="js/app.js"></script>', '<script src="js/app.js" defer></script>'));
  const sw = await readFile(join(root, 'public/sw.js'), 'utf8');
  await writeFile(join(out, 'sw.js'), sw.replace('__BUILD_VERSION__', version));

  // Single-file version (email / Google Sites embed / open from disk).
  const single = html
    .replace(/\s*<link rel="(manifest|icon|apple-touch-icon)"[^>]*>/g, '')
    .replace('<link rel="stylesheet" href="css/style.css" />', () => `<style>\n${css}\n</style>`)
    .replace('<script type="module" src="js/app.js"></script>', () => `<script>\n${js.replace(/<\/script/gi, '<\\/script')}</script>`);
  await writeFile(join(out, 'misi-intern.html'), single);

  // Security headers for Netlify (and scripts/serve.js, which applies the same file).
  await writeFile(join(out, '_headers'), securityHeaders(url));

  if (!quiet) {
    console.log(`Built dist/ (v${version}) · cloud sync: ${url ? `ON → ${url}` : 'OFF (local-only mode; set SUPABASE_URL + SUPABASE_ANON_KEY to enable)'}`);
  }
  return { version, cloud: !!url };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  buildAll({ dev: process.argv.includes('--dev') }).catch((e) => {
    console.error('Build failed:', e.message);
    process.exit(1);
  });
}
