import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  COMMENT_SIGNATURE,
  buildBadgeUrl,
  evaluateScan,
  formatMarkdownReport,
  parseConfig,
  upsertPrComment,
  writeGithubOutputs,
} from '../src/lib.mjs';

const SAMPLE_SCAN = {
  ok: true,
  scannedUrl: 'https://staging.example.com/',
  scannedHost: 'staging.example.com',
  httpStatus: 200,
  bundlesScanned: 2,
  score: 84,
  supabaseDetected: true,
  checks: [
    { id: 'secrets', category: 'SECURITY', label: 'Client HTML & JS Bundle Secret Scan', status: 'pass', weight: 20, detail: 'No exposed secrets.' },
    { id: 'headers', category: 'SECURITY', label: 'HTTP Security Headers', status: 'warn', weight: 14, detail: 'CSP: Missing.' },
    { id: 'supabase', category: 'VIBE-CODE / RLS', label: 'Supabase Backend Exposure Check', status: 'warn', weight: 12, detail: 'Detected public Supabase endpoint.' },
  ],
  fixPrompt: 'Fix CSP header and verify Supabase RLS.',
};

test('parseConfig reads GitHub Action INPUT_* variables and CLI flags', () => {
  const fromEnv = parseConfig([], {
    INPUT_URL: 'staging.example.com',
    'INPUT_MIN-SCORE': '80',
    'INPUT_FAIL-ON-SECRETS': 'false',
    'INPUT_FAIL-ON-FAIL': 'true',
    'INPUT_COMMENT-PR': 'false',
    GITHUB_ACTIONS: 'true',
  });
  assert.equal(fromEnv.url, 'https://staging.example.com');
  assert.equal(fromEnv.minScore, 80);
  assert.equal(fromEnv.failOnSecrets, false);
  assert.equal(fromEnv.failOnFail, true);
  assert.equal(fromEnv.commentPr, false);
  assert.equal(fromEnv.isGithubActions, true);

  const fromCli = parseConfig(['https://app.example.com', '--min-score', '90', '--json'], {});
  assert.equal(fromCli.url, 'https://app.example.com');
  assert.equal(fromCli.minScore, 90);
  assert.equal(fromCli.json, true);
});

test('evaluateScan enforces min-score, fail-on-secrets, and fail-on-fail', () => {
  const passEval = evaluateScan(SAMPLE_SCAN, { minScore: 70, failOnSecrets: true, failOnFail: false });
  assert.equal(passEval.passed, true);
  assert.equal(passEval.score, 84);
  assert.equal(passEval.secretCount, 0);
  assert.equal(passEval.badgeUrl, buildBadgeUrl('staging.example.com', 84));

  const lowScoreEval = evaluateScan(SAMPLE_SCAN, { minScore: 90, failOnSecrets: true, failOnFail: false });
  assert.equal(lowScoreEval.passed, false);
  assert.equal(lowScoreEval.reasons.length, 1);

  const secretFailScan = {
    ...SAMPLE_SCAN,
    score: 80,
    checks: [
      { id: 'secrets', category: 'SECURITY', label: 'Client HTML & JS Bundle Secret Scan', status: 'fail', weight: 20, detail: 'Detected Stripe live key.' },
    ],
  };
  const secretEval = evaluateScan(secretFailScan, { minScore: 70, failOnSecrets: true, failOnFail: false });
  assert.equal(secretEval.passed, false);
  assert.equal(secretEval.secretCount, 1);
  assert.match(secretEval.reasons[0], /Exposed API key/i);
});

test('formatMarkdownReport includes badge, table, fix prompt, and signature', () => {
  const cfg = { minScore: 70 };
  const ev = evaluateScan(SAMPLE_SCAN, { minScore: 70, failOnSecrets: true, failOnFail: false });
  const md = formatMarkdownReport(SAMPLE_SCAN, ev, cfg);
  assert.match(md, /Passed \(84\/100, min 70\)/);
  assert.match(md, /qatape\.com\/api\/badge\.svg/);
  assert.match(md, /Client HTML & JS Bundle Secret Scan/);
  assert.match(md, /Fix CSP header and verify Supabase RLS/);
  assert.ok(md.includes(COMMENT_SIGNATURE));
});

test('writeGithubOutputs encodes single-line and multiline values safely', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qatape-out-'));
  const outPath = join(dir, 'github_output');
  try {
    writeGithubOutputs({ score: '84', 'fix-prompt': 'Line 1\nLine 2' }, outPath);
    const written = readFileSync(outPath, 'utf8');
    assert.match(written, /^score=84\n/m);
    assert.match(written, /fix-prompt<<QATAPE_EOF_[0-9a-f]+\nLine 1\nLine 2\nQATAPE_EOF_[0-9a-f]+\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('upsertPrComment creates a new comment when none exists and patches an existing one', async () => {
  const calls = [];
  const createFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET' });
    if (!init.method || init.method === 'GET') {
      return { ok: true, status: 200, json: async () => [] };
    }
    return { ok: true, status: 201, json: async () => ({ id: 42 }) };
  };
  const created = await upsertPrComment({
    token: 'test-token',
    repo: 'qatape/pre-launch-check',
    prNumber: 7,
    body: `Hello\n${COMMENT_SIGNATURE}`,
    fetchImpl: createFetch,
  });
  assert.equal(created.posted, true);
  assert.equal(created.updated, false);
  assert.equal(calls[1].method, 'POST');

  const patchCalls = [];
  const patchFetch = async (url, init = {}) => {
    patchCalls.push({ url, method: init.method || 'GET' });
    if (!init.method || init.method === 'GET') {
      return { ok: true, status: 200, json: async () => [{ id: 99, body: `Old\n${COMMENT_SIGNATURE}` }] };
    }
    return { ok: true, status: 200, json: async () => ({ id: 99 }) };
  };
  const updated = await upsertPrComment({
    token: 'test-token',
    repo: 'qatape/pre-launch-check',
    prNumber: 7,
    body: `Updated\n${COMMENT_SIGNATURE}`,
    fetchImpl: patchFetch,
  });
  assert.equal(updated.posted, true);
  assert.equal(updated.updated, true);
  assert.equal(patchCalls[1].method, 'PATCH');
  assert.match(patchCalls[1].url, /\/issues\/comments\/99$/);
});
