import { describe, expect, it } from 'vitest';
import { focusAfterRemove, isActionKey } from './shelf';

describe('isActionKey', () => {
  it('ContextMenu opens the actions', () => {
    expect(isActionKey({ key: 'ContextMenu', repeat: false }, 0)).toBe(true);
    expect(isActionKey({ key: 'Menu', repeat: false }, 0)).toBe(true);
  });

  it('a short Enter plays, a long one opens the actions', () => {
    expect(isActionKey({ key: 'Enter', repeat: false }, 0)).toBe(false);
    expect(isActionKey({ key: 'Enter', repeat: true }, 599)).toBe(false);
    expect(isActionKey({ key: 'Enter', repeat: true }, 600)).toBe(true);
  });

  it('no other key opens them', () => {
    expect(isActionKey({ key: 'ArrowRight', repeat: true }, 5000)).toBe(false);
    expect(isActionKey({ key: ' ', repeat: true }, 5000)).toBe(false);
  });
});

describe('focusAfterRemove', () => {
  it('goes to the next tile, the previous for the last, the tabs when empty', () => {
    expect(focusAfterRemove(2, 5)).toBe(2);
    expect(focusAfterRemove(0, 5)).toBe(0);
    expect(focusAfterRemove(4, 5)).toBe(3);
    expect(focusAfterRemove(1, 2)).toBe(0);
    expect(focusAfterRemove(0, 1)).toBe('tabs');
  });
});
