import { describe, it, expect, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import App from '../../App'
import { store } from '../../lib/store'

describe('public /survey route', () => {
  beforeEach(() => {
    localStorage.clear()
    store.resetToDefault()
  })

  it('renders the educator survey without the workspace shell', () => {
    window.history.replaceState(null, '', '/survey')
    const { getByLabelText, queryByText } = render(<App />)

    expect(getByLabelText('First Name *')).toBeTruthy()
    expect(queryByText('Audit Trail')).toBeNull()
  })

  it('keeps a normal path on the app shell', () => {
    window.history.replaceState(null, '', '/')
    const { queryByLabelText } = render(<App />)
    expect(queryByLabelText('First Name *')).toBeNull()
  })
})
