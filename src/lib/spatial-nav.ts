/**
 * Spatial navigation for TVs: the remote's D-pad sends arrow keys, and the focus moves to the
 * nearest control in that direction, by the controls' geometry on screen. No dependency.
 *
 * - Only keys nobody else has handled: a component that uses an arrow key itself (tabs, the
 *   favourites' arrow handle, menus) calls `preventDefault`, and the D-pad leaves it alone.
 * - Controls that need the arrow keys keep them on their own axis: a slider changes its value
 *   along its orientation, a text field moves the caret (and lets go at either end), a list box
 *   changes its selection. The other axis still moves the focus, so nothing traps the remote.
 * - OK (Enter) also ticks switches, checkboxes and radio buttons, which browsers only do with
 *   the space bar that a remote does not have.
 * - A text field reached with the D-pad does not pop up the on-screen keyboard (it would take
 *   over the D-pad); OK opens it, as on the TV's own search screens. (The web view handles OK
 *   in a text field itself: it opens the keyboard, the page never sees the key.)
 * - Media keys are never touched: they belong to the native media session.
 */

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Box {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** Arrow key → direction, or null for every other key. */
export function directionOf(key: string): Direction | null {
  return DIRECTIONS[key] ?? null;
}

/** Gap between two intervals on one axis; 0 when they overlap. */
function gap(a1: number, a2: number, b1: number, b2: number): number {
  return Math.max(0, b1 - a2, a1 - b2);
}

/**
 * Lies `to` in direction `dir` from `from`? Its leading edge must be past the start of `from`
 * and its centre past the far edge of `from` (or its leading edge at the far edge), so a
 * neighbour in the same row never counts as "below".
 */
function ahead(from: Box, to: Box, dir: Direction): boolean {
  const tolerance = 2;
  switch (dir) {
    case 'down':
      return (
        to.top > from.top &&
        (to.top >= from.bottom - tolerance || (to.top + to.bottom) / 2 > from.bottom)
      );
    case 'up':
      return (
        to.bottom < from.bottom &&
        (to.bottom <= from.top + tolerance || (to.top + to.bottom) / 2 < from.top)
      );
    case 'right':
      return (
        to.left > from.left &&
        (to.left >= from.right - tolerance || (to.left + to.right) / 2 > from.right)
      );
    case 'left':
      return (
        to.right < from.right &&
        (to.right <= from.left + tolerance || (to.left + to.right) / 2 < from.left)
      );
  }
}

/**
 * Distance score of a candidate: the way to go along the direction, plus three times the
 * sideways offset (staying in the same column or row wins), plus a little of the offset of the
 * centres as a tie-breaker. Lower is better.
 */
export function score(from: Box, to: Box, dir: Direction): number {
  const vertical = dir === 'up' || dir === 'down';
  const along = vertical
    ? Math.max(0, dir === 'down' ? to.top - from.bottom : from.top - to.bottom)
    : Math.max(0, dir === 'right' ? to.left - from.right : from.left - to.right);
  const side = vertical
    ? gap(from.left, from.right, to.left, to.right)
    : gap(from.top, from.bottom, to.top, to.bottom);
  const centres = vertical
    ? Math.abs((from.left + from.right) / 2 - (to.left + to.right) / 2)
    : Math.abs((from.top + from.bottom) / 2 - (to.top + to.bottom) / 2);
  return along + side * 3 + centres * 0.01;
}

/**
 * The best candidate in a direction, or null at the edge. Candidates in the "beam" (overlapping
 * the focused control across the direction, so in the same column or row) come first; only
 * when there is none does the focus jump diagonally, e.g. from the list to the player.
 */
export function pickNext<T>(
  from: Box,
  dir: Direction,
  candidates: { item: T; box: Box }[],
): T | null {
  const vertical = dir === 'up' || dir === 'down';
  let inBeam: { item: T; score: number } | null = null;
  let other: { item: T; score: number } | null = null;
  for (const { item, box } of candidates) {
    if (!ahead(from, box, dir)) continue;
    const s = score(from, box, dir);
    const beam = vertical
      ? gap(from.left, from.right, box.left, box.right) === 0
      : gap(from.top, from.bottom, box.top, box.bottom) === 0;
    if (beam) {
      if (!inBeam || s < inBeam.score) inBeam = { item, score: s };
    } else if (!other || s < other.score) other = { item, score: s };
  }
  return (inBeam ?? other)?.item ?? null;
}

const TEXT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'password', '']);

function isVertical(el: HTMLElement): boolean {
  if (el.getAttribute('aria-orientation') === 'vertical') return true;
  const mode = getComputedStyle(el).writingMode;
  return typeof mode === 'string' && mode.startsWith('vertical');
}

/**
 * Does the focused control use this arrow key itself (the exceptions)? Sliders along their
 * axis, text fields for the caret (until it stands at the end it moves towards), list boxes
 * for the selection. A closed drop-down takes none: OK opens it, and the picker has the keys.
 */
export function ownsKey(el: Element, dir: Direction): boolean {
  const vertical = dir === 'up' || dir === 'down';
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLSelectElement) return vertical && (el.multiple || el.size > 1);
  if (el instanceof HTMLInputElement) {
    if (el.type === 'range') return isVertical(el) === vertical;
    if (!TEXT_TYPES.has(el.type)) return el.type === 'number' && vertical;
    if (vertical) return false;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start === null || end === null || start !== end) return true;
    return dir === 'left' ? start > 0 : end < el.value.length;
  }
  return (el as HTMLElement).isContentEditable === true;
}

const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]';

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { top: r.top, right: r.right, bottom: r.bottom, left: r.left };
}

/**
 * Controls the D-pad can reach: in the tab order (roving tab stops with tabindex -1 are
 * reached through their group), enabled, rendered and not hidden from the user.
 */
export function focusables(scope: ParentNode): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false;
    if (el.closest('[inert], [aria-hidden="true"]')) return false;
    // The content of a closed <details> keeps its boxes but cannot take the focus.
    const closed = el.closest('details:not([open])');
    if (closed && !(el.tagName === 'SUMMARY' && el.parentElement === closed)) return false;
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ checkVisibilityCSS: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    // Visually hidden helpers are 1 × 1 px; nothing a person could aim at.
    if (r.width < 4 || r.height < 4) return false;
    return getComputedStyle(el).visibility !== 'hidden';
  });
}

/** Where the D-pad may go: an open modal dialog or open menu keeps the focus inside. */
function scopeOf(doc: Document): ParentNode {
  const dialogs = doc.querySelectorAll<HTMLDialogElement>('dialog[open]');
  const dialog = dialogs[dialogs.length - 1];
  if (dialog) return dialog;
  const active = doc.activeElement;
  const menu = active?.closest('[data-back-closes]');
  return menu ?? doc;
}

export interface SpatialNavOptions {
  /** Where the focus goes when nothing has it (start, or the focused control went away). */
  start: () => HTMLElement | null;
}

/**
 * Moves the focus with the arrow keys. Listens last (bubbling, on the window), so every other
 * handler had its turn. Returns the function that removes it again.
 */
export function installSpatialNav(win: Window, options: SpatialNavOptions): () => void {
  const doc = win.document;
  /** Where the focus was last: the next arrow key starts there if the control is gone. */
  let last: Box | null = null;

  const remember = (e: FocusEvent) => {
    if (e.target instanceof HTMLElement) last = boxOf(e.target);
  };

  const move = (el: HTMLElement) => {
    if (isTextEntry(el)) holdKeyboard(win, el);
    el.focus({ preventScroll: true });
    // Nearest, so the list scrolls only as far as needed; CSS adds a margin around the focus.
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const onKeydown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const active = doc.activeElement as HTMLElement | null;
    const lost = !active || active === doc.body || active === doc.documentElement;

    if (e.key === 'Enter' && !lost && active instanceof HTMLInputElement) {
      if (active.type === 'checkbox' || active.type === 'radio') {
        e.preventDefault();
        active.click();
      }
      return;
    }

    const dir = directionOf(e.key);
    if (!dir) return;
    if (!lost && ownsKey(active, dir)) return;

    const scope = scopeOf(doc);
    const candidates = focusables(scope).filter((el) => el !== active);
    let target: HTMLElement | null;
    if (lost || !(scope as Node).contains(active)) {
      // Nothing focused: continue from where the focus was, else from the start control.
      target = last ? pickNearest(last, candidates) : (options.start() ?? candidates[0] ?? null);
    } else {
      const from = boxOf(active);
      target = pickNext(
        from,
        dir,
        candidates.map((item) => ({ item, box: boxOf(item) })),
      );
    }
    if (!target) return;
    e.preventDefault();
    move(target);
  };

  win.addEventListener('keydown', onKeydown);
  doc.addEventListener('focusin', remember);
  return () => {
    win.removeEventListener('keydown', onKeydown);
    doc.removeEventListener('focusin', remember);
  };
}

const HELD = 'data-keyboard-held';

function isTextEntry(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
  return (
    el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_TYPES.has(el.type))
  );
}

/**
 * The web view opens the on-screen keyboard when a text field takes the focus. `inputmode="none"`
 * keeps it closed for that moment; two frames later the field gets its own mode back, and the
 * keyboard stays closed until OK opens it.
 */
function holdKeyboard(win: Window, el: HTMLElement) {
  if (el.hasAttribute(HELD)) return;
  el.setAttribute(HELD, el.getAttribute('inputmode') ?? '');
  el.setAttribute('inputmode', 'none');
  const release = () => releaseKeyboard(el);
  el.addEventListener('blur', release, { once: true });
  win.requestAnimationFrame(() => win.requestAnimationFrame(release));
}

function releaseKeyboard(el: HTMLElement) {
  const mode = el.getAttribute(HELD);
  if (mode === null) return;
  el.removeAttribute(HELD);
  if (mode) el.setAttribute('inputmode', mode);
  else el.removeAttribute('inputmode');
}

/** Closest control to a box in any direction (for a focus that went away). */
function pickNearest(from: Box, candidates: HTMLElement[]): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const el of candidates) {
    const box = boxOf(el);
    const d =
      gap(from.left, from.right, box.left, box.right) +
      gap(from.top, from.bottom, box.top, box.bottom);
    if (d < bestDistance) {
      best = el;
      bestDistance = d;
    }
  }
  return best;
}
