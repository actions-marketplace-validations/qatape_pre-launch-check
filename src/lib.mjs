import { appendFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export const COMMENT_SIGNATURE = 'Powered by [QATape Pre-Launch Scanner](https://qatape.com/tools/pre-launch-scanner)';
export const DEFAULT_API_ENDPOINT = 'https://qatape.com/api/scan';
export const ACTION_USER_AGENT = 'qatape-pre-launch-check/1.0 (+https://github.com/qatape/pre-launch-check)';

function parseBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const norm = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(norm)) return true;
  if (['false', '0', 'no', 'off'].includes(norm)) return false;
  return fallback;
}

function parseIntClamped(value, fallback, min, max) {
  const n = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function parseConfig(argv = [], env = {}) {
  const cli = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      cli.json = true;
    } else if (arg === '--help' || arg === '-h') {
      cli.help = true;
    } else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        cli[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        cli[arg.slice(2)] = argv[i + 1];
        i += 1;
      } else {
        cli[arg.slice(2)] = 'true';
      }
    } else if (!cli.url) {
      cli.url = arg;
    }
  }

  const rawUrl = String(cli.url || env.INPUT_URL || '').trim();
  const url = rawUrl && !/^https?:\/\//i.test(rawUrl) ? `https://${rawUrl}` : rawUrl;
  const minScore = parseIntClamped(cli['min-score'] ?? env['INPUT_MIN-SCORE'], 70, 0, 100);
  const failOnSecrets = parseBool(cli['fail-on-secrets'] ?? env['INPUT_FAIL-ON-SECRETS'], true);
  const failOnFail = parseBool(cli['fail-on-fail'] ?? env['INPUT_FAIL-ON-FAIL'], false);
  const commentPr = parseBool(cli['comment-pr'] ?? env['INPUT_COMMENT-PR'], true);
  const githubToken = String(cli['github-token'] || env['INPUT_GITHUB-TOKEN'] || env.GITHUB_TOKEN || '').trim();
  const apiEndpoint = String(cli['api-endpoint'] || env['INPUT_API-ENDPOINT'] || DEFAULT_API_ENDPOINT).trim();
  const timeoutMs = parseIntClamped(cli['timeout-ms'] ?? env['INPUT_TIMEOUT-MS'], 20000, 3000, 60000);
  const isGithubActions = env.GITHUB_ACTIONS === 'true';

  return {
    url,
    minScore,
    failOnSecrets,
    failOnFail,
    commentPr,
    githubToken,
    apiEndpoint,
    timeoutMs,
    isGithubActions,
    json: Boolean(cli.json),
    help: Boolean(cli.help),
  };
}

export function buildBadgeUrl(host, score) {
  const safeHost = encodeURIComponent(String(host || '').trim().toLowerCase());
  const safeScore = encodeURIComponent(String(Math.round(Number(score) || 0)));
  return `https://qatape.com/api/badge.svg?host=${safeHost}&score=${safeScore}`;
}

export function evaluateScan(scan, config) {
  const checks = Array.isArray(scan?.checks) ? scan.checks : [];
  const score = Number.isFinite(Number(scan?.score)) ? Number(scan.score) : 0;
  const secretsCheck = checks.find((c) => c.id === 'secrets');
  const secretFailed = secretsCheck?.status === 'fail';
  const failedChecks = checks.filter((c) => c.status === 'fail');
  const warnChecks = checks.filter((c) => c.status === 'warn');
  const passChecks = checks.filter((c) => c.status === 'pass');

  const reasons = [];
  if (config.failOnSecrets && secretFailed) {
    reasons.push('Exposed API key or secret detected in public HTML/JS bundles');
  }
  if (score < config.minScore) {
    reasons.push(`Pre-launch score ${score}/100 is below min-score threshold (${config.minScore})`);
  }
  if (config.failOnFail && failedChecks.length > 0) {
    reasons.push(`${failedChecks.length} check(s) returned FAIL (${failedChecks.map((c) => c.id).join(', ')})`);
  }

  const badgeUrl = buildBadgeUrl(scan?.scannedHost || '', score);

  return {
    passed: reasons.length === 0,
    score,
    secretFailed,
    secretCount: secretFailed ? 1 : 0,
    failedCount: failedChecks.length,
    warnCount: warnChecks.length,
    passCount: passChecks.length,
    reasons,
    badgeUrl,
  };
}

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

function statusBadge(status) {
  if (status === 'pass') return '✅ PASS';
  if (status === 'warn') return '⚠️ WARN';
  return '❌ FAIL';
}

export function formatMarkdownReport(scan, evaluation, config) {
  const checks = Array.isArray(scan?.checks) ? scan.checks : [];
  const rows = checks.map(
    (c) => `| ${statusBadge(c.status)} | **${escapeCell(c.label)}** | ${escapeCell(c.detail)} |`,
  );

  const verdict = evaluation.passed
    ? `Passed (${evaluation.score}/100, min ${config.minScore})`
    : `Failed (${evaluation.score}/100, min ${config.minScore})`;

  const lines = [
    `## QATape Pre-Launch Check — ${verdict}`,
    '',
    `[![QATape Pre-Launch Score](${evaluation.badgeUrl})](https://qatape.com/tools/pre-launch-scanner)`,
    '',
    `- **Scanned URL:** ${scan.scannedUrl}`,
    `- **HTTP Status:** \`${scan.httpStatus}\` · **JS Bundles Scanned:** \`${scan.bundlesScanned ?? 0}\` · **Summary:** ${evaluation.passCount} pass, ${evaluation.warnCount} warn, ${evaluation.failedCount} fail`,
  ];

  if (evaluation.reasons.length > 0) {
    lines.push(`- **Gate Failures:** ${evaluation.reasons.join('; ')}`);
  }

  lines.push(
    '',
    '| Status | Check | Detail |',
    '| :--- | :--- | :--- |',
    ...rows,
  );

  if (scan.fixPrompt) {
    lines.push(
      '',
      '<details>',
      '<summary>Copy-paste remediation prompt for Claude / Cursor / Codex</summary>',
      '',
      '```text',
      String(scan.fixPrompt).trim(),
      '```',
      '',
      '</details>',
    );
  }

  lines.push(
    '',
    `${COMMENT_SIGNATURE} · Need a full recorded desktop + mobile QA & security pass? [qatape.com](https://qatape.com)`,
  );

  return lines.join('\n');
}

export function formatTerminalReport(scan, evaluation, config) {
  const checks = Array.isArray(scan?.checks) ? scan.checks : [];
  const lines = [
    `QATape Pre-Launch Check: ${scan.scannedUrl}`,
    `Score: ${evaluation.score}/100 (min-score: ${config.minScore}) · HTTP ${scan.httpStatus} · ${scan.bundlesScanned ?? 0} JS bundle(s)`,
    '',
  ];

  for (const c of checks) {
    const tag = String(c.status || 'fail').toUpperCase().padEnd(4, ' ');
    lines.push(`[${tag}] ${c.label}`);
    lines.push(`       ${c.detail}`);
  }

  lines.push('');
  if (evaluation.passed) {
    lines.push(`RESULT: PASS (${evaluation.passCount} pass, ${evaluation.warnCount} warn, ${evaluation.failedCount} fail)`);
  } else {
    lines.push(`RESULT: FAIL — ${evaluation.reasons.join('; ')}`);
  }
  lines.push(`Badge: ${evaluation.badgeUrl}`);
  return lines.join('\n');
}

export function writeGithubOutputs(outputs, outputPath) {
  if (!outputPath) return;
  const chunks = [];
  for (const [key, rawValue] of Object.entries(outputs)) {
    const value = String(rawValue ?? '');
    if (value.includes('\n') || value.includes('\r')) {
      const delimiter = `QATAPE_EOF_${randomBytes(8).toString('hex')}`;
      chunks.push(`${key}<<${delimiter}\n${value}\n${delimiter}\n`);
    } else {
      chunks.push(`${key}=${value}\n`);
    }
  }
  appendFileSync(outputPath, chunks.join(''), 'utf8');
}

export function appendStepSummary(markdown, summaryPath) {
  if (!summaryPath) return;
  appendFileSync(summaryPath, `${markdown}\n\n`, 'utf8');
}

export function readPrNumberFromEvent(eventPath) {
  if (!eventPath) return null;
  try {
    const payload = JSON.parse(readFileSync(eventPath, 'utf8'));
    const num = payload?.pull_request?.number ?? payload?.issue?.number ?? null;
    return Number.isInteger(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export async function runScanRequest(config, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const res = await fetchImpl(config.apiEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': ACTION_USER_AGENT,
      },
      body: JSON.stringify({ url: config.url }),
      signal: controller.signal,
    });

    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }

    if (!res.ok || !data?.ok) {
      const errMsg = data?.error || `Scanner API responded HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function upsertPrComment({ token, repo, prNumber, body, fetchImpl = fetch }) {
  if (!token || !repo || !prNumber) return { posted: false, reason: 'missing_context' };
  const baseHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': ACTION_USER_AGENT,
  };

  const listUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/comments?per_page=100`;
  const listRes = await fetchImpl(listUrl, { headers: baseHeaders });
  if (!listRes.ok) {
    return { posted: false, reason: `list_failed_${listRes.status}` };
  }

  const comments = await listRes.json();
  const existing = Array.isArray(comments)
    ? comments.find((c) => typeof c?.body === 'string' && c.body.includes(COMMENT_SIGNATURE))
    : null;

  if (existing?.id) {
    const patchUrl = `https://api.github.com/repos/${repo}/issues/comments/${existing.id}`;
    const patchRes = await fetchImpl(patchUrl, {
      method: 'PATCH',
      headers: baseHeaders,
      body: JSON.stringify({ body }),
    });
    return { posted: patchRes.ok, updated: true, status: patchRes.status };
  }

  const createUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/comments`;
  const createRes = await fetchImpl(createUrl, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ body }),
  });
  return { posted: createRes.ok, updated: false, status: createRes.status };
}
