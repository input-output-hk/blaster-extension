import { describe, expect, it } from 'vitest';

import { applySuggestion, getRowPath, getSearchValues, getSuggestions, matchesQuery, parseSearch, searchRows, tokenizeSearch } from './counterexampleSearch';

import type { CounterexampleRow } from './counterexampleUtils';
import type { SearchToken, SearchValues } from './counterexampleSearch';

/** Builds a table row with defaults for the fields search doesn't read. */
const makeRow = (id: string, type: string, depth = 0): CounterexampleRow => ({
  id, name: id.split('/').at(-1) ?? id, type, depth, cells: [],
  isExpandable: false, isExpanded: false, isByteString: false
});

const values: SearchValues = { name: ['bar', 'foo', 'foobar'], type: ['Integer', 'List Integer'] };

/** Lists the labels of the suggestions with the cursor at the end of the text. */
const labelsAt = (text: string): Array<string> => getSuggestions(text, text.length, values).map(s => s.label);

describe('parseSearch', () => {
  it('ignores text without a prefix', () => {
    expect(parseSearch('datum')).toEqual({ names: [], types: [] });
  });

  it('splits terms on commas, with or without spaces', () => {
    expect(parseSearch('name: foo,bar')).toEqual(parseSearch('name: foo, bar'));
    expect(parseSearch('name: foo , bar,')).toEqual({ names: ['foo', 'bar'], types: [] });
  });

  it('reads both prefixes, in any order and case, with spaces inside type terms', () => {
    expect(parseSearch('Type: List Integer name: a')).toEqual({ names: ['a'], types: ['list integer'] });
  });

  it('counts each prefix once', () => {
    expect(parseSearch('name: a name: b')).toEqual({ names: ['a'], types: [] });
  });

  it('does not treat a prefix inside a word as a prefix', () => {
    expect(parseSearch('rename: a')).toEqual({ names: [], types: [] });
  });
});

describe('matchesQuery', () => {
  it('matches substrings, ignoring case', () => {
    expect(matchesQuery({ name: 'FooBar', type: 'Integer' }, parseSearch('name: foo'))).toBe(true);
  });

  it('ORs terms of one kind and ANDs the two kinds', () => {
    const query = parseSearch('name: foo, baz type: Int');
    expect(matchesQuery({ name: 'baz', type: 'Integer' }, query)).toBe(true);
    expect(matchesQuery({ name: 'baz', type: 'Bool' }, query)).toBe(false);
    expect(matchesQuery({ name: 'qux', type: 'Integer' }, query)).toBe(false);
  });
});

describe('getRowPath', () => {
  it('lists the parents nearest first, joined by dots', () => {
    expect(getRowPath('scriptContext/txInfo/fee')).toBe('txInfo.scriptContext');
  });

  it('says Root for a top-level variable', () => {
    expect(getRowPath('fee')).toBe('Root');
  });
});

describe('searchRows', () => {
  const rows = [
    makeRow('fee', 'Int'),
    makeRow('ctx', 'ScriptContext'),
    makeRow('ctx/txInfo', 'TxInfo', 1),
    makeRow('ctx/txInfo/fee', 'Int', 2)
  ];

  it('finds rows at any depth and shows them flat with their path', () => {
    expect(searchRows(rows, parseSearch('name: fee'))).toEqual([
      { ...rows[0], path: 'Root' },
      { ...rows[3], depth: 0, path: 'txInfo.ctx' }
    ]);
  });

  it('shows a matching parent without its children', () => {
    const parent = { ...rows[1], isExpandable: true, isExpanded: true };
    const result = searchRows([parent, rows[2]], parseSearch('name: ctx'));
    expect(result).toEqual([{ ...parent, isExpandable: false, isExpanded: false, path: 'Root' }]);
  });

  it('ANDs name and type on nested rows too', () => {
    expect(searchRows(rows, parseSearch('name: fee type: Bool'))).toEqual([]);
  });

  it('returns the rows unchanged when the search has no terms', () => {
    expect(searchRows(rows, parseSearch('name:'))).toBe(rows);
  });
});

describe('getSearchValues', () => {
  it('lists distinct, sorted names and types of all rows, nested included', () => {
    const rows = [makeRow('fee', 'Int'), makeRow('ctx', 'ScriptContext'), makeRow('ctx/fee', 'Int', 1)];
    expect(getSearchValues(rows)).toEqual({ name: ['ctx', 'fee'], type: ['Int', 'ScriptContext'] });
  });
});

describe('getSuggestions', () => {
  it('offers both prefixes on an empty field', () => {
    expect(labelsAt('')).toEqual(['name:', 'type:']);
  });

  it('offers nothing right after a prefix', () => {
    expect(labelsAt('name: ')).toEqual([]);
  });

  it('offers the values not typed yet right after a comma, with or without a space', () => {
    expect(labelsAt('name: foo,')).toEqual(['bar', 'foobar']);
    expect(labelsAt('name: foo, ')).toEqual(['bar', 'foobar']);
  });

  it('autocompletes names by substring while typing a name term', () => {
    expect(labelsAt('name: oo')).toEqual(['foo', 'foobar']);
    expect(labelsAt('name: foo,ba')).toEqual(['bar', 'foobar']);
  });

  it('autocompletes types with spaces', () => {
    expect(labelsAt('type: List In')).toEqual(['List Integer']);
  });

  it('offers only the unused prefix after a finished term and a space', () => {
    expect(labelsAt('name: foo ')).toEqual(['type:']);
    expect(labelsAt('name: foo ty')).toEqual(['type:']);
  });
});

describe('applySuggestion', () => {
  it('replaces the typed part and puts the cursor after it', () => {
    const [suggestion] = getSuggestions('name: foo ty', 12, values);
    expect(applySuggestion('name: foo ty', suggestion)).toEqual({ text: 'name: foo type: ', cursor: 16 });
  });

  it('inserts a picked value in place of the typed term', () => {
    const [suggestion] = getSuggestions('type: List In', 13, values);
    expect(applySuggestion('type: List In', suggestion)).toEqual({ text: 'type: List Integer', cursor: 18 });
  });
});

describe('tokenizeSearch', () => {
  const names = ['foobar', 'ownerHash'];

  /** Joins the token texts back into one string. */
  const join = (tokens: Array<SearchToken>): string => tokens.map(token => token.text).join('');

  /** Lists the texts of the valid tokens. */
  const validTexts = (tokens: Array<SearchToken>): Array<string> =>
    tokens.filter(token => token.isValid).map(token => token.text);

  it('keeps the exact text', () => {
    const text = 'x name: foo ,  Owner, qux type: List Integer name: bar';
    expect(join(tokenizeSearch(text, names))).toBe(text);
  });

  it('marks name terms that match a known name, by substring and any case', () => {
    expect(validTexts(tokenizeSearch('name: foo, OWNERhash, qux', names))).toEqual(['foo', 'OWNERhash']);
  });

  it('never marks type terms, repeated prefixes or text without a prefix', () => {
    expect(validTexts(tokenizeSearch('foo type: foobar name: qux name: foo', names))).toEqual([]);
  });
});
