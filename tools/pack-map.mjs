// Add the baked tiles to a map-only build, with cache rules, and check it fits Cloudflare's limits for static files.
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const [site, base] = process.argv.slice(2), from = join(process.env.TILES_DIR ?? 'web/public', 'city'), to = join(site, base, 'city');
const MAX_FILES = 20000, MAX_BYTES = 25 * 2 ** 20;
const { city } = JSON.parse(readFileSync(join(from, 'meta.json'), 'utf8'));
if (city !== process.env.CITY) throw new Error(`${from} holds "${city}", not "${process.env.CITY}"`);
const files = (dir) => readdirSync(dir, { recursive: true }).filter((f) => statSync(join(dir, f)).isFile());
// the host compresses JSON itself, so it goes up plain; tiles go up as the .gz the page unpacks
for (const f of files(from)) {
  if (f.endsWith('.json.gz') && existsSync(join(from, f.slice(0, -3)))) continue;
  const out = join(to, f); mkdirSync(dirname(out), { recursive: true });
  try { linkSync(join(from, f), out); } catch { copyFileSync(join(from, f), out); }
}
const kept = 'Cache-Control: public, max-age=31536000, immutable';
const top = readdirSync(to).filter((f) => f !== 'meta.json').map((f) => (statSync(join(to, f)).isDirectory() ? `${f}/*` : f)).map((f) => (f === 'future/*' ? 'future/mesh.bin.gz' : f));   // future/meta.json names the mesh's version, so it must stay fresh
writeFileSync(join(site, '_headers'), [`${base}assets/*`, ...top.map((f) => `${base}city/${f}`)].map((p) => `${p}\n  ${kept}\n`).join('')
  + `${base}*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n`);
const all = files(site), big = all.filter((f) => statSync(join(site, f)).size > MAX_BYTES);
if (all.length > MAX_FILES || big.length) throw new Error(`Too much for Cloudflare: ${all.length} files (limit ${MAX_FILES}), over 25 MiB: ${big.join(', ') || 'none'}`);
console.log(`${all.length} files, ${Math.round(all.reduce((n, f) => n + statSync(join(site, f)).size, 0) / 1e6)} MB, in ${site}`);
