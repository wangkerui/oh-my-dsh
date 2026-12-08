// @vitest-environment jsdom
/** The feedback footer action opens the collection form from an accessible button. */
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FeedbackAction } from '../src/client/FeedbackAction.tsx'

afterEach(() => { cleanup() })

it('renders a labeled footer action and opens the feedback destination', () => {
  const open = vi.fn()
  const t = (key: string): string => key
  const view = render(<FeedbackAction wide open={open} t={t} />)
  fireEvent.click(view.getByRole('button', { name: 'entry.label' }))
  expect(open).toHaveBeenCalledOnce()
})

it('keeps the accessible label on the compact rail', () => {
  const view = render(<FeedbackAction wide={false} open={() => {}} t={() => 'Feedback'} />)
  expect(view.getByRole('button', { name: 'Feedback' })).toBeTruthy()
  expect(view.queryByText('Feedback')).toBeNull()
})
