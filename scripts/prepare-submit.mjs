#!/usr/bin/env node
/**
 * make.fun Pre-Flight Verification & 1-Command Submission Readiness Script
 * Target Competition: best-dungeon-crawler-game-20261226-1200 ($101.70 USDC Escrow)
 *
 * Usage:
 *   node ./scripts/verify-submission.mjs
 *   node ./scripts/prepare-submit.mjs --wallet <SOLANA_PUBKEY> [--owner <GH_OWNER> --repo <GH_REPO> --ref <REF_CODE>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SLUG = 'best-dungeon-crawler-game-20261226-1200';

const args = process.argv.slice(2);
function getArg(flag) {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : null;
}

const wallet = getArg('--wallet');
const owner = getArg('--owner');
const repo = getArg('--repo');
const refCode = getArg('--ref') || 'makefun';

if (wallet) {
  const makefunDir = path.join(ROOT, '.makefun');
  fs.mkdirSync(makefunDir, { recursive: true });
  fs.writeFileSync(
    path.join(makefunDir, 'owner.json'),
    JSON.stringify({ wallet }, null, 2) + '\n',
    'utf8'
  );
  console.log(`[ok] Wrote .makefun/owner.json for wallet ${wallet}`);
}

if (owner && repo) {
  const readmePath = path.join(ROOT, 'README.md');
  let md = fs.readFileSync(readmePath, 'utf8');
  md = md
    .replace(/https:\/\/make\.fun\/badge\/best-dungeon-crawler-game-20261226-1200\/[^/]+\/[^/]+\/rank\.svg/g, `https://make.fun/badge/${SLUG}/${owner}/${repo}/rank.svg`)
    .replace(/https:\/\/make\.fun\/badge\/best-dungeon-crawler-game-20261226-1200\/[^/]+\/[^/]+\/reward\.svg/g, `https://make.fun/badge/${SLUG}/${owner}/${repo}/reward.svg`)
    .replace(/https:\/\/make\.fun\/r\/[A-Za-z0-9_-]+/g, `https://make.fun/r/${refCode}`);
  fs.writeFileSync(readmePath, md, 'utf8');
  console.log(`[ok] Updated README.md live make.fun badges for ${owner}/${repo}`);
}

// Verify all required make.fun deliverables locally
const checks = [];
const licenseTxt = fs.existsSync(path.join(ROOT, 'LICENSE'))
  ? fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8')
  : '';
checks.push({
  check: 'license_osi',
  pass: licenseTxt.includes('SPDX-License-Identifier: MIT'),
});

const indexExists = fs.existsSync(path.join(ROOT, 'index.html'));
checks.push({
  check: 'root_index_html',
  pass: indexExists,
});

const readmeTxt = fs.existsSync(path.join(ROOT, 'README.md'))
  ? fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8')
  : '';
checks.push({
  check: 'repo_readme_badges',
  pass:
    readmeTxt.includes(`https://make.fun/badge/${SLUG}.svg`) &&
    readmeTxt.includes(`/rank.svg`) &&
    readmeTxt.includes(`/reward.svg`) &&
    readmeTxt.includes(`https://make.fun/bounty/${SLUG}`),
});

// Scan for accidental secrets in tracked files
let secretLeak = false;
function scanSecrets(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'dist') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) scanSecrets(p);
    else {
      const content = fs.readFileSync(p, 'utf8');
      if (/af_[A-Za-z]{64}|sk-[A-Za-z0-9]{32,}|ghp_[A-Za-z0-9]{30,}/.test(content)) {
        secretLeak = true;
      }
    }
  }
}
scanSecrets(ROOT);
checks.push({ check: 'no_committed_secrets', pass: !secretLeak });

const allPassed = checks.every((c) => c.pass);
console.log(JSON.stringify({ competition: SLUG, ok: allPassed, checks }, null, 2));
if (!allPassed) process.exit(1);
