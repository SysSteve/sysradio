/**
 * Hardware back button (Android): close what is open, then go to the start tab, then leave.
 * Steps, in order:
 * 1. an open modal dialog closes (own station, licenses);
 * 2. an open menu closes as with Esc (sleep timer, marked with `data-back-closes`);
 * 3. any other tab goes back to favourites;
 * 4. on favourites the app goes to the background (`leave`; nothing where it does not exist).
 */
export function goBack(
  root: Document,
  view: { tab: string; showFavorites: () => void; leave: (() => void) | null },
): 'dialog' | 'menu' | 'tab' | 'leave' | 'none' {
  const dialogs = root.querySelectorAll<HTMLDialogElement>('dialog[open]');
  const dialog = dialogs[dialogs.length - 1];
  if (dialog) {
    dialog.close();
    return 'dialog';
  }
  const menu = root.querySelector<HTMLElement>('[data-back-closes]');
  if (menu) {
    // The menu's own Esc handling closes it and returns the focus to its button.
    const target = root.activeElement ?? root.body;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return 'menu';
  }
  if (view.tab !== 'favorites') {
    view.showFavorites();
    return 'tab';
  }
  if (!view.leave) return 'none';
  view.leave();
  return 'leave';
}
