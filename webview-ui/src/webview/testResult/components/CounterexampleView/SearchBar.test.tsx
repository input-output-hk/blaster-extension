// @vitest-environment jsdom
import { useState } from 'react';
import { describe, expect, test } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import SearchBar from './SearchBar';

import type { SearchValues } from '../../utils/counterexampleSearch';

const values: SearchValues = { name: ['datum', 'redeemer'], type: ['Integer'] };

/** Renders the search bar with its own text state, like the table does. */
const StatefulSearchBar: React.FC = () => {
  const [text, setText] = useState('');
  return <SearchBar text={text} values={values} onChangeText={setText} />;
};

/** Returns the search input. */
const getInput = (): HTMLInputElement => screen.getByPlaceholderText(/^Search/) as HTMLInputElement;

/** Lists the labels of the open dropdown (every button but the clear button). */
const getOptions = (): Array<string | null> => screen.queryAllByRole('button')
  .filter(button => button.getAttribute('aria-label') !== 'Clear Search')
  .map(button => button.textContent);

describe('SearchBar', () => {
  test('offers both prefixes on focus', () => {
    render(<StatefulSearchBar />);
    fireEvent.focus(getInput());
    expect(getOptions()).toEqual(['name:Search by variable name', 'type:']);
  });

  test('picking a prefix inserts it and closes the list until a term is typed', () => {
    render(<StatefulSearchBar />);
    fireEvent.focus(getInput());
    fireEvent.click(screen.getByText('name:'));
    expect(getInput().value).toBe('name: ');
    expect(getOptions()).toEqual([]);

    fireEvent.change(getInput(), { target: { value: 'name: de', selectionStart: 8 } });
    expect(getOptions()).toEqual(['redeemer']);
  });

  test('Enter picks the highlighted suggestion, Escape closes the list', () => {
    render(<StatefulSearchBar />);
    fireEvent.focus(getInput());
    fireEvent.keyDown(getInput(), { key: 'ArrowDown' });
    fireEvent.keyDown(getInput(), { key: 'Enter' });
    expect(getInput().value).toBe('type: ');

    fireEvent.change(getInput(), { target: { value: 'type: Int', selectionStart: 9 } });
    fireEvent.keyDown(getInput(), { key: 'Escape' });
    expect(getOptions()).toEqual([]);
  });

  test('the clear button shows with text and empties the search', () => {
    render(<StatefulSearchBar />);
    expect(screen.queryByLabelText('Clear Search')).toBeNull();
    fireEvent.change(getInput(), { target: { value: 'name: fee', selectionStart: 9 } });
    fireEvent.click(screen.getByLabelText('Clear Search'));
    expect(getInput().value).toBe('');
  });
});
