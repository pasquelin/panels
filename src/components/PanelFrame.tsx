import { memo, type Ref } from 'react'
import { cx } from '../core/cx'
import { usePanelsActions } from '../core/context'
import { isHorizontal, type PanelSpec, type Zone } from '../core/types'
import { usePanelContent } from './content'
import { PanelHeader } from './PanelHeader'
import { Separator } from './Separator'
import { Surface } from './Surface'
import { usePanelsComponents } from '../core/components'

export type PanelFrameProps<Id extends string> = {
  panel: PanelSpec<Id>
  /** Length of its own along the zone's inner axis. Absent takes whatever the other half left. */
  length?: number
  /** Text of the close button, already translated. */
  closeLabel: string
  /** Names the button of a `fixed` panel. Left out, it reads as `closeLabel`. */
  collapseLabel?: string
  onFocus: () => void
  /** The surface itself, for a parent that has to measure this half. */
  ref?: Ref<HTMLElement>
}

/**
 * One panel on screen: its surface, its title row, its content.
 *
 * Closing is the only way out, on purpose — a `fixed` panel shows it as a fold, and lands in the
 * same state. A collapsed panel is a third state between open and
 * closed that looks like neither, and the rail already reopens a panel in one click.
 */
function PanelFrameInner<Id extends string>({
  panel,
  length,
  closeLabel,
  collapseLabel = closeLabel,
  onFocus,
  ref,
}: PanelFrameProps<Id>) {
  const { close } = usePanelsActions<Id>()
  const { IconButton } = usePanelsComponents()
  const held = usePanelContent(panel.id)

  return (
    // The zone owns its length: a half given one keeps it, the other takes what is left. Both
    // sized here would make the pair overflow the zone the user dragged.
    <Surface
      ref={ref}
      aria-label={panel.title}
      onPointerDownCapture={onFocus}
      // `pnl-surface--give` overrides the surface's own `shrink: 0`: a half given a length must
      // still give ground when the zone is shorter than the two halves ask for.
      className={length === undefined ? 'pnl-surface--fill' : 'pnl-surface--give'}
      style={length === undefined ? undefined : { flexBasis: length }}
    >
      <PanelHeader
        title={panel.title}
        fillActions={panel.fillActions ?? (held?.actions !== undefined && isHorizontal(panel.zone))}
        trailing={
          <>
            {held?.actions !== undefined && <Separator />}
            <IconButton
              label={panel.fixed ? collapseLabel : closeLabel}
              acts
              onClick={() => close(panel.zone, panel.slot)}
              className="pnl-icon-button--header"
              icon={panel.fixed ? <CollapseGlyph zone={panel.zone} /> : <CloseGlyph />}
            />
          </>
        }
      >
        {held?.actions}
      </PanelHeader>

      {/* A COLUMN, not a plain box: a panel that scrolls its own body sizes it with `flex: 1`,
          and that does nothing against a non-flex parent — the body would take the height of
          its CONTENT, so the scroller stops short and the space below belongs to nobody. */}
      <div className={cx('pnl-body')}>{held?.content}</div>
    </Surface>
  )
}

/**
 * Memoised: a zone drag writes a new size on every `pointermove`, and without this each frame
 * re-renders both halves and everything the project put in them. `onFocus` must stay stable for
 * that to bite — see `ZoneEdge`.
 */
export const PanelFrame = memo(PanelFrameInner) as typeof PanelFrameInner

/** Which way a fixed panel folds: towards the edge it hangs from. */
const FOLDS: Record<Zone, number> = {
  left: 0,
  right: 180,
  top: 90,
  bottomLeft: 270,
  bottomRight: 270,
}

/** Points at the edge the panel folds into. */
function CollapseGlyph({ zone }: { zone: Zone }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
      style={{ transform: `rotate(${FOLDS[zone]}deg)` }}
    >
      <path
        fill="currentColor"
        d="M18.41 7.41 17 6l-6 6 6 6 1.41-1.41L13.83 12zM12.41 7.41 11 6l-6 6 6 6 1.41-1.41L7.83 12z"
      />
    </svg>
  )
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
      />
    </svg>
  )
}
