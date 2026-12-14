# QATape Pre-Launch Check

[![CI](https://github.com/qatape/pre-launch-check/actions/workflows/ci.yml/badge.svg)](https://github.com/qatape/pre-launch-check/actions/workflows/ci.yml)
[![QATape Pre-Launch](https://qatape.com/api/badge.svg?host=qatape.com&mode=verified)](https://qatape.com/tools/pre-launch-scanner)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)

Zero-dependency GitHub Action and CLI that runs an 8-point pre-launch security, secret-leak, Supabase RLS, mobile viewport, and SEO metadata gate on any staging, preview, or production URL — with PR comment summaries, step-summary tables, dynamic score badges, and copy-paste fix prompts.

Built by **[QATape](https://qatape.com)** — recorded desktop & mobile QA testing with zero-false-positive release proof.

## What It Checks

1. **Client HTML & JS Bundle Secret Scan** — Detects leaked Stripe live keys (`sk_live_`), Supabase `service_role` JWTs, OpenAI/Anthropic keys, AWS access keys, and private keys across HTML and same-origin JS bundles.
2. **HTTPS & HTTP Delivery** — Confirms HTTPS delivery and healthy 2xx/3xx status codes.
3. **HTTP Security Headers** — Checks `Strict-Transport-Security` (HSTS), `Content-Security-Policy` (CSP), `X-Content-Type-Options: nosniff`, and clickjacking protection (`X-Frame-Options` / `frame-ancestors`).
4. **Supabase Backend Exposure Check** — Flags public `*.supabase.co` project endpoints so teams verify Row-Level Security (RLS) before launch.
5. **Localhost URL & Source-Map Leak Check** — Catches hardcoded `localhost` / `127.0.0.1` references and exposed production `sourceMappingURL` directives.
6. **Mobile `390×844` Viewport Meta** — Verifies responsive `width=device-width` viewport configuration.
7. **Production Crawl & Indexability Guard** — Flags accidental `noindex` directives or `robots.txt` `Disallow: /` rules before going live.
8. **Title, Meta Description, Canonical & `og:image`** — Confirms core SEO and social share tags are present.

## Quick Start (GitHub Actions)

Add this workflow to `.github/workflows/pre-launch-check.yml`:

```yaml
name: Pre-Launch Check

on:
  pull_request:
  workflow_dispatch:

permissions:
  contents: read
  pull-requests: write

jobs:
  qatape-scan:
    runs-on: ubuntu-latest
    steps:
      - name: Run QATape Pre-Launch Check
        uses: qatape/pre-launch-check@v1
        with:
          url: https://staging.yourapp.com
          min-score: '75'
          fail-on-secrets: 'true'
          comment-pr: 'true'
```

### Gate Vercel / Netlify / Cloudflare Preview Deployments

```yaml
- name: Run QATape Pre-Launch Check on Preview URL
  uses: qatape/pre-launch-check@v1
  with:
    url: ${{ steps.deploy.outputs.preview-url }}
    min-score: '70'
    fail-on-secrets: 'true'
```

## Quick Start (Terminal CLI)

Run directly from any terminal with Node 20+ (no install required):

```bash
npx github:qatape/pre-launch-check https://staging.yourapp.com --min-score 75
```

Print machine-readable JSON:

```bash
npx github:qatape/pre-launch-check https://staging.yourapp.com --json
```

## Inputs

| Input | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `url` | Yes | — | Public HTTPS staging, preview, or production URL to scan. |
| `min-score` | No | `70` | Minimum passing score (`0`–`100`). |
| `fail-on-secrets` | No | `true` | Fail immediately if exposed API keys or service-role JWTs are found in client assets. |
| `fail-on-fail` | No | `false` | Fail if any single check returns `fail`, even when overall score meets `min-score`. |
| `comment-pr` | No | `true` | Post or update a single markdown report comment on pull requests (requires `pull-requests: write`). |
| `github-token` | No | `${{ github.token }}` | Token used to post PR comments. |
| `api-endpoint` | No | `https://qatape.com/api/scan` | QATape scanner endpoint. |
| `timeout-ms` | No | `20000` | HTTP request timeout in milliseconds (`3000`–`60000`). |

## Outputs

| Output | Description |
| :--- | :--- |
| `score` | Overall pre-launch score (`0`–`100`). |
| `passed` | `'true'` or `'false'` based on configured gate thresholds. |
| `secret-count` | `'1'` if exposed client secrets were detected, otherwise `'0'`. |
| `supabase-detected` | `'true'` if a public `*.supabase.co` URL was found in client bundles. |
| `badge-url` | Dynamic QATape SVG score badge URL (`https://qatape.com/api/badge.svg?...`). |
| `fix-prompt` | Copy-paste remediation prompt for Claude Code, Cursor, or Codex. |
| `report-json` | Full JSON response from the QATape scanner. |

## Dynamic README Badge

Add a live pre-launch score badge to your project README:

```markdown
[![QATape Pre-Launch Score](https://qatape.com/api/badge.svg?host=yourapp.com&score=92)](https://qatape.com/tools/pre-launch-scanner)
```

## Free Browser Tools & Full Recorded QA

- **Interactive Web Scanner:** [qatape.com/tools/pre-launch-scanner](https://qatape.com/tools/pre-launch-scanner)
- **Supabase RLS Auditor:** [qatape.com/tools/supabase-rls-auditor](https://qatape.com/tools/supabase-rls-auditor)
- **Stripe Webhook Tester:** [qatape.com/tools/stripe-webhook-tester](https://qatape.com/tools/stripe-webhook-tester)
- **App Store Rejection Pre-Flight Checker:** [qatape.com/tools/app-store-rejection-checker](https://qatape.com/tools/app-store-rejection-checker)
- **Need real-browser video release proof before launch?** [qatape.com](https://qatape.com) delivers human-verified desktop (`1440px`) + mobile (`390px` / iOS) recorded QA & security tapes with console/network traces in 24 hours.

## License

MIT © [QATape](https://qatape.com)
