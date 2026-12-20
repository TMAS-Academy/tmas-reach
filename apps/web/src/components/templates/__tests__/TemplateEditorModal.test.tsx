import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { TemplateEditorModal } from '../TemplateEditorModal'
import { STARTER_TEMPLATES } from '../../../lib/starterTemplates'
import { store } from '../../../lib/store'

describe('TemplateEditorModal Load Starter Template selector', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    store.resetToDefault()
  })

  it('loads a starter template into the editor fields', () => {
    const onSaved = vi.fn()
    const { getByLabelText } = render(
      <TemplateEditorModal onClose={() => {}} onSaved={onSaved} />
    )

    const starter = STARTER_TEMPLATES[0]

    fireEvent.change(getByLabelText(/Load Starter Template/i), {
      target: { value: starter.id },
    })

    expect((getByLabelText(/Template Name/i) as HTMLInputElement).value).toBe(starter.name)
    expect((getByLabelText(/Subject Line Template/i) as HTMLInputElement).value).toBe(
      starter.subject_template
    )
    expect((getByLabelText(/Email Body \(HTML\)/i) as HTMLTextAreaElement).value).toBe(
      starter.body_html
    )
    expect((getByLabelText(/Plain Text Alternative/i) as HTMLTextAreaElement).value).toBe(
      starter.body_text
    )
  })

  it('saves a loaded starter template as a new template', () => {
    const onSaved = vi.fn()
    const { getByLabelText, getByText } = render(
      <TemplateEditorModal onClose={() => {}} onSaved={onSaved} />
    )

    const starter = STARTER_TEMPLATES.find((t) => t.id === 'starter-free-ap-amc-study-guides')!

    fireEvent.change(getByLabelText(/Load Starter Template/i), {
      target: { value: starter.id },
    })
    fireEvent.click(getByText('Create Template'))

    expect(onSaved).toHaveBeenCalledWith('Template created.')
    const saved = store.getTemplates().find((t) => t.name === starter.name)
    expect(saved?.subject_template).toBe(starter.subject_template)
    expect(saved?.body_html).toBe(starter.body_html)
  })
})
