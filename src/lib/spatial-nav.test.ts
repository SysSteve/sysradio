// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installSpatialNav, ownsKey, pickNext, type Box, type Direction } from './spatial-nav';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe('pickNext (geometry)', () => {
  // A TV screen: player column on the left, list on the right.
  const play = box(100, 250, 52, 52);
  const prev = box(40, 254, 44, 44);
  const next = box(168, 254, 44, 44);
  const volume = box(40, 320, 300, 44);
  const tab = box(420, 40, 120, 44);
  const row1 = box(420, 100, 400, 56);
  const row2 = box(420, 160, 400, 56);
  const row3 = box(420, 240, 400, 56);
  const star3 = box(830, 246, 44, 44);
  const all = { play, prev, next, volume, tab, row1, row2, row3, star3 };
  const items = Object.entries(all).map(([item, b]) => ({ item, box: b }));
  const go = (from: keyof typeof all, dir: Direction) =>
    pickNext(
      all[from],
      dir,
      items.filter((c) => c.item !== from),
    );

  it('stays in the row: left and right between the transport buttons', () => {
    expect(go('play', 'left')).toBe('prev');
    expect(go('play', 'right')).toBe('next');
    expect(go('prev', 'left')).toBeNull();
  });

  it('moves down within the column before jumping across', () => {
    expect(go('play', 'down')).toBe('volume');
    expect(go('row1', 'down')).toBe('row2');
    expect(go('row2', 'up')).toBe('row1');
    expect(go('row1', 'up')).toBe('tab');
  });

  it('crosses to the other column at the same height', () => {
    expect(go('next', 'right')).toBe('row3');
    expect(go('row3', 'left')).toBe('next');
    expect(go('row3', 'right')).toBe('star3');
  });

  it('a neighbour in the same row is never "below"', () => {
    expect(go('prev', 'down')).toBe('volume');
  });

  it('at the end of a column, goes on to whatever lies below', () => {
    expect(go('row3', 'down')).toBe('volume');
    expect(go('star3', 'right')).toBeNull();
  });
});

describe('pickNext (cover shelf grid)', () => {
  // Tabs on top, a shelf of three columns and two rows below (tiles 100 wide, 12 apart).
  const tab = box(24, 20, 120, 44);
  const tile = (col: number, row: number) => box(24 + col * 112, 100 + row * 160, 100, 140);
  const tiles = {
    a1: tile(0, 0),
    b1: tile(1, 0),
    c1: tile(2, 0),
    a2: tile(0, 1),
    b2: tile(1, 1),
    c2: tile(2, 1),
  };
  const all = { tab, ...tiles };
  const items = Object.entries(all).map(([item, b]) => ({ item, box: b }));
  const go = (from: keyof typeof all, dir: Direction) =>
    pickNext(
      all[from],
      dir,
      items.filter((c) => c.item !== from),
    );

  it('grid moves in two dimensions and up from the first row reaches the tabs', () => {
    expect(go('a1', 'right')).toBe('b1');
    expect(go('b1', 'down')).toBe('b2');
    expect(go('c2', 'left')).toBe('b2');
    expect(go('b2', 'up')).toBe('b1');
    expect(go('a1', 'up')).toBe('tab');
    expect(go('b1', 'up')).toBe('tab');
    expect(go('c1', 'up')).toBe('tab');
    expect(go('a2', 'down')).toBeNull();
  });
});

describe('ownsKey (exceptions)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('a horizontal slider keeps left and right, up and down move on', () => {
    const range = Object.assign(document.createElement('input'), { type: 'range' });
    document.body.append(range);
    expect(ownsKey(range, 'left')).toBe(true);
    expect(ownsKey(range, 'right')).toBe(true);
    expect(ownsKey(range, 'up')).toBe(false);
    expect(ownsKey(range, 'down')).toBe(false);
  });

  it('a vertical slider keeps up and down', () => {
    const range = Object.assign(document.createElement('input'), { type: 'range' });
    range.setAttribute('aria-orientation', 'vertical');
    document.body.append(range);
    expect(ownsKey(range, 'up')).toBe(true);
    expect(ownsKey(range, 'left')).toBe(false);
  });

  it('a text field keeps the caret keys until the caret stands at the end', () => {
    const input = Object.assign(document.createElement('input'), { type: 'search', value: 'jazz' });
    document.body.append(input);
    input.setSelectionRange(2, 2);
    expect(ownsKey(input, 'left')).toBe(true);
    expect(ownsKey(input, 'right')).toBe(true);
    expect(ownsKey(input, 'down')).toBe(false);
    input.setSelectionRange(0, 0);
    expect(ownsKey(input, 'left')).toBe(false);
    input.setSelectionRange(4, 4);
    expect(ownsKey(input, 'right')).toBe(false);
    input.setSelectionRange(0, 4);
    expect(ownsKey(input, 'right')).toBe(true);
  });

  it('a list box keeps up and down, a closed drop-down none (OK opens it)', () => {
    const list = document.createElement('select');
    list.size = 4;
    const menu = document.createElement('select');
    expect(ownsKey(list, 'down')).toBe(true);
    expect(ownsKey(list, 'right')).toBe(false);
    expect(ownsKey(menu, 'down')).toBe(false);
  });

  it('plain buttons own no arrow key', () => {
    expect(ownsKey(document.createElement('button'), 'down')).toBe(false);
  });
});

describe('installSpatialNav', () => {
  let remove: () => void;

  /** Buttons with fixed boxes (jsdom has no layout). */
  function layout(html: string) {
    document.body.innerHTML = html;
    for (const el of document.querySelectorAll<HTMLElement>('[data-box]')) {
      const [l, t, w, h] = el.dataset.box!.split(',').map(Number) as [
        number,
        number,
        number,
        number,
      ];
      el.getBoundingClientRect = () =>
        ({ left: l, top: t, width: w, height: h, right: l + w, bottom: t + h }) as DOMRect;
      el.scrollIntoView = () => {};
    }
  }

  const press = (key: string, target: EventTarget = document.activeElement ?? document.body) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };

  beforeEach(() => {
    layout(`
      <button id="a" data-box="0,0,100,40">A</button>
      <button id="b" data-box="0,60,100,40">B</button>
      <button id="c" data-box="120,0,100,40">C</button>
      <button id="off" data-box="120,60,100,40" disabled>off</button>
      <button id="roving" data-box="120,120,100,40" tabindex="-1">roving</button>
    `);
    remove = installSpatialNav(window, { start: () => document.getElementById('a') });
  });

  afterEach(() => remove());

  const focused = () => document.activeElement?.id;

  it('moves the focus and takes the key', () => {
    document.getElementById('a')!.focus();
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(focused()).toBe('b');
    press('ArrowUp');
    press('ArrowRight');
    expect(focused()).toBe('c');
  });

  it('skips disabled controls and roving tab stops', () => {
    document.getElementById('c')!.focus();
    press('ArrowDown');
    expect(focused()).toBe('b');
    document.getElementById('b')!.remove();
    document.getElementById('c')!.focus();
    const e = press('ArrowDown');
    expect(focused()).toBe('c');
    expect(e.defaultPrevented).toBe(false);
  });

  it('leaves keys alone that another handler took', () => {
    const a = document.getElementById('a')!;
    a.addEventListener('keydown', (e) => e.preventDefault());
    a.focus();
    press('ArrowDown');
    expect(focused()).toBe('a');
  });

  it('never touches media keys', () => {
    document.getElementById('a')!.focus();
    for (const key of ['MediaTrackNext', 'MediaPlayPause', 'MediaTrackPrevious'])
      expect(press(key).defaultPrevented).toBe(false);
    expect(focused()).toBe('a');
  });

  it('starts at the start control when nothing has the focus', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    press('ArrowDown', document.body);
    expect(focused()).toBe('a');
  });

  it('continues next to a control that went away', () => {
    document.getElementById('b')!.focus();
    document.getElementById('b')!.remove();
    press('ArrowUp', document.body);
    expect(focused()).toBe('a');
  });

  it('ticks a switch with OK (Enter)', () => {
    layout('<input id="s" type="checkbox" role="switch" data-box="0,0,44,26">');
    const s = document.getElementById('s') as HTMLInputElement;
    s.focus();
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(s.checked).toBe(true);
  });

  it('skips what sits in a closed <details>, but not its summary', () => {
    layout(`
      <details>
        <summary id="sum" data-box="0,0,200,44">Filter</summary>
        <select id="hidden" data-box="0,50,200,44"></select>
      </details>
      <button id="below" data-box="0,120,200,44">below</button>
    `);
    document.getElementById('sum')!.focus();
    press('ArrowDown');
    expect(focused()).toBe('below');
    press('ArrowUp');
    expect(focused()).toBe('sum');
  });

  it('a text field reached with the D-pad holds the keyboard back for a moment', async () => {
    layout(`
      <button id="above" data-box="0,0,200,44">above</button>
      <input id="field" type="search" inputmode="search" data-box="0,60,200,44">
    `);
    const field = document.getElementById('field') as HTMLInputElement;
    document.getElementById('above')!.focus();
    press('ArrowDown');
    expect(focused()).toBe('field');
    expect(field.getAttribute('inputmode')).toBe('none');
    // Two frames later the field has its own mode again (OK then opens the keyboard).
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(field.getAttribute('inputmode')).toBe('search');
    expect(field.hasAttribute('data-keyboard-held')).toBe(false);
  });

  it('the keyboard mode comes back at once when the focus leaves', () => {
    layout(`
      <input id="field" type="text" data-box="0,0,200,44">
      <button id="below" data-box="0,60,200,44">below</button>
    `);
    const field = document.getElementById('field') as HTMLInputElement;
    document.getElementById('below')!.focus();
    press('ArrowUp');
    expect(field.getAttribute('inputmode')).toBe('none');
    press('ArrowDown');
    expect(focused()).toBe('below');
    expect(field.hasAttribute('inputmode')).toBe(false);
  });

  it('keeps the focus inside an open dialog', () => {
    layout(`
      <button id="out" data-box="0,100,100,40">out</button>
      <dialog open><button id="in1" data-box="0,0,100,40">1</button></dialog>
    `);
    document.getElementById('in1')!.focus();
    press('ArrowDown');
    expect(focused()).toBe('in1');
  });
});
