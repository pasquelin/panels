import {
  DockviewDefaultTab,
  DockviewReact,
  themeAbyss,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanel,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type FunctionComponent,
} from 'react'
import { cx } from '../core/cx'
import { keepPinnedFirst, offersDrop, type IsPinned } from './drops'

/**
 * What each kind of document renders, keyed by the component name a panel asks for.
 *
 * Dockview's own prop shape rather than a narrowed one: it hands a panel its api and its
 * params, and a project that wants either would otherwise have to cast to reach them.
 */
export type DocumentTabs = Record<string, FunctionComponent<IDockviewPanelProps>>

export type DockviewCenterProps = {
  documents: DocumentTabs
  /**
   * A layout to restore, as `api.toJSON()` gave it. Dockview throws on a layout naming a
   * component this build cannot find, so a refused one is dropped rather than kept — it would
   * fail again at every launch.
   */
  layout?: unknown
  /** Called whenever the arrangement changes, with what to store. */
  onLayout?: (layout: unknown) => void
  /** The api, once Dockview is ready — for opening documents from outside. */
  onReady?: (api: DockviewApi) => void
  /** Drawn while no document is open. Without one, Dockview shows a bare watermark. */
  empty?: FunctionComponent
  /**
   * Asked before the reader closes a tab: its button, the middle click, or Delete on it. `false`
   * — or a promise that fails — keeps the
   * tab; a promise lets the project ask first. `panel.api.close()` stays unguarded: it is how the
   * project closes a tab it has already decided about.
   */
  onBeforeClose?: (panel: IDockviewPanel) => boolean | Promise<boolean>
  /**
   * The tabs that hold the first places: a home page, say. Such a tab cannot be dragged, has no
   * close button, ignores Delete and the middle click, and no tab can be dropped before it.
   * `panel.api.close()` still closes it.
   */
  isPinned?: (panel: IDockviewPanel) => boolean
  className?: string
}

type Guard = NonNullable<DockviewCenterProps['onBeforeClose']>

const GuardContext = createContext<{ current: Guard | undefined }>({ current: undefined })

const nothingPinned: IsPinned = () => false

const PinnedContext = createContext<IsPinned>(nothingPinned)

/** A thin line where the tab will land. Dockview's default paints half of the neighbouring tab,
    which says which tab is under the pointer and not where the dragged one goes. */
const THEME = { ...themeAbyss, dndTabIndicator: 'line' as const }

const CLOSING_KEYS = ['Delete', 'Backspace']

function GuardedTab(props: IDockviewPanelHeaderProps) {
  const guard = useContext(GuardContext)
  const asking = useRef(false)
  const content = useRef<HTMLSpanElement>(null)
  const { api, containerApi } = props
  const isPinned = useContext(PinnedContext)
  const own = containerApi.getPanel(api.id)
  const pinned = !!own && isPinned(own)

  const close = useCallback(async () => {
    const panel = containerApi.getPanel(api.id)
    // A second click while the project is still asking would put the same question twice.
    if (!panel || pinned || asking.current) return
    asking.current = true
    try {
      if ((await guard.current?.(panel)) !== false && containerApi.getPanel(api.id)) api.close()
    } finally {
      asking.current = false
    }
  }, [api, containerApi, guard, pinned])

  // 🛑 Dockview closes a focused tab on these keys by itself, and `closeActionOverride` is never
  // asked. The key is taken on the way DOWN to the tab, before Dockview's own listener.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!CLOSING_KEYS.includes(event.key)) return
      // Looked up on the key and not on mount: a tab dragged to another group changes parent.
      const tab = content.current?.closest('.dv-tab')
      if (!tab || event.target !== tab) return
      event.preventDefault()
      event.stopPropagation()

      // Dockview hands the focus to the next tab when it closes one itself; so does this.
      const beside = tab.nextElementSibling ?? tab.previousElementSibling
      void close().then(() => {
        if (!tab.isConnected && beside instanceof HTMLElement) beside.focus()
      })
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [close])

  // On the way DOWN too: Dockview gives up a drag already refused when it hears of it. Refused any
  // later, the drag has begun and its data stays behind.
  useEffect(() => {
    const onDragStart = (event: DragEvent) => {
      const tab = content.current?.closest('.dv-tab')
      if (!tab || event.target !== tab) return
      if (pinned) {
        event.preventDefault()
        return
      }
      // Dockview is about to copy the tab as it looks now: a tab in the background has no surface
      // of its own, and its name would be read through whatever the copy flies over.
      tab.classList.add('pnl-tab-lifted')
      setTimeout(() => tab.classList.remove('pnl-tab-lifted'))
    }
    document.addEventListener('dragstart', onDragStart, true)
    return () => document.removeEventListener('dragstart', onDragStart, true)
  }, [pinned])

  return (
    <span ref={content} className="pnl-tab">
      <DockviewDefaultTab {...props} hideClose={pinned} closeActionOverride={() => void close()} />
    </span>
  )
}

/**
 * Document tabs for the centre, on Dockview.
 *
 * A SEPARATE entry point (`@pasquelin/panels/dockview`) on purpose: Dockview is a large
 * dependency, and the centre is a free slot for every project that only wants to put a router
 * outlet or a canvas there. Importing this is how a project opts into paying for it.
 *
 * 🛑 Tool panels never enter here. The centre takes documents — things with a name, that a
 * person opens and closes. Panels live on the edges and are switched from the rail, which is why
 * they wear an icon and not a tab.
 */
export function DockviewCenter({
  documents,
  layout,
  onLayout,
  onReady,
  empty,
  onBeforeClose,
  isPinned = nothingPinned,
  className,
}: DockviewCenterProps) {
  const restored = useRef(false)
  const guard = useRef(onBeforeClose)
  const pinned = useRef(isPinned)
  const dock = useRef<DockviewApi>(undefined)
  // Read when a change lands, not when Dockview became ready: `onReady` fires once, and the
  // callback it captured was the first render's — a project rebuilding `onLayout` with fresh
  // state was still handing changes to the stale one.
  const layoutChanged = useRef(onLayout)
  useEffect(() => {
    layoutChanged.current = onLayout
    guard.current = onBeforeClose
    pinned.current = isPinned
  }, [onLayout, onBeforeClose, isPinned])

  useEffect(() => {
    if (dock.current) keepPinnedFirst(dock.current, isPinned)
  }, [isPinned])

  const ready = useCallback(
    (event: DockviewReadyEvent) => {
      event.api.onWillShowOverlay(overlay => {
        if (!offersDrop(event.api, overlay, pinned.current)) overlay.preventDefault()
      })
      if (layout !== undefined && !restored.current) {
        restored.current = true
        try {
          event.api.fromJSON(layout as Parameters<DockviewApi['fromJSON']>[0])
        } catch {
          // Dockview rethrows a layout it refuses from inside its own mount effect, where an
          // uncaught throw takes the window down on every launch. Dropped, not kept.
          onLayout?.(undefined)
        }
      }

      // AFTER the stored layout is restored: `fromJSON` clears the panels it did not name, so a
      // document opened by the project on `onReady` would be added and then thrown away.
      onReady?.(event.api)

      // Dockview tells nobody about the changes made so far: a stored layout may predate the pin.
      keepPinnedFirst(event.api, pinned.current)
      dock.current = event.api
      event.api.onDidLayoutChange(() => {
        keepPinnedFirst(event.api, pinned.current)
        layoutChanged.current?.(event.api.toJSON())
      })
    },
    [layout, onLayout, onReady],
  )

  return (
    <GuardContext.Provider value={guard}>
      <PinnedContext.Provider value={isPinned}>
        <DockviewReact
          className={cx('pnl-dockview', className)}
          components={documents}
          defaultTabComponent={GuardedTab}
          watermarkComponent={empty}
          theme={THEME}
          // A shift-click tears a tab off into a box over the others, which nothing announces.
          disableFloatingGroups
          onReady={ready}
        />
      </PinnedContext.Provider>
    </GuardContext.Provider>
  )
}
