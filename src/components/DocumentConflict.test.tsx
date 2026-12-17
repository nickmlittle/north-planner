// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DocumentConflict } from './DocumentConflict'

afterEach(cleanup)

it('asks which budget to keep, in the shared controls', () => {
  const onChoose = vi.fn()
  render(<DocumentConflict onChoose={onChoose}/>)
  const dialog = screen.getByRole('dialog', { name: 'Which budget should we keep?' })
  const keep = screen.getByRole('button', { name: 'Use account version' }), replace = screen.getByRole('button', { name: 'Replace it with this device' })
  expect(keep).toHaveClass('button', 'button--outline')
  expect(replace).toHaveClass('button', 'button--primary')
  expect(dialog.closest('.north-foundation')).not.toBeNull()
  fireEvent.click(keep)
  expect(onChoose).toHaveBeenLastCalledWith('cloud')
  fireEvent.click(replace)
  expect(onChoose).toHaveBeenLastCalledWith('device')
})
