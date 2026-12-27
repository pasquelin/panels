import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { DockviewApi } from 'dockview-react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { DockviewCenter, type DockviewCenterProps } from './DockviewCenter'

const DOCUMENTS = { file: () => <p>a file</p> }

function opened(onBeforeClose?: DockviewCenterProps['onBeforeClose']): DockviewApi {
  let api: DockviewApi | undefined
  render(
    <DockviewCenter
      documents={DOCUMENTS}
      onBeforeClose={onBeforeClose}
      onReady={ready => {
        api = ready
      }}
    />,
  )
  if (!api) throw new Error('dockview never came up')
  const held = api
  act(() => void held.addPanel({ id: 'notes', component: 'file', title: 'Notes' }))
  return held
}

describe('DockviewCenter', () => {
  // dockview measures itself on mount, and jsdom has no ResizeObserver.
  beforeAll(() =>
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    ),
  )
  afterAll(() => void vi.unstubAllGlobals())

  it('closes a tab at once when nothing guards it', async () => {
    const api = opened()
    fireEvent.click(await screen.findByRole('button', { name: 'Close tab' }))
    await waitFor(() => expect(api.getPanel('notes')).toBeUndefined())
  })

  it('keeps the tab the guard refuses to close', async () => {
    const guard = vi.fn(() => false)
    const api = opened(guard)
    fireEvent.click(screen.getByRole('button', { name: 'Close tab' }))
    await act(() => Promise.resolve())
    expect(guard).toHaveBeenCalledWith(api.getPanel('notes'))
    expect(api.getPanel('notes')).toBeDefined()
  })

  it.each(['Delete', 'Backspace'])('asks before %s closes the focused tab', async key => {
    const guard = vi.fn(() => false)
    const api = opened(guard)
    fireEvent.keyDown(screen.getByRole('tab'), { key })
    await act(() => Promise.resolve())
    expect(guard).toHaveBeenCalledTimes(1)
    expect(api.getPanel('notes')).toBeDefined()
  })

  it('hands the focus to the tab beside the one a key closed', async () => {
    const api = opened(() => true)
    act(() => void api.addPanel({ id: 'plan', component: 'file', title: 'Plan' }))
    const [notes, plan] = screen.getAllByRole('tab')
    fireEvent.keyDown(notes!, { key: 'Delete' })
    await waitFor(() => expect(api.getPanel('notes')).toBeUndefined())
    await waitFor(() => expect(document.activeElement).toBe(plan))
  })

  it('asks once while an answer is pending, then closes on yes', async () => {
    let answer: (yes: boolean) => void = () => undefined
    const guard = vi.fn(() => new Promise<boolean>(resolve => (answer = resolve)))
    const api = opened(guard)
    const button = screen.getByRole('button', { name: 'Close tab' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(guard).toHaveBeenCalledTimes(1)

    await act(() => {
      answer(true)
      return Promise.resolve()
    })
    await waitFor(() => expect(api.getPanel('notes')).toBeUndefined())
  })
})
