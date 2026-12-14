#!/usr/bin/env node
import {
  appendStepSummary,
  evaluateScan,
  formatMarkdownReport,
  formatTerminalReport,
  parseConfig,
  readPrNumberFromEvent,
  runScanRequest,
  upsertPrComment,
  writeGithubOutputs,
} from './lib.mjs';

function printHelp() {
  console.log([
    'Usage: qatape-check <url> [options]',
    '',
    'Options:',
    '  --url <url>                Public HTTPS URL to scan',
    '  --min-score <0-100>        Minimum passing score (default: 70)',
    '  --fail-on-secrets <bool>   Fail if exposed client secrets are found (default: true)',
    '  --fail-on-fail <bool>      Fail if any individual check fails (default: false)',
    '  --api-endpoint <url>       Scanner endpoint (default: https://qatape.com/api/scan)',
    '  --timeout-ms <ms>          Request timeout in ms (default: 20000)',
    '  --json                     Print raw JSON report to stdout',
    '  -h, --help                 Show this help message',
  ].join('\n'));
}

function escapeAnnotation(text) {
  return String(text ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

async function main() {
  const config = parseConfig(process.argv.slice(2), process.env);

  if (config.help) {
    printHelp();
    process.exit(0);
  }

  if (!config.url) {
    const msg = 'Missing required input: url';
    if (config.isGithubActions) {
      console.log(`::error::${escapeAnnotation(msg)}`);
    } else {
      console.error(msg);
      printHelp();
    }
    process.exit(1);
  }

  let scan;
  try {
    scan = await runScanRequest(config);
  } catch (err) {
    const msg = `QATape Pre-Launch Check failed to run scan: ${err?.message || String(err)}`;
    if (config.isGithubActions) {
      console.log(`::error::${escapeAnnotation(msg)}`);
    } else {
      console.error(msg);
    }
    process.exit(1);
  }

  const evaluation = evaluateScan(scan, config);
  const markdown = formatMarkdownReport(scan, evaluation, config);

  if (config.json) {
    console.log(JSON.stringify({ ...scan, evaluation }, null, 2));
  } else {
    console.log(formatTerminalReport(scan, evaluation, config));
  }

  if (config.isGithubActions) {
    for (const check of scan.checks || []) {
      if (check.status === 'fail') {
        console.log(`::error title=${escapeAnnotation(check.label)}::${escapeAnnotation(check.detail)}`);
      } else if (check.status === 'warn') {
        console.log(`::warning title=${escapeAnnotation(check.label)}::${escapeAnnotation(check.detail)}`);
      }
    }

    writeGithubOutputs(
      {
        score: evaluation.score,
        passed: evaluation.passed ? 'true' : 'false',
        'secret-count': evaluation.secretCount,
        'supabase-detected': scan.supabaseDetected ? 'true' : 'false',
        'badge-url': evaluation.badgeUrl,
        'fix-prompt': scan.fixPrompt || '',
        'report-json': JSON.stringify(scan),
      },
      process.env.GITHUB_OUTPUT,
    );

    appendStepSummary(markdown, process.env.GITHUB_STEP_SUMMARY);

    if (config.commentPr) {
      const prNumber = readPrNumberFromEvent(process.env.GITHUB_EVENT_PATH);
      const repo = process.env.GITHUB_REPOSITORY || '';
      if (prNumber && repo && config.githubToken) {
        try {
          const commentResult = await upsertPrComment({
            token: config.githubToken,
            repo,
            prNumber,
            body: markdown,
          });
          if (!commentResult.posted) {
            console.log(`::warning::Could not post PR comment (${commentResult.reason || commentResult.status}). Grant pull-requests: write permission to enable PR comments.`);
          }
        } catch (err) {
          console.log(`::warning::PR comment skipped: ${escapeAnnotation(err?.message || String(err))}`);
        }
      }
    }
  }

  if (!evaluation.passed) {
    if (config.isGithubActions) {
      console.log(`::error::${escapeAnnotation(evaluation.reasons.join(' | '))}`);
    }
    process.exit(1);
  }
}

main();
