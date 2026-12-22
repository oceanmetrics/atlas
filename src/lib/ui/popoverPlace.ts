// where a popover opens (Popover.svelte): below its trigger, or above it when the room below is too small for it and
// there is more room above; its height is capped to the room on the side it opens. the room is measured to the edge of
// the scrolling box that holds the trigger (the desktop panel's body, the phone sheet's body: the phone's bottom rail is
// not in the window's height), less the gap between the trigger and the popover and a margin at the edge. pure, so the
// rule is tested without a layout.

/** the popover's gap to its trigger, and its margin to the edge of the room (px) */
export const POPOVER_EDGE_MARGIN = 8;
/** the least height a popover is given, however little room there is (px) */
export const POPOVER_MIN_HEIGHT = 80;

export interface PopoverPlace {
  up: boolean;
  /** px */
  maxHeight: number;
}

/**
 * `trigger` and `room` are the trigger's and the room's top and bottom (px, the same origin); `natural` is the
 * popover's own height uncapped (Infinity for a list that takes all the room it is given, as the environmental
 * layer's picker: it then opens on the side with more room).
 */
export function popoverPlace(
  trigger: { top: number; bottom: number },
  room: { top: number; bottom: number },
  natural: number,
): PopoverPlace {
  const below = room.bottom - trigger.bottom - 2 * POPOVER_EDGE_MARGIN;
  const above = trigger.top - room.top - 2 * POPOVER_EDGE_MARGIN;
  const up = natural > below && above > below;
  return { up, maxHeight: Math.max(POPOVER_MIN_HEIGHT, up ? above : below) };
}
