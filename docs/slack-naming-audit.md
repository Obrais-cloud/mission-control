# Slack Channel Naming Audit

A persistent weekly check that audits whether Slack channels follow the
100 Sutton Studios naming convention. It ships as two parts:

- A pure, unit-tested audit library (`src/lib/slack-naming-audit.ts`).
- A weekly Mission Control cron job that has an agent enumerate the workspace's
  Slack channels and post a report of non-compliant names with suggested renames.

## Naming scheme

Compliant channels start with exactly one of these fixed prefixes:

| Prefix   | Purpose |
|----------|---------|
| `book-`  | Each shoot/booking. Canonical format: `book-YYYY-MMDD-studio-client` (e.g. `book-2025-0506-studioa-target`) |
| `ops-`   | Internal operations (maintenance, etc.) |
| `os-`    | Sutton OS / product / dev |
| `mkt-`   | Marketing & content |
| `brand-` | Brand, web, guidelines |
| `team-`  | Internal / general |

A channel that starts with `book-` but does **not** match
`book-YYYY-MMDD-studio-client` is flagged as a `booking-format` issue.

Legacy/inconsistent prefixes that are flagged and migrated:
`sutton-`, `100sutton-`, `100-sutton-`, `100-sutton-studios-`, and bare
date-first booking channels such as
`05-06-9am-6pm-studio-a-target-lindsay-carter`.

Example migrations:

- `sutton-maintenance` → `ops-maintenance`
- `marketing-content-sutton-studios` → `mkt-content`
- `100-sutton-studios-website` → `brand-website`
- `05-06-9am-6pm-studio-a-target-lindsay-carter` → `book-YYYY-0506-...`
  (year unknown from the name, so a `YYYY` placeholder is used)

## The weekly cron

The cron runs every Monday at 09:00 (`0 9 * * 1`) by default. Because Mission
Control has no direct Slack token, the job is an **agent-prompt** job: its agent
enumerates channels through the OpenClaw Slack gateway, evaluates each name
against the scheme above, and posts a short report through the job's `delivery`
config. The report is a one-line summary (`X/Y channels compliant`) followed by
a bulleted list of non-compliant channels, each with a suggested rename.

### Register it

With Mission Control running and your API key exported:

```bash
export MC_API_KEY=<your-api-key>          # required
export MC_URL=http://127.0.0.1:3000       # optional (this is the default)

node scripts/register-slack-naming-audit-cron.cjs --channel <slack-channel>
```

Flags:

- `--schedule <cron>` — override the schedule (default `0 9 * * 1`)
- `--channel <name>` — Slack channel to deliver the report to
- `--model <id>` — model id for the agent turn (optional)
- `--dry-run` — print the request body instead of POSTing
- `--help` — usage

Preview the exact payload without registering:

```bash
node scripts/register-slack-naming-audit-cron.cjs --channel general --dry-run
```

The registered job appears in the Cron panel and can be toggled, triggered, or
removed there like any other cron job.

## Using the library programmatically

The audit logic is pure (no I/O, no Slack calls) and fully unit-tested:

```ts
import {
  auditChannelName,
  auditChannelNames,
  formatAuditReport,
} from '@/lib/slack-naming-audit'

auditChannelName('sutton-maintenance')
// {
//   name: 'sutton-maintenance',
//   compliant: false,
//   matchedPrefix: null,
//   issues: ['legacy-prefix: ...'],
//   suggestion: 'ops-maintenance',
// }

const report = auditChannelNames(['ops-maintenance', 'sutton-maintenance'])
console.log(formatAuditReport(report))
// *Slack channel naming audit:* 1/2 channels compliant
// ...
```

Other exports:

- `CHANNEL_PREFIXES` / `LEGACY_PREFIXES` — the prefix definitions.
- `BOOKING_FORMAT_REGEX` — the canonical booking-format check.
- `SLACK_NAMING_AUDIT_PROMPT` — the self-contained agent prompt used by the cron.
- `buildSlackNamingAuditCronPayload(opts)` — builds the `POST /api/cron` body.

## Limitation

Mission Control does not hold a Slack API token. The cron cannot call Slack
directly; instead its agent reaches Slack through the OpenClaw gateway and posts
the report via the job's `delivery` config. Automatic renaming is intentionally
out of scope — the audit only reports and suggests.
