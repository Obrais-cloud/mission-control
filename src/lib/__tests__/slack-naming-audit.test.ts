import { describe, expect, it } from 'vitest'
import {
  CHANNEL_PREFIXES,
  LEGACY_PREFIXES,
  auditChannelName,
  auditChannelNames,
  formatAuditReport,
  buildSlackNamingAuditCronPayload,
  SLACK_NAMING_AUDIT_PROMPT,
  DEFAULT_AUDIT_SCHEDULE,
  DEFAULT_AUDIT_JOB_NAME,
} from '@/lib/slack-naming-audit'

describe('CHANNEL_PREFIXES / LEGACY_PREFIXES', () => {
  it('defines the six canonical prefixes', () => {
    expect(Object.keys(CHANNEL_PREFIXES).sort()).toEqual(
      ['book-', 'brand-', 'mkt-', 'ops-', 'os-', 'team-'].sort(),
    )
  })

  it('flags known legacy prefixes', () => {
    expect(LEGACY_PREFIXES).toContain('sutton-')
    expect(LEGACY_PREFIXES).toContain('100-sutton-studios-')
  })
})

describe('auditChannelName - compliant', () => {
  it('accepts a compliant channel for each non-booking prefix', () => {
    for (const name of ['ops-maintenance', 'os-platform', 'mkt-content', 'brand-website', 'team-general']) {
      const item = auditChannelName(name)
      expect(item.compliant).toBe(true)
      expect(item.matchedPrefix).not.toBeNull()
      expect(item.issues).toHaveLength(0)
    }
  })

  it('accepts a valid booking channel', () => {
    const item = auditChannelName('book-2025-0506-studioa-target')
    expect(item.compliant).toBe(true)
    expect(item.matchedPrefix).toBe('book-')
    expect(item.issues).toHaveLength(0)
  })
})

describe('auditChannelName - non-compliant', () => {
  it('flags a book- channel with a bad format', () => {
    const item = auditChannelName('book-studioa-target')
    expect(item.compliant).toBe(false)
    expect(item.matchedPrefix).toBe('book-')
    expect(item.issues.join(' ')).toContain('booking-format')
  })

  it('suggests ops- for sutton-maintenance', () => {
    const item = auditChannelName('sutton-maintenance')
    expect(item.compliant).toBe(false)
    expect(item.suggestion).toBe('ops-maintenance')
    expect(item.issues.join(' ')).toContain('legacy-prefix')
  })

  it('suggests brand- for 100-sutton-studios-website', () => {
    const item = auditChannelName('100-sutton-studios-website')
    expect(item.compliant).toBe(false)
    expect(item.suggestion).toBe('brand-website')
  })

  it('suggests mkt- for marketing-content-sutton-studios', () => {
    const item = auditChannelName('marketing-content-sutton-studios')
    expect(item.compliant).toBe(false)
    expect(item.suggestion).toBe('mkt-content')
  })

  it('suggests a book- name for a date-first booking channel', () => {
    const item = auditChannelName('05-06-9am-6pm-studio-a-target-lindsay-carter')
    expect(item.compliant).toBe(false)
    expect(item.suggestion).toMatch(/^book-YYYY-0506-/)
  })

  it('marks a fully unknown name non-compliant', () => {
    const item = auditChannelName('random')
    expect(item.compliant).toBe(false)
    expect(item.matchedPrefix).toBeNull()
    expect(item.issues.join(' ')).toContain('unknown-prefix')
    expect(item.suggestion).toBeNull()
  })
})

describe('auditChannelNames', () => {
  const names = [
    'ops-maintenance',
    'mkt-content',
    'book-2025-0506-studioa-target',
    'sutton-maintenance',
    'book-badformat',
    'random',
  ]

  it('computes aggregate counts', () => {
    const report = auditChannelNames(names)
    expect(report.total).toBe(6)
    expect(report.compliantCount).toBe(3)
    expect(report.nonCompliantCount).toBe(3)
    expect(report.byPrefix['ops-']).toBe(1)
    expect(report.byPrefix['mkt-']).toBe(1)
    expect(report.byPrefix['book-']).toBe(1)
    expect(report.nonCompliant).toHaveLength(3)
  })
})

describe('formatAuditReport', () => {
  it('includes the summary and a suggested rename', () => {
    const report = auditChannelNames(['ops-maintenance', 'sutton-maintenance'])
    const md = formatAuditReport(report)
    expect(md).toContain('1/2 channels compliant')
    expect(md).toContain('sutton-maintenance')
    expect(md).toContain('ops-maintenance')
  })

  it('reports a clean bill of health when all compliant', () => {
    const report = auditChannelNames(['ops-maintenance', 'team-general'])
    const md = formatAuditReport(report)
    expect(md).toContain('2/2 channels compliant')
    expect(md.toLowerCase()).toContain('all channels')
  })
})

describe('buildSlackNamingAuditCronPayload', () => {
  it('uses defaults', () => {
    const body = buildSlackNamingAuditCronPayload()
    expect(body.action).toBe('add')
    expect(body.name).toBe(DEFAULT_AUDIT_JOB_NAME)
    expect(body.schedule).toBe(DEFAULT_AUDIT_SCHEDULE)
    expect(body.command).toBe(SLACK_NAMING_AUDIT_PROMPT)
    expect(body.delivery).toBeUndefined()
    expect(body.model).toBeUndefined()
  })

  it('includes delivery and model when provided', () => {
    const body = buildSlackNamingAuditCronPayload({
      schedule: '0 8 * * 1',
      deliveryChannel: 'general',
      model: 'claude-opus-4-8',
    })
    expect(body.schedule).toBe('0 8 * * 1')
    expect(body.delivery).toEqual({ mode: 'dm', channel: 'general' })
    expect(body.model).toBe('claude-opus-4-8')
  })
})
