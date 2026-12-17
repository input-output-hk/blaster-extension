// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import TableFilter from './TableFilter';

/** Returns the filter button. */
const getButton = (): HTMLElement => screen.getByRole('button', { name: 'More Filters...' });

/** Lists the open menu's options with their checked state. */
const getOptions = (): Array<[string | null, string | null]> => screen.queryAllByRole('menuitemcheckbox')
  .map(option => [option.textContent, option.getAttribute('aria-checked')]);

describe('TableFilter', () => {
  test('opens with both options, none checked without a filter', () => {
    render(<TableFilter filter={null} onToggleFilter={vi.fn()} />);
    expect(getOptions()).toEqual([]);
    fireEvent.click(getButton());
    expect(getOptions()).toEqual([['Hide Non-Discarded', 'false'], ['Hide Discarded', 'false']]);
  });

  test('checks only the active option', () => {
    render(<TableFilter filter="hide-discarded" onToggleFilter={vi.fn()} />);
    fireEvent.click(getButton());
    expect(getOptions()).toEqual([['Hide Non-Discarded', 'false'], ['Hide Discarded', 'true']]);
  });

  test('reports the picked option and closes the menu', () => {
    const onToggleFilter = vi.fn();
    render(<TableFilter filter={null} onToggleFilter={onToggleFilter} />);
    for (const [name, option] of [['Hide Non-Discarded', 'hide-non-discarded'], ['Hide Discarded', 'hide-discarded']]) {
      fireEvent.click(getButton());
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name }));
      expect(onToggleFilter).toHaveBeenLastCalledWith(option);
      expect(getOptions()).toEqual([]);
    }
  });

  test('closes on the button, an outside click and Escape', () => {
    render(<TableFilter filter={null} onToggleFilter={vi.fn()} />);
    fireEvent.click(getButton());
    fireEvent.click(getButton());
    expect(getOptions()).toEqual([]);
    fireEvent.click(getButton());
    fireEvent.click(document.body);
    expect(getOptions()).toEqual([]);
    fireEvent.click(getButton());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(getOptions()).toEqual([]);
  });
});
