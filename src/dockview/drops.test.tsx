import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
import type {
  DockviewApi,
  DockviewWillShowOverlayLocationEvent,
  IDockviewPanel,
} from 'dockview-react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { DockviewCenter } from './DockviewCenter'
import { alreadyAlong, alreadyBeside, offersDrop } from './drops'

const DOCUMENTS = { file: () => <p>a file</p> }
const isHome = ({ id }: IDockviewPanel) => id === 'home'
const none = () => false

type Overlay = Pick<DockviewWillShowOverlayLocationEvent, 'kind' | 'position'> & {
  target?: string
  over?: string
}

function centre(ids: string[], isPinned?: (panel: IDockviewPanel) => boolean): DockviewApi {
  let api: DockviewApi | undefined
  render(
    <DockviewCenter
      documents={DOCUMENTS}
      isPinned={isPinned}
      onReady={ready => {
        api = ready
      }}
    />,
  )
  if (!api) throw new Error('dockview never came up')
  const held = api
  act(() => ids.forEach(id => void held.addPanel({ id, component: 'file', title: id })))
  return held
}

const box = (left: number, top: number, right: number, bottom: number) =>
  ({ left, top, right, bottom }) as DOMRect

/** jsdom lays nothing out: each tab is 100 px wide, and the groups are given by the test. */
function place(api: DockviewApi, boxes: Record<string, DOMRect> = {}) {
  for (const group of api.groups) {
    const own = group.panels.map(({ id }) => boxes[id]).find(Boolean) ?? box(0, 0, 800, 600)
    vi.spyOn(group.element, 'getBoundingClientRect').mockReturnValue(own)
    group.element.querySelectorAll('.dv-tab').forEach((tab, index) => {
      const left = own.left + index * 100
      vi.spyOn(tab, 'getBoundingClientRect').mockReturnValue(box(left, 0, left + 99, 40))
    })
  }
  const root = document.querySelector('.pnl-dockview')
  if (root) vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(box(0, 0, 800, 600))
}

function offered(
  api: DockviewApi,
  dragged: string,
  { kind, position, target = dragged, over }: Overlay,
  isPinned: (panel: IDockviewPanel) => boolean = none,
): boolean {
  const source = api.getPanel(dragged)!.group
  const group = api.getPanel(over ?? target)!.group
  const tab = group.element.querySelector(`[data-tab-panel-id="${over ?? ''}"]`)
  const event = {
    kind,
    position,
    group: kind === 'edge' ? undefined : group,
    nativeEvent: { clientX: (tab?.getBoundingClientRect().left ?? 0) + 10, clientY: 10 },
    getData: () => ({ viewId: api.id, groupId: source.id, panelId: dragged }),
  }
  return offersDrop(api, event as unknown as DockviewWillShowOverlayLocationEvent, isPinned)
}

describe('offersDrop', () => {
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

  it('refuses a tab on itself, and on the side of a neighbour where it already is', () => {
    const api = centre(['a', 'b', 'c'])
    place(api)
    expect(offered(api, 'b', { kind: 'tab', over: 'b', position: 'left' })).toBe(false)
    expect(offered(api, 'b', { kind: 'tab', over: 'b', position: 'right' })).toBe(false)
    expect(offered(api, 'b', { kind: 'tab', over: 'a', position: 'right' })).toBe(false)
    expect(offered(api, 'b', { kind: 'tab', over: 'c', position: 'left' })).toBe(false)
    expect(offered(api, 'b', { kind: 'tab', over: 'a', position: 'left' })).toBe(true)
    expect(offered(api, 'b', { kind: 'tab', over: 'c', position: 'right' })).toBe(true)
  })

  it('refuses the empty strip to the tab that is already last', () => {
    const api = centre(['a', 'b'])
    place(api)
    expect(offered(api, 'b', { kind: 'header_space', position: 'center' })).toBe(false)
    expect(offered(api, 'a', { kind: 'header_space', position: 'center' })).toBe(true)
  })

  it('never splits a group with its only tab, on any side nor along the whole centre', () => {
    const api = centre(['a'])
    place(api)
    for (const position of ['left', 'right', 'top', 'bottom'] as const) {
      expect(offered(api, 'a', { kind: 'content', position })).toBe(false)
      expect(offered(api, 'a', { kind: 'edge', position })).toBe(false)
    }
    expect(offered(api, 'a', { kind: 'content', position: 'center' })).toBe(false)
  })

  it('splits a group that keeps a tab behind', () => {
    const api = centre(['a', 'b'])
    place(api)
    expect(offered(api, 'a', { kind: 'content', position: 'right' })).toBe(true)
    expect(offered(api, 'a', { kind: 'edge', position: 'right' })).toBe(true)
    expect(offered(api, 'a', { kind: 'content', position: 'center' })).toBe(false)
  })

  it('refuses to move a lone tab where its group already stands', () => {
    const api = centre(['a'])
    act(
      () =>
        void api.addPanel({
          id: 'b',
          component: 'file',
          position: { referencePanel: 'a', direction: 'right' },
        }),
    )
    place(api, { a: box(0, 0, 398, 600), b: box(402, 0, 800, 600) })
    expect(offered(api, 'a', { kind: 'content', target: 'b', position: 'left' })).toBe(false)
    expect(offered(api, 'a', { kind: 'edge', position: 'left' })).toBe(false)
    expect(offered(api, 'a', { kind: 'content', target: 'b', position: 'right' })).toBe(true)
    expect(offered(api, 'a', { kind: 'content', target: 'b', position: 'top' })).toBe(true)
    expect(offered(api, 'a', { kind: 'content', target: 'b', position: 'center' })).toBe(true)
    expect(offered(api, 'a', { kind: 'edge', position: 'right' })).toBe(true)
  })

  it('leaves a drag from elsewhere to the project', () => {
    const api = centre(['a'])
    const event = { kind: 'content', position: 'left', getData: () => undefined }
    expect(offersDrop(api, event as unknown as DockviewWillShowOverlayLocationEvent, none)).toBe(
      true,
    )
  })

  it('keeps the first place for the pinned tab', () => {
    const api = centre(['home', 'a', 'b'], isHome)
    place(api)
    expect(offered(api, 'b', { kind: 'tab', over: 'home', position: 'left' }, isHome)).toBe(false)
    expect(offered(api, 'b', { kind: 'tab', over: 'home', position: 'right' }, isHome)).toBe(true)
    expect(offered(api, 'home', { kind: 'tab', over: 'b', position: 'right' }, isHome)).toBe(false)
    expect(offered(api, 'home', { kind: 'content', position: 'right' }, isHome)).toBe(false)
  })

  it('never moves a pinned tab along with its whole group', () => {
    const api = centre(['home', 'a', 'b'], isHome)
    act(() => api.getPanel('b')!.api.moveTo({ group: api.getPanel('a')!.group, position: 'right' }))
    place(api)
    const drop = (from: string, onto: string) =>
      offersDrop(
        api,
        {
          kind: 'content',
          position: 'center',
          group: api.getPanel(onto)!.group,
          getData: () => ({
            viewId: api.id,
            groupId: api.getPanel(from)!.group.id,
            panelId: null,
          }),
        } as unknown as DockviewWillShowOverlayLocationEvent,
        isHome,
      )
    expect(drop('home', 'b')).toBe(false)
    expect(drop('b', 'home')).toBe(true)
  })

  it('leaves the tabs of another centre to the project, even under the same group id', () => {
    const api = centre(['a'])
    const group = api.getPanel('a')!.group
    const event = {
      kind: 'content',
      position: 'center',
      group,
      getData: () => ({ viewId: 'another', groupId: group.id, panelId: 'z' }),
    }
    expect(offersDrop(api, event as unknown as DockviewWillShowOverlayLocationEvent, none)).toBe(
      true,
    )
  })

  it('moves a chip of several tabs inside its own group', () => {
    const api = centre(['a', 'b', 'c'])
    place(api)
    const { group } = api.getPanel('a')!
    const chip = { id: 'chip', panelIds: ['a', 'b'] }
    vi.spyOn(api, 'getTabGroups').mockReturnValue([chip] as unknown as ReturnType<
      DockviewApi['getTabGroups']
    >)
    const drop = (kind: string, position: string) =>
      offersDrop(
        api,
        {
          kind,
          position,
          group,
          nativeEvent: { clientX: 210, clientY: 10 },
          getData: () => ({
            viewId: api.id,
            groupId: group.id,
            panelId: null,
            tabGroupId: chip.id,
          }),
        } as unknown as DockviewWillShowOverlayLocationEvent,
        none,
      )
    expect(drop('tab', 'right')).toBe(true)
    expect(drop('header_space', 'center')).toBe(true)
    expect(drop('content', 'right')).toBe(true)
  })

  it('puts in front a tab pinned late, without taking the reader out of another group', () => {
    const view = (isPinned: (panel: IDockviewPanel) => boolean) => (
      <DockviewCenter
        documents={DOCUMENTS}
        isPinned={isPinned}
        onReady={ready => {
          api = ready
        }}
      />
    )
    let api: DockviewApi | undefined
    const { rerender } = render(view(none))
    const held = api!
    act(() => ['a', 'home', 'b'].forEach(id => void held.addPanel({ id, component: 'file' })))
    act(() =>
      held.getPanel('b')!.api.moveTo({ group: held.getPanel('a')!.group, position: 'right' }),
    )
    act(() => held.getPanel('home')!.api.setActive())
    act(() => held.getPanel('b')!.api.setActive())

    act(() => rerender(view(isHome)))
    expect(held.getPanel('home')!.group.panels.map(({ id }) => id)).toEqual(['home', 'a'])
    expect(held.activePanel?.id).toBe('b')
  })

  it('puts the pinned tab of a stored layout in front from the start', () => {
    const stored = centre(['a', 'home']).toJSON()
    let api: DockviewApi | undefined
    render(
      <DockviewCenter
        documents={DOCUMENTS}
        isPinned={isHome}
        layout={stored}
        onReady={ready => {
          api = ready
        }}
      />,
    )
    expect(api!.panels.map(({ id }) => id)).toEqual(['home', 'a'])
  })

  it('puts the pinned tab in front, whenever it opens, and leaves it in view', async () => {
    const api = centre(['a', 'b', 'home'], isHome)
    await act(() => new Promise(resolve => setTimeout(resolve, 20)))
    expect(api.panels.map(({ id }) => id)).toEqual(['home', 'a', 'b'])
    expect(api.activePanel?.id).toBe('home')
  })

  it('gives the pinned tab no close button, no closing key, and no drag', async () => {
    const api = centre(['home', 'a'], isHome)
    expect(await screen.findAllByRole('button', { name: 'Close tab' })).toHaveLength(1)
    const [home, a] = screen.getAllByRole('tab')
    fireEvent.keyDown(home!, { key: 'Delete' })
    await act(() => Promise.resolve())
    expect(api.getPanel('home')).toBeDefined()

    const drag = createEvent.dragStart(home!)
    fireEvent(home!, drag)
    expect(drag.defaultPrevented).toBe(true)
    const free = createEvent.dragStart(a!)
    fireEvent(a!, free)
    expect(free.defaultPrevented).toBe(false)
    expect(a!.classList).toContain('pnl-tab-lifted')
    await vi.waitFor(() => expect(a!.classList).not.toContain('pnl-tab-lifted'))
  })
})

describe('where a group already stands', () => {
  const left = box(0, 0, 398, 600)
  const right = box(402, 0, 800, 600)

  it('beside another: facing sides, and the same span', () => {
    expect(alreadyBeside(left, right, 'left')).toBe(true)
    expect(alreadyBeside(left, right, 'right')).toBe(false)
    expect(alreadyBeside(box(0, 0, 398, 300), right, 'left')).toBe(false)
  })

  it('along the centre: the whole edge, not a part of it', () => {
    const whole = box(0, 0, 800, 600)
    expect(alreadyAlong(left, whole, 'left')).toBe(true)
    expect(alreadyAlong(left, whole, 'top')).toBe(false)
    expect(alreadyAlong(whole, whole, 'bottom')).toBe(true)
  })
})
