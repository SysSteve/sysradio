/**
 * Key handling of the TV cover shelf. A remote has no right mouse button: the actions of a tile
 * (move, remove) open with the options key (☰), or with a long press of OK where there is none.
 */

/** How long OK has to be held to count as "long". */
export const LONG_PRESS_MS = 600;

/**
 * Does this key press open the actions of the focused tile? The options key arrives as
 * `ContextMenu` (or `Menu` in older web views); OK (`Enter`) only after being held for
 * `LONG_PRESS_MS`, a short one plays the station.
 */
export function isActionKey(e: { key: string; repeat: boolean }, heldMs: number): boolean {
  if (e.key === 'ContextMenu' || e.key === 'Menu') return true;
  return e.key === 'Enter' && heldMs >= LONG_PRESS_MS;
}

/**
 * Where the focus goes after a tile was removed: the next tile (which takes its index), the
 * previous one when it was the last, the tabs when the shelf is empty. `length` is the number of
 * tiles before the removal.
 */
export function focusAfterRemove(index: number, length: number): number | 'tabs' {
  if (length <= 1) return 'tabs';
  return index >= length - 1 ? length - 2 : index;
}
