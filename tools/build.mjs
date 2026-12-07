#!/usr/bin/env node
// Rebuilds the GitHub Pages site for Project Colony from the "Orbit" page source.
//
//   node tools/build.mjs            (from the repo root)
//
// Copies index.html + orbit.css from the page source, rewrites ../../assets/ to assets/,
// copies ONLY the assets the page references, then runs safety checks.
// Fails (exit 1) if a referenced asset is missing or a check trips.
//
// Override sources with env vars:
//   PC_PAGE_DIR   default C:/Users/owens/project-colony-wt/site-orbit/site/explore/orbit
//   PC_ASSETS_DIR default C:/Users/owens/project-colony-site/assets   (master asset copy)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_DIR = process.env.PC_PAGE_DIR || 'C:/Users/owens/project-colony-wt/site-orbit/site/explore/orbit';
const ASSETS_DIR = process.env.PC_ASSETS_DIR || 'C:/Users/owens/project-colony-site/assets';
const DOMAIN = 'projectcolony.atlasstudio.software';
const PAGE_FILES = ['index.html', 'orbit.css'];

const errors = [];
const fail = (msg) => errors.push(msg);
const die = () => {
  if (errors.length) {
    console.error('BUILD FAILED:\n  - ' + errors.join('\n  - '));
    process.exit(1);
  }
};

// 1. Read page sources.
const src = {};
for (const f of PAGE_FILES) {
  const p = path.join(PAGE_DIR, f);
  if (!fs.existsSync(p)) fail(`page file missing: ${p}`);
  else src[f] = fs.readFileSync(p, 'utf8');
}
die();

// 2. Find every local reference. Asset refs look like ../../assets/<path>.
const ASSET_RE = /(?:\.\.\/)+assets\/([A-Za-z0-9_\-./]+)/g;
const refs = new Set();
for (const f of PAGE_FILES) {
  for (const m of src[f].matchAll(ASSET_RE)) refs.add(m[1]);
}

// Any other relative src/href/poster/url() that is not an asset, an anchor or orbit.css is unexpected.
const pageRefs = new Set();
const ATTR_RE =/\b(?:src|data-src|href|poster)\s*=\s*"([^"]*)"|url\(\s*["']?([^"')]+)["']?\s*\)/g;
for (const f of PAGE_FILES) {
  for (const m of src[f].matchAll(ATTR_RE)) {
    const v = (m[1] ?? m[2] ?? '').trim();
    if (!v || v.startsWith('#') || v.startsWith('data:') || v.startsWith('mailto:')) continue;
    if (/^https?:\/\//i.test(v)) continue; // checked separately below
    if (v === 'orbit.css') continue;
    if (/^(?:\.\.\/)+assets\//.test(v)) continue;
    // Bare file next to the page (e.g. favicon-32.png): copied from the page folder.
    if (/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(v) && !v.startsWith('_')) {
      const p = path.join(PAGE_DIR, v);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) pageRefs.add(v);
      else fail(`${f}: missing page file "${v}" (${p})`);
      continue;
    }
    fail(`${f}: unexpected relative reference "${v}" (add handling to build.mjs)`);
  }
}
// Page scripts load files next to the page by bare name (e.g. orbit-hero.js -> 'orbit-sky.png').
// Scan every copied .js for quoted bare image/data names; each must exist in the page folder.
const LOADED_RE = /["'`]([A-Za-z0-9][A-Za-z0-9_.-]*\.(?:png|jpe?g|webp|gif|avif|svg|ico|json|txt|bin|wasm|glb|gltf|ktx2|mp3|ogg|wav|mp4|webm))["'`]/gi;
for (const js of [...pageRefs].filter((f) => /\.js$/i.test(f))) {
  const t = fs.readFileSync(path.join(PAGE_DIR, js), 'utf8');
  for (const m of t.matchAll(LOADED_RE)) {
    const v = m[1];
    const p = path.join(PAGE_DIR, v);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) pageRefs.add(v);
    else fail(`${js}: missing page file "${v}" (${p})`);
  }
}
// Every referenced asset must exist before we touch the old output.
for (const rel of refs) {
  if (rel.includes('..')) { fail(`suspicious asset path: ${rel}`); continue; }
  const from = path.join(ASSETS_DIR, rel);
  if (!fs.existsSync(from) || !fs.statSync(from).isFile()) fail(`missing asset: ${from}`);
}
die();

// 3. Clean previous output (only what this script owns).
for (const f of PAGE_FILES) fs.rmSync(path.join(ROOT, f), { force: true });
// Remove page-folder extras from the previous build (tracked in .page-files).
const LIST = path.join(ROOT, 'tools', '.page-files');
if (fs.existsSync(LIST)) for (const f of fs.readFileSync(LIST, 'utf8').split('\n').filter(Boolean)) fs.rmSync(path.join(ROOT, f), { force: true });
for (const f of pageRefs) fs.copyFileSync(path.join(PAGE_DIR, f), path.join(ROOT, f));
fs.writeFileSync(LIST, [...pageRefs].sort().join('\n') + '\n');
fs.rmSync(path.join(ROOT, 'assets'), { recursive: true, force: true });

// 4. Write rewritten page files.
for (const f of PAGE_FILES) {
  const out = src[f].replace(/(?:\.\.\/)+assets\//g, 'assets/');
  fs.writeFileSync(path.join(ROOT, f), out);
}

// 5. Copy referenced assets.
for (const rel of [...refs].sort()) {
  const from = path.join(ASSETS_DIR, rel);
  const to = path.join(ROOT, 'assets', rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}
die();

// 6. Static files Pages needs.
fs.writeFileSync(path.join(ROOT, 'CNAME'), DOMAIN + '\n');
fs.writeFileSync(path.join(ROOT, '.nojekyll'), '');

// 7. Checks over every text file in the published tree.
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  if (d.name === '.git' || d.name === 'node_modules') return [];
  const p = path.join(dir, d.name);
  return d.isDirectory() ? walk(p) : [p];
});
const all = walk(ROOT);
const TEXT_EXT = /\.(html|css|js|mjs|sh|md|json|txt)$|[\\/](CNAME|\.nojekyll)$/i;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const SECRET_RE = /(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|xox[abpr]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{20,}|api[_-]?key\s*[:=]\s*["'][^"']{12,})/i;
const LOCAL_RE = /localhost|127\.0\.0\.1|0\.0\.0\.0|file:\/\//i;
for (const p of all) {
  if (!TEXT_EXT.test(p)) continue;
  const rel = path.relative(ROOT, p).replace(/\\/g, '/');
  const t = fs.readFileSync(p, 'utf8');
  for (const m of t.matchAll(EMAIL_RE)) fail(`${rel}: email address found: ${m[0]}`);
  if (SECRET_RE.test(t)) fail(`${rel}: looks like a secret`);
  // The build script itself names localhost in this check; skip it for the local-host test.
  if (!rel.startsWith('tools/') && LOCAL_RE.test(t)) fail(`${rel}: references localhost / local files`);
}

// External loads: anything the page would fetch from another site (links <a href> are fine).
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'orbit.css'), 'utf8');
const loadRes = [
  /<(?:script|img|source|video|audio|iframe|embed|track|input)\b[^>]*\s(?:src|data-src|poster|srcset)\s*=\s*"\s*(?:https?:)?\/\//gi,
  /<link\b(?![^>]*\brel\s*=\s*"(?:canonical|alternate|me|author)")[^>]*href\s*=\s*"\s*(?:https?:)?\/\//gi,
  /<object\b[^>]*data\s*=\s*"\s*(?:https?:)?\/\//gi,
  /\bfetch\(\s*["'`](?:https?:)?\/\//gi,
  /import\s*\(\s*["'`](?:https?:)?\/\//gi,
];
for (const re of loadRes) for (const m of html.matchAll(re)) fail(`index.html: external load: ${m[0].slice(0, 120)}`);
for (const m of css.matchAll(/url\(\s*["']?(?:https?:)?\/\/[^)]*\)|@import\s+[^;]*/gi)) fail(`orbit.css: external load: ${m[0].slice(0, 120)}`);
die();

// 8. Report.
const published = all.filter((p) => !/^tools[\\/]/.test(path.relative(ROOT, p)) && !/README\.md$/.test(p));
const total = published.reduce((s, p) => s + fs.statSync(p).size, 0);
console.log(`page source:   ${PAGE_DIR}`);
console.log(`assets source: ${ASSETS_DIR}`);
console.log(`assets copied: ${refs.size}`);
console.log(`files served:  ${published.length}`);
console.log(`total size:    ${(total / 1048576).toFixed(2)} MB (${total} bytes)`);
console.log('checks:        no emails, no secrets, no localhost, no external loads');
console.log('BUILD OK');
