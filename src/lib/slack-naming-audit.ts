/**
 * Slack Channel Naming Audit
 *
 * Pure, dependency-free logic for auditing Slack channel names against the
 * 100 Sutton Studios naming convention. No I/O, no network — fully unit-testable.
 *
 * Naming scheme (fixed prefixes):
 *   book-   each shoot/booking. Canonical: book-YYYY-MMDD-studio-client
 *   ops-    internal operations (maintenance, etc.)
 *   os-     Sutton OS / product / dev
 *   mkt-    marketing & content
 *   brand-  brand, web, guidelines
 *   team-   internal / general
 *
 * Legacy/inconsistent prefixes are flagged and migrated to the scheme above.
 */

/** The six canonical prefixes mapped to a human description. */
export const CHANNEL_PREFIXES: Record<string, string> = {
  'book-': 'Each shoot/booking (book-YYYY-MMDD-studio-client)',
  'ops-': 'Internal operations (maintenance, etc.)',
  'os-': 'Sutton OS / product / dev',
  'mkt-': 'Marketing & content',
  'brand-': 'Brand, web, guidelines',
  'team-': 'Internal / general',
}

/** Legacy prefixes that should be flagged and migrated. */
export const LEGACY_PREFIXES: string[] = [
  '100-sutton-studios-',
  '100sutton-',
  '100-sutton-',
  'sutton-',
]

/**
 * Canonical booking-channel format: book-YYYY-MMDD-<segment>(-<segment>)*
 * e.g. book-2025-0506-studioa-target
 */
export const BOOKING_FORMAT_REGEX = /^book-\d{4}-\d{4}-[a-z0-9]+(-[a-z0-9]+)*$/

/** A date-first booking channel like `05-06-9am-6pm-studio-a-target-lindsay-carter`. */
const DATE_FIRST_BOOKING_REGEX = /^(\d{1,2})-(\d{1,2})-/

export interface AuditItem {
  name: string
  compliant: boolean
  matchedPrefix: string | null
  issues: string[]
  suggestion: string | null
}

export interface AuditReport {
  total: number
  compliantCount: number
  nonCompliantCount: number
  byPrefix: Record<string, number>
  items: AuditItem[]
  nonCompliant: AuditItem[]
}

/** The ordered list of valid prefixes (longest first is not required, they are unambiguous). */
const VALID_PREFIXES = Object.keys(CHANNEL_PREFIXES)

function matchValidPrefix(name: string): string | null {
  for (const prefix of VALID_PREFIXES) {
    if (name.startsWith(prefix)) return prefix
  }
  return null
}

function matchLegacyPrefix(name: string): string | null {
  // Longest legacy prefix first so `100-sutton-studios-` wins over `100-sutton-`.
  for (const prefix of LEGACY_PREFIXES) {
    if (name.startsWith(prefix)) return prefix
  }
  return null
}

/**
 * Map a free-text remainder to the most likely canonical prefix based on keywords.
 * Returns the prefix (with trailing dash) or null when no confident match.
 */
function inferPrefixFromKeywords(text: string): string | null {
  const t = text.toLowerCase()
  if (/(maintenance|ops|operations|facilit|repair|cleaning|supply|supplies)/.test(t)) return 'ops-'
  if (/(marketing|mkt|content|social|campaign|ads?)/.test(t)) return 'mkt-'
  if (/(brand|website|web|guidelines?|logo|design)/.test(t)) return 'brand-'
  if (/(os|product|dev|engineering|app|platform)/.test(t)) return 'os-'
  if (/(team|general|internal|staff|hr|admin)/.test(t)) return 'team-'
  return null
}

/** Words that name a prefix and are therefore redundant in a suggestion slug. */
const PREFIX_LEAD_WORDS: Record<string, string[]> = {
  'ops-': ['ops', 'operations'],
  'mkt-': ['mkt', 'marketing'],
  'brand-': ['brand'],
  'os-': ['os'],
  'team-': ['team'],
  'book-': ['book'],
}

/**
 * Strip Sutton-branding noise words (and, when a prefix is known, its redundant
 * lead words) from a remainder so we can derive a clean suggestion slug,
 * e.g. `marketing-content-sutton-studios` with prefix `mkt-` -> `content`.
 */
function cleanRemainder(remainder: string, prefix?: string | null): string {
  const noise = new Set(['sutton', 'studios', 'studio', '100', '100sutton'])
  if (prefix && PREFIX_LEAD_WORDS[prefix]) {
    for (const w of PREFIX_LEAD_WORDS[prefix]) noise.add(w)
  }
  return remainder
    .split('-')
    .filter((seg) => seg && !noise.has(seg))
    .join('-')
}

/**
 * Best-effort suggestion for a date-first booking channel such as
 * `05-06-9am-6pm-studio-a-target-lindsay-carter` -> `book-YYYY-MMDD-...`.
 * The year is unknown from the name, so a `YYYY` placeholder is used.
 */
function suggestBookingFromDateFirst(name: string): string | null {
  const m = name.match(DATE_FIRST_BOOKING_REGEX)
  if (!m) return null
  const month = m[1].padStart(2, '0')
  const day = m[2].padStart(2, '0')
  const rest = name
    .slice(m[0].length)
    .split('-')
    .filter((seg) => seg && !/^\d+(am|pm)$/.test(seg))
    .join('-')
  return `book-YYYY-${month}${day}${rest ? `-${rest}` : ''}`
}

/**
 * Audit a single channel name against the naming scheme.
 */
export function auditChannelName(name: string): AuditItem {
  const issues: string[] = []
  const validPrefix = matchValidPrefix(name)

  if (validPrefix) {
    // Book channels must additionally satisfy the booking format.
    if (validPrefix === 'book-' && !BOOKING_FORMAT_REGEX.test(name)) {
      issues.push(
        `booking-format: "${name}" starts with book- but does not match book-YYYY-MMDD-studio-client`,
      )
      return { name, compliant: false, matchedPrefix: validPrefix, issues, suggestion: null }
    }
    return { name, compliant: true, matchedPrefix: validPrefix, issues, suggestion: null }
  }

  // Not a valid prefix — figure out why and suggest a migration.
  const legacyPrefix = matchLegacyPrefix(name)
  if (legacyPrefix) {
    issues.push(`legacy-prefix: "${legacyPrefix}" should be migrated to the new scheme`)
    const rawRemainder = name.slice(legacyPrefix.length)
    const inferred = inferPrefixFromKeywords(rawRemainder) || inferPrefixFromKeywords(name)
    const remainder = cleanRemainder(rawRemainder, inferred)
    if (inferred && remainder) {
      return { name, compliant: false, matchedPrefix: null, issues, suggestion: `${inferred}${remainder}` }
    }
    return { name, compliant: false, matchedPrefix: null, issues, suggestion: null }
  }

  // Date-first booking channels (no prefix at all).
  if (DATE_FIRST_BOOKING_REGEX.test(name)) {
    issues.push('booking-format: date-first booking channel should use book-YYYY-MMDD-studio-client')
    return { name, compliant: false, matchedPrefix: null, issues, suggestion: suggestBookingFromDateFirst(name) }
  }

  // Fully unknown — try a keyword-based suggestion, else leave null.
  issues.push('unknown-prefix: does not start with a valid prefix (book-, ops-, os-, mkt-, brand-, team-)')
  const inferred = inferPrefixFromKeywords(name)
  const cleaned = cleanRemainder(name, inferred)
  if (inferred && cleaned) {
    return { name, compliant: false, matchedPrefix: null, issues, suggestion: `${inferred}${cleaned}` }
  }
  return { name, compliant: false, matchedPrefix: null, issues, suggestion: null }
}

/**
 * Audit a list of channel names and produce an aggregate report.
 */
export function auditChannelNames(names: string[]): AuditReport {
  const items = names.map(auditChannelName)
  const nonCompliant = items.filter((i) => !i.compliant)
  const byPrefix: Record<string, number> = {}
  for (const prefix of VALID_PREFIXES) byPrefix[prefix] = 0
  for (const item of items) {
    if (item.compliant && item.matchedPrefix) byPrefix[item.matchedPrefix] += 1
  }
  return {
    total: items.length,
    compliantCount: items.length - nonCompliant.length,
    nonCompliantCount: nonCompliant.length,
    byPrefix,
    items,
    nonCompliant,
  }
}

/**
 * Format an audit report as a concise Markdown string suitable for Slack.
 */
export function formatAuditReport(report: AuditReport): string {
  const lines: string[] = []
  lines.push(`*Slack channel naming audit:* ${report.compliantCount}/${report.total} channels compliant`)

  if (report.nonCompliantCount === 0) {
    lines.push('')
    lines.push('All channels follow the naming convention. :white_check_mark:')
    return lines.join('\n')
  }

  lines.push('')
  lines.push(`*${report.nonCompliantCount} non-compliant channel${report.nonCompliantCount === 1 ? '' : 's'}:*`)
  for (const item of report.nonCompliant) {
    if (item.suggestion) {
      lines.push(`• \`${item.name}\` → \`${item.suggestion}\``)
    } else {
      const issue = item.issues[0] || 'does not match the naming convention'
      lines.push(`• \`${item.name}\` — ${issue}`)
    }
  }
  return lines.join('\n')
}

/**
 * Self-contained agent prompt used by the weekly cron job. The agent enumerates
 * Slack channels via whatever channel/gateway tooling it has, evaluates each
 * name, and posts a short report of non-compliant channels with suggested
 * renames.
 */
export const SLACK_NAMING_AUDIT_PROMPT = `You are running the weekly Slack channel naming audit for 100 Sutton Studios.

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

4. Post a short, readable report to the user: a one-line summary ("X/Y channels compliant") followed by a bulleted list of non-compliant channels each with its suggested rename (or the reason it can't be auto-suggested). Do not attempt to rename channels automatically — only report.`

export interface SlackNamingAuditCronOptions {
  schedule?: string
  deliveryChannel?: string
  model?: string
}

export interface SlackNamingAuditCronPayload {
  action: 'add'
  name: string
  schedule: string
  command: string
  model?: string
  delivery?: { mode: string; channel: string }
}

/** Default weekly schedule: Monday 09:00. */
export const DEFAULT_AUDIT_SCHEDULE = '0 9 * * 1'
export const DEFAULT_AUDIT_JOB_NAME = 'weekly-slack-naming-audit'

/**
 * Build the POST /api/cron body used to register the weekly naming-audit cron.
 */
export function buildSlackNamingAuditCronPayload(
  opts: SlackNamingAuditCronOptions = {},
): SlackNamingAuditCronPayload {
  const payload: SlackNamingAuditCronPayload = {
    action: 'add',
    name: DEFAULT_AUDIT_JOB_NAME,
    schedule: opts.schedule || DEFAULT_AUDIT_SCHEDULE,
    command: SLACK_NAMING_AUDIT_PROMPT,
  }
  if (opts.model && opts.model.trim()) payload.model = opts.model.trim()
  if (opts.deliveryChannel && opts.deliveryChannel.trim()) {
    payload.delivery = { mode: 'dm', channel: opts.deliveryChannel.trim() }
  }
  return payload
}
