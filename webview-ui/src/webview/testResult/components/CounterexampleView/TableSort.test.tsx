// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import TableSort from './TableSort';

/** Returns the sort button. */
const getButton = (): HTMLElement => screen.getByRole('button', { name: 'Sort' });

/** Lists the open menu's options with their checked state. */
const getOptions = (): Array<[string | null, string | null]> => screen.queryAllByRole('menuitemradio')
  .map(option => [option.textContent, option.getAttribute('aria-checked')]);

describe('TableSort', () => {
  test('sets the Sort tooltip content and clears it while the menu is open', () => {
    render(<TableSort sort="trace-order" onChangeSort={vi.fn()} />);
    expect(getButton().getAttribute('data-tooltip-content')).toBe('Sort');
    fireEvent.click(getButton());
    expect(getButton().hasAttribute('data-tooltip-content')).toBe(false);
  });

  test('opens with the four options in order, checking only the active one', () => {
    render(<TableSort sort="name-asc" onChangeSort={vi.fn()} />);
    expect(getOptions()).toEqual([]);
    fireEvent.click(getButton());
    expect(getOptions()).toEqual([
      ['Trace Order', 'false'],
      ['Discarded', 'false'],
      ['Name A-Z', 'true'],
      ['Type A-Z', 'false']
    ]);
  });

  test('reports the picked option and closes the menu', () => {
    const onChangeSort = vi.fn();
    render(<TableSort sort="trace-order" onChangeSort={onChangeSort} />);
    for (const [name, option] of [['Discarded', 'discarded'], ['Name A-Z', 'name-asc'], ['Type A-Z', 'type-asc']]) {
      fireEvent.click(getButton());
      fireEvent.click(screen.getByRole('menuitemradio', { name }));
      expect(onChangeSort).toHaveBeenLastCalledWith(option);
      expect(getOptions()).toEqual([]);
    }
  });

  test('reports the already active option and closes the menu', () => {
    const onChangeSort = vi.fn();
    render(<TableSort sort="type-asc" onChangeSort={onChangeSort} />);
    fireEvent.click(getButton());
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Type A-Z' }));
    expect(onChangeSort).toHaveBeenCalledWith('type-asc');
    expect(getOptions()).toEqual([]);
  });

  test('closes on the button, an outside click, an outside right-click and Escape', () => {
    render(<TableSort sort="trace-order" onChangeSort={vi.fn()} />);
    fireEvent.click(getButton());
    fireEvent.click(getButton());
    expect(getOptions()).toEqual([]);
    fireEvent.click(getButton());
    fireEvent.click(document.body);
    expect(getOptions()).toEqual([]);
    fireEvent.click(getButton());
    fireEvent.contextMenu(document.body);
    expect(getOptions()).toEqual([]);
    fireEvent.click(getButton());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(getOptions()).toEqual([]);
  });
});
