#!/usr/bin/env node
// Live checks for https://projectcolony.atlasstudio.software against the built files in this repo.
//   node tools/check-live.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://projectcolony.atlasstudio.software/';
const EXPECT = { webm: 'video/webm', mp4: 'video/mp4', jpg: 'image/jpeg', png: 'image/png', woff2: 'font/woff2', css: 'text/css', html: 'text/html' };
let bad = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) bad++; };

// 1. Page: 200 and identical to the built index.html.
const r = await fetch(BASE, { cache: 'no-store' });
const body = await r.text();
const local = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
ok(r.status === 200, `GET / -> ${r.status} ${r.headers.get('content-type')}`);
ok(body === local, `live HTML matches built index.html (${body.length} vs ${local.length} chars)`);

// 2. Every referenced file.
const css = fs.readFileSync(path.join(ROOT, 'orbit.css'), 'utf8').replace(/\r\n/g, '\n');
const liveCss = await (await fetch(BASE + 'orbit.css', { cache: 'no-store' })).text();
ok(liveCss === css, `live orbit.css matches built orbit.css (${liveCss.length} vs ${css.length} chars)`);
const refs = new Set(['orbit.css']);
for (const m of (local + css).matchAll(/assets\/[A-Za-z0-9_\-./]+/g)) refs.add(m[0]);
for (const m of local.matchAll(/href="([A-Za-z0-9][A-Za-z0-9_.-]*\.(?:png|ico|svg))"/g)) refs.add(m[1]);
const counts = {};
for (const ref of [...refs].sort()) {
  const res = await fetch(BASE + ref, { method: 'HEAD' });
  const ext = ref.split('.').pop();
  const ct = (res.headers.get('content-type') || '').split(';')[0];
  const size = Number(res.headers.get('content-length'));
  const localSize = fs.statSync(path.join(ROOT, ref)).size;
  const compressed = !!res.headers.get('content-encoding'); // gzip length != file length
  const good = res.status === 200 && ct === EXPECT[ext] && (compressed || !size || size === localSize);
  counts[res.status] = (counts[res.status] || 0) + 1;
  if (!good) ok(false, `${ref} -> ${res.status} ${ct} len=${size} local=${localSize}`);
}
ok(bad === 0 || !Object.keys(counts).some((s) => s !== '200'), `${refs.size} referenced files: status counts ${JSON.stringify(counts)}`);

// 3. Range request on the hero video.
for (const v of ['assets/clips/home-from_orbit.webm', 'assets/clips/home-from_orbit.mp4']) {
  const rr = await fetch(BASE + v, { headers: { Range: 'bytes=0-1023' } });
  const buf = await rr.arrayBuffer();
  ok(rr.status === 206 && buf.byteLength === 1024, `Range ${v} -> ${rr.status} ${rr.headers.get('content-range')}`);
}

// 4. http -> https.
const h = await fetch(BASE.replace('https:', 'http:'), { redirect: 'manual' });
ok(h.status >= 301 && h.status <= 308 && (h.headers.get('location') || '').startsWith('https://'), `http:// -> ${h.status} ${h.headers.get('location')}`);

// 5. Missing favicon.ico fallback is not required, just reported.
const fi = await fetch(BASE + 'favicon.ico', { method: 'HEAD' });
console.log(`INFO /favicon.ico -> ${fi.status} (page declares PNG icons)`);

console.log(bad ? `LIVE CHECK FAILED (${bad})` : 'LIVE CHECK OK');
process.exit(bad ? 1 : 0);
