// Time a map-only build's first visit over a connection of a known speed.
//   node tools/measure-load.mjs [site folder] [--mbps 10] [--hash "#x,z,dist,az,tilt"] [--runs 3] [--shot file.png]
// Serves the folder itself and shares one speed limit between every request, so tiles fetched by web workers are slowed too.
// Prints when the opening view was complete and what it had downloaded, then the total once background loading stops.
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args.splice(i, 2)[1]; };
const mbps = +opt('mbps', 0), hash = opt('hash', ''), runs = +opt('runs', 3), shot = opt('shot', ''), root = args[0] ?? 'out/map-only';
const base = readdirSync(root).find((d) => existsSync(join(root, d, 'index.html'))), LATENCY = mbps ? 40 : 0;
if (!base) throw new Error(`No built site in ${root}. Run tools/deploy-map.sh build.`);
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let sent = [], free = 0;
/** One pipe for everyone: each chunk takes its turn and its time. */
async function pipe(res, body) {
  if (!mbps) return void res.end(body, () => sent.push([Date.now(), body.length]));
  for (let i = 0; i < body.length; i += 16384) {
    const part = body.subarray(i, i + 16384), now = performance.now(); free = Math.max(free, now) + (part.length * 8) / (mbps * 1000);
    if (free > now) await wait(free - now); if (res.destroyed) return; res.write(part); sent.push([Date.now(), part.length]);
  }
  res.end();
}
const zipped = new Map();
const server = createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (p.endsWith('/')) p += 'index.html';
  const f = join(root, p), ext = extname(f); await wait(LATENCY);
  if (!f.startsWith(normalize(root)) || !existsSync(f) || !statSync(f).isFile()) return void res.writeHead(404).end();
  const head = { 'content-type': TYPE[ext] ?? 'application/octet-stream' }; let body = readFileSync(f);
  if (/\.(html|js|css|json|svg|webmanifest)$/.test(f)) { head['content-encoding'] = 'gzip'; body = zipped.get(f) ?? zipped.set(f, gzipSync(body)).get(f); }
  res.writeHead(200, head); await pipe(res, body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/${base}/${hash}`;
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const mb = (until) => +(sent.reduce((n, [t, b]) => n + (t <= until ? b : 0), 0) / 1e6).toFixed(1);
const rows = [];
try {
  for (let i = 0; i < runs; i++) {
    sent = []; free = 0;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(() => { const m = (window.__load = { slow: 0 }); let last = performance.now(); const tick = () => { const now = performance.now(), city = window.lb?.e?.city; if (m.view) m.slow = Math.max(m.slow, now - last); last = now; if (city?.loadedOnce) m.view ??= Date.now(); requestAnimationFrame(tick); }; tick(); });
    const start = Date.now(); await page.goto(url, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__load.view, null, { timeout: 180000, polling: 100 });
    const { view } = await page.evaluate(() => window.__load); if (shot && !i) await page.screenshot({ path: shot });
    // quiet means nothing sent for two seconds and nothing waiting
    while (Date.now() - sent.at(-1)[0] < 2000 || (await page.evaluate(() => { const s = window.lb.e.city.stats(); return s.queue + s.pending; }))) await wait(250);
    const { slow } = await page.evaluate(() => window.__load);
    rows.push({ viewS: +((view - start) / 1000).toFixed(1), viewMB: mb(view), allS: +((sent.at(-1)[0] - start) / 1000).toFixed(1), allMB: mb(Infinity), longestFrameMs: Math.round(slow), errors: errors.length });
    await page.close();
  }
} finally { await browser.close(); server.close(); server.closeAllConnections(); }
console.log(`${root} ${hash || 'opening view'} at ${mbps ? mbps + ' Mbps' : 'full speed'}`); console.table(rows);
