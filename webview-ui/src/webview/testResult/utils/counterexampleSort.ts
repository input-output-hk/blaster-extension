import type { CounterexampleRow } from './counterexampleUtils';

export type CounterexampleSort = 'trace-order' | 'discarded' | 'name-asc' | 'type-asc';

type SortableNode = { name: string; type: string; values: Array<unknown> };

const collator = new Intl.Collator('en', { sensitivity: 'base' });

/**
 * Checks whether a value is undefined.
 */
const isUndefined = (value: unknown): boolean => value === undefined;

/**
 * Checks whether a node has no value in any step, which means every step that lists it discards it.
 */
const isDiscardedNode = (node: SortableNode): boolean => node.values.every(isUndefined);

/**
 * Checks whether a node has a value in at least one step.
 */
const isUsedNode = (node: SortableNode): boolean => !isDiscardedNode(node);

/**
 * Compares two nodes or rows by name, ignoring case.
 */
const compareByName = (a: { name: string }, b: { name: string }): number => collator.compare(a.name, b.name);

/**
 * Compares two nodes or rows by type, ignoring case, then by name.
 */
const compareByType = (a: { name: string; type: string }, b: { name: string; type: string }): number =>
  collator.compare(a.type, b.type) || compareByName(a, b);

/**
 * Sorts the top-level nodes of the table without changing the input. "Discarded" puts the discarded
 * nodes first and keeps the trace order inside both groups.
 */
export const sortCounterexampleNodes = <T extends SortableNode>(nodes: Array<T>, sort: CounterexampleSort): Array<T> => {
  switch (sort) {
    case 'discarded':
      return [...nodes.filter(isDiscardedNode), ...nodes.filter(isUsedNode)];
    case 'name-asc':
      return [...nodes].sort(compareByName);
    case 'type-asc':
      return [...nodes].sort(compareByType);
    default:
      return [...nodes];
  }
};

/**
 * Sorts the flat search results. Only "Name A-Z" and "Type A-Z" reorder them, because the other
 * orders already follow from the sorted top-level rows.
 */
export const sortSearchRows = (rows: Array<CounterexampleRow>, sort: CounterexampleSort): Array<CounterexampleRow> => {
  if (sort === 'name-asc') return [...rows].sort(compareByName);
  if (sort === 'type-asc') return [...rows].sort(compareByType);
  return rows;
};
