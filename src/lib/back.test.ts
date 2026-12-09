// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { goBack } from './back';

function view(tab = 'favorites', leave: (() => void) | null = null) {
  return { tab, showFavorites: vi.fn(), leave };
}

// jsdom has no dialog methods.
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute('open');
};

describe('back button', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('closes an open dialog first', () => {
    document.body.innerHTML = '<dialog open id="d"></dialog><div data-back-closes></div>';
    const v = view('search');
    expect(goBack(document, v)).toBe('dialog');
    expect(document.querySelector<HTMLDialogElement>('#d')!.open).toBe(false);
    expect(v.showFavorites).not.toHaveBeenCalled();
  });

  it('closes an open menu with Esc', () => {
    document.body.innerHTML = '<div data-back-closes></div>';
    const keys: string[] = [];
    document.addEventListener('keydown', (e) => keys.push(e.key), { once: true });
    const v = view('search');
    expect(goBack(document, v)).toBe('menu');
    expect(keys).toEqual(['Escape']);
    expect(v.showFavorites).not.toHaveBeenCalled();
  });

  it('goes to favourites from any other tab', () => {
    const v = view('settings');
    expect(goBack(document, v)).toBe('tab');
    expect(v.showFavorites).toHaveBeenCalledOnce();
  });

  it('leaves the app from favourites, or does nothing without a way to leave', () => {
    const leave = vi.fn();
    expect(goBack(document, view('favorites', leave))).toBe('leave');
    expect(leave).toHaveBeenCalledOnce();
    expect(goBack(document, view('favorites'))).toBe('none');
  });
});
