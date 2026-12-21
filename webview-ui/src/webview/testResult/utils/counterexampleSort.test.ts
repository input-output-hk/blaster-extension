import { describe, expect, test } from 'vitest';
import { sortCounterexampleNodes, sortSearchRows } from './counterexampleSort';

import type { CounterexampleSort } from './counterexampleSort';
import type { CounterexampleRow } from './counterexampleUtils';

type Node = { name: string; type: string; values: Array<unknown> };

/** Builds a node with the given values per step. */
const node = (name: string, type: string, values: Array<unknown>): Node => ({ name, type, values });

/** Lists the names of the nodes or rows in order. */
const names = (items: Array<{ name: string }>): Array<string> => items.map(item => item.name);

/** Builds a flat search row. */
const row = (name: string, type: string): CounterexampleRow => ({
  id: name, name, type, depth: 0, cells: [], isExpandable: false, isExpanded: false, isByteString: false
});

describe('sortCounterexampleNodes', () => {
  const nodes = [
    node('validityStart', 'Int', [undefined, undefined, undefined]),
    node('policyId', 'ByteString', [undefined, undefined, 'ab']),
    node('flag', 'Bool', [false, undefined, undefined]),
    node('message', 'String', ['', '', '']),
    node('datum', 'Data', [undefined, undefined, undefined])
  ];

  test('keeps the trace order', () => {
    expect(names(sortCounterexampleNodes(nodes, 'trace-order'))).toEqual(
      ['validityStart', 'policyId', 'flag', 'message', 'datum']
    );
  });

  test('puts fully discarded nodes first, keeping partial discards, falsy values and trace order intact', () => {
    expect(names(sortCounterexampleNodes(nodes, 'discarded'))).toEqual(
      ['validityStart', 'datum', 'policyId', 'flag', 'message']
    );
  });

  test('sorts by name ignoring case, keeping the trace order for equal names', () => {
    const items = [node('b', 'X', []), node('Alpha', 'Y', []), node('a', 'Z', []), node('Beta', 'W', [])];
    expect(sortCounterexampleNodes(items, 'name-asc')).toEqual([items[2], items[1], items[0], items[3]]);
    const ties = [node('a', 'first', []), node('A', 'second', [])];
    expect(sortCounterexampleNodes(ties, 'name-asc')).toEqual(ties);
  });

  test('sorts by type, then by name, keeping the trace order for the rest', () => {
    const items = [
      node('isSignedByOwn', 'Bool', []),
      node('fee', 'Int', []),
      node('invariantHolds', 'Bool', []),
      node('balance', 'int', []),
      node('Fee', 'Int', [])
    ];
    expect(names(sortCounterexampleNodes(items, 'type-asc'))).toEqual(
      ['invariantHolds', 'isSignedByOwn', 'balance', 'fee', 'Fee']
    );
  });

  test('returns an empty list for no nodes', () => {
    const sorts: Array<CounterexampleSort> = ['trace-order', 'discarded', 'name-asc', 'type-asc'];
    for (const sort of sorts) {
      expect(sortCounterexampleNodes([], sort)).toEqual([]);
    }
  });

  test('does not change the input', () => {
    const items = [node('b', 'Y', [undefined]), node('a', 'X', ['1'])];
    const copy = [...items];
    for (const sort of ['trace-order', 'discarded', 'name-asc', 'type-asc'] as Array<CounterexampleSort>) {
      sortCounterexampleNodes(items, sort);
      expect(items).toEqual(copy);
    }
  });
});

describe('sortSearchRows', () => {
  const rows = [row('txInfoFee', 'Lovelace'), row('Datum', 'Data'), row('amount', 'Lovelace'), row('bytes', 'Data')];

  test('sorts the flat matches by name', () => {
    expect(names(sortSearchRows(rows, 'name-asc'))).toEqual(['amount', 'bytes', 'Datum', 'txInfoFee']);
  });

  test('sorts the flat matches by type, then by name', () => {
    expect(names(sortSearchRows(rows, 'type-asc'))).toEqual(['bytes', 'Datum', 'amount', 'txInfoFee']);
  });

  test('leaves the matches unchanged for trace order and discarded', () => {
    expect(sortSearchRows(rows, 'trace-order')).toBe(rows);
    expect(sortSearchRows(rows, 'discarded')).toBe(rows);
  });

  test('does not change the input', () => {
    const copy = [...rows];
    sortSearchRows(rows, 'name-asc');
    expect(rows).toEqual(copy);
  });
});
