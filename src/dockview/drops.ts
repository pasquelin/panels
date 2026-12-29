import type {
  DockviewApi,
  DockviewGroupPanel,
  DockviewWillShowOverlayLocationEvent,
  IDockviewPanel,
} from 'dockview-react'

export type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>

type Side = 'left' | 'right' | 'top' | 'bottom'

export type IsPinned = (panel: IDockviewPanel) => boolean

/** Wider than the sash and the gutter between two groups, narrower than any group. */
const GAP = 16
/** Two groups cut from the same split share their edges to the pixel, bar the rounding. */
const ROUNDING = 2

const near = (a: number, b: number, by: number): boolean => Math.abs(a - b) <= by

const sameSpan = (a: Box, b: Box, side: Side): boolean =>
  side === 'left' || side === 'right'
    ? near(a.top, b.top, ROUNDING) && near(a.bottom, b.bottom, ROUNDING)
    : near(a.left, b.left, ROUNDING) && near(a.right, b.right, ROUNDING)

/** Whether `moved` already sits against that side of `target`, as tall or as wide as it. */
export function alreadyBeside(moved: Box, target: Box, side: Side): boolean {
  const facing = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
  return near(moved[facing[side]], target[side], GAP) && sameSpan(moved, target, side)
}

/** Whether `moved` already runs along that whole edge of the centre. */
export function alreadyAlong(moved: Box, centre: Box, side: Side): boolean {
  return near(moved[side], centre[side], GAP) && sameSpan(moved, centre, side)
}

const boxOf = (group: DockviewGroupPanel): Box => group.element.getBoundingClientRect()

/**
 * Where a drop on a tab would insert, counted before the dragged tab leaves.
 *
 * Read from the pointer: the event names the group's ACTIVE panel, not the tab under the pointer.
 */
function insertionIn(
  group: DockviewGroupPanel,
  { nativeEvent, position }: DockviewWillShowOverlayLocationEvent,
): number {
  const tabs = [...group.element.querySelectorAll<HTMLElement>('.dv-tab')]
  const under = tabs.find(tab => {
    const { left, right, top, bottom } = tab.getBoundingClientRect()
    const { clientX: x, clientY: y } = nativeEvent
    // Both axes: the strip may be vertical, or wrap.
    return x >= left && x <= right && y >= top && y <= bottom
  })
  const index = group.panels.findIndex(({ id }) => id === under?.dataset.tabPanelId)
  if (index < 0) return -1
  return position === 'right' || position === 'bottom' ? index + 1 : index
}

/**
 * Whether a drop is worth offering.
 *
 * Dockview accepts anything that comes from its own tabs, then ignores part of it: the reader is
 * shown a landing zone, lets go, and nothing happens. A zone is a promise — so a drop that leaves
 * the arrangement as it is, or puts a tab before a pinned one, is never offered.
 */
export function offersDrop(
  api: DockviewApi,
  event: DockviewWillShowOverlayLocationEvent,
  isPinned: IsPinned,
): boolean {
  const data = event.getData()
  // Not one of our tabs: the project decides, by its own Dockview handlers. Asked of the centre
  // first, as each one numbers its groups from 1.
  if (!data || data.viewId !== api.id) return true
  const source = api.groups.find(({ id }) => id === data.groupId)
  if (!source) return true

  const { group: target, kind, position } = event
  const moved = data.panelId === null ? undefined : api.getPanel(data.panelId)
  // Several tabs under one chip: Dockview drags them together, out of a group that may keep others.
  const chip = moved
    ? undefined
    : api.getTabGroups({ groupId: source.id }).find(({ id }) => id === data.tabGroupId)
  const taken = moved
    ? [moved]
    : source.panels.filter(({ id }) => !chip || chip.panelIds.includes(id))
  if (taken.some(isPinned)) return false
  const wholeGroup = taken.length === source.panels.length

  if (kind === 'edge' || !target) {
    if (position === 'center' || !wholeGroup) return true
    const centre = source.element.closest('.pnl-dockview')?.getBoundingClientRect()
    return !centre || !alreadyAlong(boxOf(source), centre, position)
  }

  if (kind === 'content' && position !== 'center') {
    if (!wholeGroup) return true
    return source !== target && !alreadyBeside(boxOf(source), boxOf(target), position)
  }

  if (kind === 'tab') {
    const insertion = insertionIn(target, event)
    // Between two pinned tabs, or before the first: that place is taken.
    if (insertion >= 0 && insertion < target.panels.filter(isPinned).length) return false
    if (source !== target) return true
    if (chip) return true
    if (!moved || insertion < 0) return false
    const from = source.panels.indexOf(moved)
    return insertion !== from && insertion !== from + 1
  }

  // The empty part of the strip, or the middle of the content: the tab goes last.
  if (source !== target) return true
  const last = source.panels.at(-1)
  return kind === 'header_space' && !wholeGroup && !!last && !taken.includes(last)
}

/** Puts back in front, group by group, the pinned tabs that are not there. */
export function keepPinnedFirst(api: DockviewApi, isPinned: IsPinned): void {
  const { activePanel } = api
  for (const group of api.groups) {
    const wanted = group.panels.filter(isPinned)
    wanted.forEach((panel, index) => {
      if (group.panels[index] === panel) return
      panel.api.moveTo({ group, index, skipSetActive: !panel.api.isVisible })
    })
  }
  // Moving a tab that is in view also makes its group the active one.
  if (activePanel && api.activePanel !== activePanel) activePanel.api.setActive()
}
