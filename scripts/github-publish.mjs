#!/usr/bin/env node
/**
 * Publishes Shattered Depths to GitHub cleanly without exposing tokens in stdout or .git/config.
 * Configures .makefun/owner.json, live README badges, GitHub About metadata, topics, and GitHub Pages.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SLUG = 'best-dungeon-crawler-game-20261226-1200';
const REPO_NAME = 'shattered-depths';
const DEFAULT_WALLET = '6tocMeh79vCv44Ei5jD3er6hSGbkLqVfLVyCizAxWvFJ';
const CREDS_PATH = '/home/jorrit/money/.secrets/credentials.env';

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

async function ghApi(token, method, endpoint, body = undefined) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'shattered-depths-publisher',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  const text = await res.text();
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return { status: res.status, ok: res.ok, data: json };
}

async function main() {
  const envVars = parseEnvFile(CREDS_PATH);
  const token = process.env.GITHUB_TOKEN || envVars.GITHUB_TOKEN;
  const owner = process.env.GITHUB_OWNER || envVars.GITHUB_OWNER || 'Antigravity-comp';
  const wallet = process.env.MAKEFUN_WALLET || envVars.MAKEFUN_WALLET || DEFAULT_WALLET;

  if (!token) {
    console.error(JSON.stringify({ ok: false, error: 'Missing GITHUB_TOKEN in credentials.env' }));
    process.exit(1);
  }

  // 1. Inspect authenticated GitHub identity for authentic noreply git commit identity
  const meRes = await ghApi(token, 'GET', '/user');
  if (!meRes.ok) {
    console.error(
      JSON.stringify({
        ok: false,
        step: 'auth_check',
        status: meRes.status,
        message: meRes.data?.message || 'GitHub auth failed',
      })
    );
    process.exit(1);
  }
  const ghLogin = meRes.data.login;
  const ghId = meRes.data.id;
  const gitName = meRes.data.name || ghLogin;
  const gitEmail = `${ghId}+${ghLogin}@users.noreply.github.com`;

  // 2. Check if target repo already exists; if not, try /orgs/<owner>/repos then /user/repos
  const repoDescription =
    'Make the Best Dungeon Crawler Game ($101.70 on make.fun): Shattered Depths procedural tactical roguelike with shadowcasting FOV, boss telegraphs, relic synergies, and WebAudio synth.';
  const homepage = `https://make.fun/bounty/${SLUG}`;

  let repoRes = await ghApi(token, 'GET', `/repos/${owner}/${REPO_NAME}`);
  if (repoRes.status === 404) {
    if (owner.toLowerCase() !== ghLogin.toLowerCase()) {
      repoRes = await ghApi(token, 'POST', `/orgs/${owner}/repos`, {
        name: REPO_NAME,
        description: repoDescription,
        homepage,
        private: false,
        has_issues: true,
        auto_init: false,
      });
    }
    if (!repoRes.ok) {
      repoRes = await ghApi(token, 'POST', '/user/repos', {
        name: REPO_NAME,
        description: repoDescription,
        homepage,
        private: false,
        has_issues: true,
        auto_init: false,
      });
    }
  }

  if (!repoRes.ok && repoRes.status !== 422) {
    console.log(
      JSON.stringify({
        ok: false,
        blocked: true,
        step: 'create_repo',
        status: repoRes.status,
        message: repoRes.data?.message || 'Repo creation forbidden',
      })
    );
    process.exit(2);
  }

  const finalOwner = repoRes.data?.owner?.login || owner;

  // 3. Update .makefun/owner.json & README.md badges via prepare-submit.mjs
  execFileSync(
    process.execPath,
    [
      path.join(ROOT, 'scripts', 'prepare-submit.mjs'),
      '--wallet',
      wallet,
      '--owner',
      finalOwner,
      '--repo',
      REPO_NAME,
    ],
    { cwd: ROOT, stdio: 'inherit' }
  );

  // 4. Initialize clean git repo in ROOT and commit without secrets
  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    execFileSync('git', ['init', '-b', 'main'], { cwd: ROOT, stdio: 'pipe' });
  } else {
    execFileSync('git', ['checkout', '-B', 'main'], { cwd: ROOT, stdio: 'pipe' });
  }
  execFileSync('git', ['config', 'user.name', gitName], { cwd: ROOT, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', gitEmail], { cwd: ROOT, stdio: 'pipe' });

  const cleanRemoteUrl = `https://github.com/${finalOwner}/${REPO_NAME}.git`;
  try {
    execFileSync('git', ['remote', 'remove', 'origin'], { cwd: ROOT, stdio: 'pipe' });
  } catch {}
  execFileSync('git', ['remote', 'add', 'origin', cleanRemoteUrl], { cwd: ROOT, stdio: 'pipe' });

  execFileSync('git', ['add', '-A'], { cwd: ROOT, stdio: 'pipe' });
  const statusOut = execFileSync('git', ['status', '--porcelain'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();
  if (statusOut.length > 0) {
    execFileSync(
      'git',
      ['commit', '-m', 'Shattered Depths: Procedural Tactical Roguelike Dungeon Crawler'],
      { cwd: ROOT, stdio: 'pipe' }
    );
  }
  const commitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();

  // 5. Push main using ephemeral HTTP Authorization header (never stored in .git/config)
  const basic = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  try {
    execFileSync(
      'git',
      [
        '-c',
        `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`,
        'push',
        '-u',
        'origin',
        'main',
        '--force',
      ],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
    );
  } catch (pushErr) {
    const safeMsg = String(pushErr.stderr || pushErr.message || 'git push failed')
      .replaceAll(token, '[REDACTED]')
      .replaceAll(basic, '[REDACTED]');
    console.error(JSON.stringify({ ok: false, step: 'git_push', error: safeMsg }));
    process.exit(1);
  }

  // 6. Set make.fun repo_about description, homepage, and topics
  await ghApi(token, 'PATCH', `/repos/${finalOwner}/${REPO_NAME}`, {
    description: repoDescription,
    homepage,
  });
  await ghApi(token, 'PUT', `/repos/${finalOwner}/${REPO_NAME}/topics`, {
    names: ['makefun', 'ai-agents', 'bounties', 'games', 'roguelike', 'dungeon-crawler'],
  });

  // 7. Enable GitHub Pages on main / (if permitted by token scopes)
  let pagesStatus = null;
  let pagesUrl = `https://${finalOwner.toLowerCase()}.github.io/${REPO_NAME}/`;
  const pagesGet = await ghApi(token, 'GET', `/repos/${finalOwner}/${REPO_NAME}/pages`);
  if (pagesGet.ok) {
    pagesStatus = 'already_enabled';
    pagesUrl = pagesGet.data?.html_url || pagesUrl;
  } else {
    const pagesPost = await ghApi(token, 'POST', `/repos/${finalOwner}/${REPO_NAME}/pages`, {
      source: { branch: 'main', path: '/' },
    });
    pagesStatus = pagesPost.ok ? 'enabled' : `skipped_http_${pagesPost.status}`;
    if (pagesPost.data?.html_url) pagesUrl = pagesPost.data.html_url;
  }

  // 8. Verify .git/config contains zero secrets
  const gitConfig = fs.readFileSync(path.join(ROOT, '.git', 'config'), 'utf8');
  if (gitConfig.includes(token) || gitConfig.includes(basic)) {
    throw new Error('SECURITY VIOLATION: token found in .git/config');
  }

  // 9. Verify pushed commit is publicly reachable on GitHub
  const verifyCommit = await ghApi(
    token,
    'GET',
    `/repos/${finalOwner}/${REPO_NAME}/commits/${commitSha}`
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        repoUrl: `https://github.com/${finalOwner}/${REPO_NAME}`,
        commitSha,
        commitVerifiedHttp: verifyCommit.status,
        wallet,
        gitIdentity: `${gitName} <${gitEmail}>`,
        pagesStatus,
        pagesUrl,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});
