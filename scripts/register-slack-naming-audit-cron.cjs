#!/usr/bin/env node
/*
 Register the weekly Slack channel naming-audit cron job with a running
 Mission Control instance (POST /api/cron, action=add).

 Zero dependencies — uses global fetch (Node >= 22).

 The prompt text below is kept identical to SLACK_NAMING_AUDIT_PROMPT in
 src/lib/slack-naming-audit.ts. It is inlined here so this .cjs stays
 dependency-free and does not need to import TypeScript.

 Usage:
   node scripts/register-slack-naming-audit-cron.cjs [options]

 Options:
   --schedule <cron>   Cron expression (default: "0 9 * * 1" = Mon 09:00)
   --channel  <name>   Slack channel to deliver the report to (delivery.channel)
   --model    <id>     Model id for the agent turn (optional)
   --dry-run           Print the request body instead of POSTing
   --help              Show this help

 Environment:
   MC_URL      Base URL of Mission Control (default http://127.0.0.1:3000)
   MC_API_KEY  API key (sent as X-API-Key header)
*/

const DEFAULT_SCHEDULE = '0 9 * * 1';
const JOB_NAME = 'weekly-slack-naming-audit';

// Keep this identical to SLACK_NAMING_AUDIT_PROMPT in src/lib/slack-naming-audit.ts
const SLACK_NAMING_AUDIT_PROMPT = `You are running the weekly Slack channel naming audit for 100 Sutton Studios.

1. List all channels in the Slack workspace using whatever channel/gateway tooling you have available (e.g. the OpenClaw Slack gateway). Include archived channels only if easily available.

2. Evaluate every channel name against this naming convention. Compliant channels start with exactly one of these fixed prefixes:
   - book-   each shoot/booking. Canonical format: book-YYYY-MMDD-studio-client (e.g. book-2025-0506-studioa-target). A channel that starts with book- but does NOT match book-YYYY-MMDD-studio-client is non-compliant.
   - ops-    internal operations (maintenance, etc.)
   - os-     Sutton OS / product / dev
   - mkt-    marketing & content
   - brand-  brand, web, guidelines
   - team-   internal / general

   Legacy/inconsistent names to flag and migrate include prefixes like sutton-, 100sutton-, 100-sutton-, 100-sutton-studios-, and bare date-first booking channels like 05-06-9am-6pm-studio-a-target-lindsay-carter (which should become book-YYYY-MMDD-studio-client).

3. For each non-compliant channel, propose a corrected name using the scheme above (e.g. sutton-maintenance → ops-maintenance, marketing-content-sutton-studios → mkt-content, 100-sutton-studios-website → brand-website).

4. Post a short, readable report to the user: a one-line summary ("X/Y channels compliant") followed by a bulleted list of non-compliant channels each with its suggested rename (or the reason it can't be auto-suggested). Do not attempt to rename channels automatically — only report.`;

function parseArgs(argv) {
  const out = { flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      out.flags[key] = true;
      continue;
    }
    out.flags[key] = next;
    i += 1;
  }
  return out;
}

function printHelp() {
  console.log(`Register the weekly Slack channel naming-audit cron job.

Usage:
  node scripts/register-slack-naming-audit-cron.cjs [options]

Options:
  --schedule <cron>   Cron expression (default: "${DEFAULT_SCHEDULE}" = Mon 09:00)
  --channel  <name>   Slack channel to deliver the report to
  --model    <id>     Model id for the agent turn (optional)
  --dry-run           Print the request body instead of POSTing
  --help              Show this help

Environment:
  MC_URL      Base URL of Mission Control (default http://127.0.0.1:3000)
  MC_API_KEY  API key (sent as X-API-Key header)`);
}

function buildBody(flags) {
  const body = {
    action: 'add',
    name: JOB_NAME,
    schedule: typeof flags.schedule === 'string' ? flags.schedule : DEFAULT_SCHEDULE,
    command: SLACK_NAMING_AUDIT_PROMPT,
  };
  if (typeof flags.model === 'string' && flags.model.trim()) {
    body.model = flags.model.trim();
  }
  if (typeof flags.channel === 'string' && flags.channel.trim()) {
    body.delivery = { mode: 'dm', channel: flags.channel.trim() };
  }
  return body;
}

async function main() {
  const { flags } = parseArgs(process.argv.slice(2));

  if (flags.help) {
    printHelp();
    process.exit(0);
  }

  const body = buildBody(flags);

  if (flags['dry-run']) {
    console.log(JSON.stringify(body, null, 2));
    process.exit(0);
  }

  const baseUrl = (process.env.MC_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
  const apiKey = process.env.MC_API_KEY || '';
  if (!apiKey) {
    console.error('Error: MC_API_KEY is required (or use --dry-run).');
    process.exit(2);
  }

  const url = `${baseUrl}/api/cron`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error(`Network error POSTing to ${url}: ${err.message}`);
    process.exit(5);
  }

  const text = await res.text();
  if (!res.ok) {
    console.error(`Request failed (${res.status}): ${text}`);
    process.exit(6);
  }

  console.log(`Registered cron job "${JOB_NAME}" (schedule: ${body.schedule}).`);
  if (body.delivery) {
    console.log(`Report will be delivered to Slack channel: ${body.delivery.channel}`);
  }
  console.log(text);
}

main();
