#!/usr/bin/env node
// Counts how many times Project Colony has been downloaded and writes downloads.json
// at the repo root as {"downloads": N, "updated": "<ISO time>"}.
//
//   node tools/count-downloads.mjs      (from the repo root; GITHUB_TOKEN is used if set)
//
// Run every 6 hours by .github/workflows/download-count.yml, which commits downloads.json
// only when N changes. The page reads downloads.json from its own site, so visitors'
// browsers never call GitHub.
//
// THE COUNTING RULE: count game downloads, not in-game updates.
//
//   downloads = sum over every release of the download counts of all assets
//               whose name does NOT end in .sha256
//             - sum over every .sha256 asset of max(0, count - 1)
//
// Why: the in-game updater fetches one .sha256 file for each update it installs (then the
// game file itself), and the release workflow's "Verify published release" step fetches
// each .sha256 once per release. So for each .sha256 asset, one fetch is the release check
// and every fetch after that is an in-game update, whose game-file download is taken back
// out of the total. The result is clamped at 0.
//
// "updated" is the time the count last changed: when N is unchanged the file is left as it
// is, so the workflow has nothing to commit.
//
// Exits 1 (and writes nothing) if the GitHub API call fails or returns no releases.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'downloads.json');
const REPO = 'Owen-Silva/project-colony';

async function releases() {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'project-colony-site-download-count' };
  const tok = process.env.GITHUB_TOKEN;
  if (tok) headers.Authorization = 'Bearer ' + tok;
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const url = 'https://api.github.com/repos/' + REPO + '/releases?per_page=100&page=' + page;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error('GitHub API ' + res.status + ' ' + res.statusText + ' for ' + url);
    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error('GitHub API returned something other than a list');
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

function count(rels) {
  let files = 0;
  let shaFetches = 0;
  let updates = 0;
  const rows = [];
  for (const r of rels) {
    let rFiles = 0, rSha = 0, rUpd = 0;
    for (const a of r.assets || []) {
      const n = Number(a.download_count) || 0;
      if (/\.sha256$/i.test(a.name)) { rSha += n; rUpd += Math.max(0, n - 1); }
      else rFiles += n;
    }
    files += rFiles; shaFetches += rSha; updates += rUpd;
    rows.push({ tag: r.tag_name, files: rFiles, sha256: rSha, updates: rUpd });
  }
  return { downloads: Math.max(0, files - updates), files, shaFetches, updates, rows };
}

const rels = await releases().catch((e) => { console.error('count-downloads: ' + e.message); process.exit(1); });
if (!rels.length) { console.error('count-downloads: no releases returned; leaving downloads.json alone'); process.exit(1); }

const c = count(rels);
console.log('release        game files  .sha256 fetches  in-game updates');
for (const r of c.rows) console.log(String(r.tag).padEnd(15) + String(r.files).padStart(10) + String(r.sha256).padStart(17) + String(r.updates).padStart(17));
console.log('total          ' + String(c.files).padStart(10) + String(c.shaFetches).padStart(17) + String(c.updates).padStart(17));
console.log('downloads = ' + c.files + ' game-file downloads - ' + c.updates + ' in-game updates = ' + c.downloads);

let prev = null;
try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* first run, or unreadable: rewrite */ }
if (prev && prev.downloads === c.downloads && typeof prev.updated === 'string') {
  console.log('unchanged (' + c.downloads + '); downloads.json left as it is');
} else {
  fs.writeFileSync(OUT, JSON.stringify({ downloads: c.downloads, updated: new Date().toISOString() }) + '\n');
  console.log('wrote downloads.json: ' + c.downloads + (prev ? ' (was ' + prev.downloads + ')' : ''));
}
