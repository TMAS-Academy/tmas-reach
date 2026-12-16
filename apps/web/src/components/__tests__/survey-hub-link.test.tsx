import { describe, it, expect, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { SurveyHub } from '../survey/SurveyHub'
import { store } from '../../lib/store'

describe('SurveyHub public link', () => {
  beforeEach(() => {
    localStorage.clear()
    store.resetToDefault()
  })

  it('offers a button that copies the public survey link', () => {
    const { getByTitle } = render(<SurveyHub surveys={[]} onToast={() => {}} />)
    const button = getByTitle('Copy the public survey link')
    expect(button.textContent).toContain('Copy Public Survey Link')
    // Clicking must not throw when the clipboard is missing (jsdom default).
    fireEvent.click(button)
  })
})
