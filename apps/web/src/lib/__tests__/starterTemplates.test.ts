import { describe, it, expect } from 'vitest'
import { STARTER_TEMPLATES } from '../starterTemplates'
import {
  analyzeTemplateSpamRisk,
  renderTemplateString,
  validateCampaignPreApproval,
} from '../templateEngine'
import type { EmailTemplate } from '../../types'

const SAMPLE_CONTACT = {
  first_name: 'Elena',
  last_name: 'Rodriguez',
  organization: 'Oakridge High School',
  district: 'Central Unified District',
  job_role: 'Math Department Chair',
}

const SAMPLE_UNSUBSCRIBE_URL = 'https://example.org/unsubscribe/sample-token'

describe('Starter templates', () => {
  it('provides 2-3 templates with unique ids and names', () => {
    expect(STARTER_TEMPLATES.length).toBeGreaterThanOrEqual(2)
    expect(STARTER_TEMPLATES.length).toBeLessThanOrEqual(3)
    expect(new Set(STARTER_TEMPLATES.map((t) => t.id)).size).toBe(STARTER_TEMPLATES.length)
    expect(new Set(STARTER_TEMPLATES.map((t) => t.name)).size).toBe(STARTER_TEMPLATES.length)
    for (const template of STARTER_TEMPLATES) {
      expect(template.name.trim()).not.toBe('')
      expect(template.subject_template.trim()).not.toBe('')
      expect(template.body_html.trim()).not.toBe('')
      expect(template.body_text.trim()).not.toBe('')
    }
  })

  it.each(STARTER_TEMPLATES.map((t) => [t.name, t] as const))(
    'uses required placeholders in %s',
    (_name, template) => {
      for (const required of ['{{first_name}}', '{{organization}}', '{{unsubscribe_url}}']) {
        expect(template.body_html).toContain(required)
        expect(template.body_text).toContain(required)
      }
      expect(template.subject_template).toContain('{{organization}}')
    }
  )

  it.each(STARTER_TEMPLATES.map((t) => [t.name, t] as const))(
    'renders cleanly for %s',
    (_name, template) => {
      const context = {
        contact: SAMPLE_CONTACT,
        unsubscribeUrl: SAMPLE_UNSUBSCRIBE_URL,
      }
      const renderedSubject = renderTemplateString(template.subject_template, context)
      const renderedHtml = renderTemplateString(template.body_html, context)
      const renderedText = renderTemplateString(template.body_text, context)

      for (const rendered of [renderedSubject, renderedHtml, renderedText]) {
        expect(rendered).not.toContain('{{')
        expect(rendered).not.toContain('}}')
      }
      expect(renderedSubject).toContain(SAMPLE_CONTACT.organization)
      expect(renderedHtml).toContain(SAMPLE_CONTACT.first_name)
      expect(renderedHtml).toContain(SAMPLE_CONTACT.organization)
      expect(renderedHtml).toContain(SAMPLE_UNSUBSCRIBE_URL)
      expect(renderedText).toContain(SAMPLE_CONTACT.first_name)
      expect(renderedText).toContain(SAMPLE_UNSUBSCRIBE_URL)
    }
  )

  it.each(STARTER_TEMPLATES.map((t) => [t.name, t] as const))(
    'renders with fallbacks when contact fields are missing in %s',
    (_name, template) => {
      const context = { contact: {}, unsubscribeUrl: SAMPLE_UNSUBSCRIBE_URL }
      const renderedHtml = renderTemplateString(template.body_html, context)
      expect(renderedHtml).not.toContain('{{')
      expect(renderedHtml).toContain('Educator')
      expect(renderedHtml).toContain('your school')
      expect(renderedHtml).toContain(SAMPLE_UNSUBSCRIBE_URL)
    }
  )

  it.each(STARTER_TEMPLATES.map((t) => [t.name, t] as const))(
    'passes analyzeTemplateSpamRisk with low risk for %s',
    (_name, template) => {
      for (const body of [template.body_html, template.body_text]) {
        const analysis = analyzeTemplateSpamRisk(template.subject_template, body)
        expect(analysis.hasWarnings).toBe(false)
        expect(analysis.warnings).toEqual([])
        expect(analysis.subjectLength).toBeLessThanOrEqual(70)
      }
    }
  )

  it.each(STARTER_TEMPLATES.map((t) => [t.name, t] as const))(
    'passes pre-approval validation for %s',
    (_name, template) => {
      const emailTemplate: EmailTemplate = {
        id: template.id,
        name: template.name,
        subject_template: template.subject_template,
        body_html: template.body_html,
        body_text: template.body_text,
        created_at: '',
        updated_at: '',
      }
      const result = validateCampaignPreApproval(emailTemplate, 1)
      expect(result.errors).toEqual([])
      expect(result.valid).toBe(true)
    }
  )
})
