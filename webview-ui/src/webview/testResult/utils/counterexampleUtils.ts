import { sortCounterexampleNodes } from './counterexampleSort';

import type { CounterexampleSort } from './counterexampleSort';

export type CounterexampleRow = {
  id: string;
  name: string;
  type: string;
  depth: number;
  cells: Array<string>;
  isExpandable: boolean;
  isExpanded: boolean;
  isByteString: boolean;
  // Set on search results: the parents, nearest first ("Root" for a top-level variable)
  path?: string;
};

// One variable or field across all steps. A value is undefined when the step does not use it
type CounterexampleNode = {
  name: string;
  type: string;
  values: Array<CounterexampleValue | undefined>;
};

const EMPTY_CELL = '-';
const ELLIPSIS = '…';
// Characters kept after the ellipsis when a byte string is cut off in the middle
const BYTE_STRING_TAIL_LENGTH = 6;

// Lean types whose values are hex-encoded byte strings. A placeholder until the CLI fixes its type names
const BYTE_STRING_TYPES = new Set([
  'ByteString', 'CurrencySymbol', 'TokenName', 'v3.TxId', 'v3.PubKeyHash', 'v3.ScriptHash', 'v3.DatumHash'
]);

/**
 * Formats a count with a singular or plural noun, e.g. "1 field" or "3 fields".
 */
const pluralize = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * Names Plutus Data children by position, since Data carries no field names.
 */
const toDataFields = (values: Array<PlutusData>): Array<CounterexampleField> => {
  const fields: Array<CounterexampleField> = [];
  for (const [index, value] of values.entries()) {
    fields.push({ name: `[${index}]`, type: 'Data', value });
  }
  return fields;
};

/**
 * Turns Plutus Data map entries into key/value pairs, the same shape the mock uses for Lean maps.
 */
const toDataEntries = (entries: Array<{ k: PlutusData; v: PlutusData }>): Array<CounterexampleField> => {
  const fields: Array<CounterexampleField> = [];
  for (const [index, { k, v }] of entries.entries()) {
    fields.push({ name: `[${index}]`, type: 'Data × Data', value: { fields: [
      { name: 'key', type: 'Data', value: k },
      { name: 'value', type: 'Data', value: v }
    ] } });
  }
  return fields;
};

/**
 * Checks whether a value is a Plutus Data constructor. Every value inherits a `constructor`,
 * so only a numeric one marks Plutus Data (Lean constructors use a name).
 */
const isDataConstructor = (value: CounterexampleValue): value is { constructor: number; fields: Array<PlutusData> } =>
  typeof value.constructor === 'number';

/**
 * Lists the children one level deep of an iterable value, or undefined for a primitive value.
 */
export const getCounterexampleChildren = (value: CounterexampleValue): Array<CounterexampleField> | undefined => {
  if (typeof value === 'string' || typeof value === 'boolean' || 'int' in value || 'bytes' in value) return undefined;
  if ('list' in value) return toDataFields(value.list);
  if ('map' in value) return toDataEntries(value.map);
  if ('items' in value) return value.items;
  if (isDataConstructor(value)) return toDataFields(value.fields);
  return value.fields;
};

/**
 * Shows a primitive value as text, and an iterable value as the number of its children one level deep.
 */
export const formatCounterexampleValue = (value: CounterexampleValue): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return String(value);
  if ('int' in value) return value.int;
  if ('bytes' in value) return value.bytes;
  if ('list' in value) return pluralize(value.list.length, 'item');
  if ('map' in value) return pluralize(value.map.length, 'item');
  if ('items' in value) return pluralize(value.items.length, 'item');
  // `constructor` is a string for Lean constructors, a number for Plutus Data, and Object for structures.
  if (typeof value.constructor === 'string' && value.fields.length === 0) return value.constructor;
  return pluralize(value.fields.length, 'field');
};

/**
 * Merges the fields of each step into one node per name, in order of first appearance.
 * Discarded variables keep their row but have no value in that step.
 */
const mergeNodes = (
  columns: Array<Array<CounterexampleField & { discarded?: boolean }> | undefined>
): Array<CounterexampleNode> => {
  const nodes = new Map<string, CounterexampleNode>();
  for (const [column, fields] of columns.entries()) {
    for (const { name, type, value, discarded } of fields ?? []) {
      let node = nodes.get(name);
      if (node === undefined) {
        node = { name, type, values: new Array<CounterexampleValue | undefined>(columns.length).fill(undefined) };
        nodes.set(name, node);
      }
      node.values[column] = discarded ? undefined : value;
    }
  }
  return [...nodes.values()];
};

/**
 * Formats one step's value of a node, or "-" when the step does not use it.
 */
const formatCell = (value: CounterexampleValue | undefined): string =>
  value === undefined ? EMPTY_CELL : formatCounterexampleValue(value);

/**
 * Lists one step's children of a node, or undefined when the step has none.
 */
const getChildren = (value: CounterexampleValue | undefined): Array<CounterexampleField> | undefined =>
  value === undefined ? undefined : getCounterexampleChildren(value);

/**
 * Checks whether a value is a Plutus Data byte string.
 */
const isDataBytes = (value: CounterexampleValue | undefined): boolean =>
  typeof value === 'object' && 'bytes' in value;

/**
 * Checks whether a node holds byte strings, either by its type or as Plutus Data bytes.
 */
const isByteStringNode = (node: CounterexampleNode): boolean =>
  BYTE_STRING_TYPES.has(node.type) || node.values.some(isDataBytes);

/**
 * Checks whether any step has at least one child to show.
 */
const hasChildren = (fields: Array<CounterexampleField> | undefined): boolean => (fields?.length ?? 0) > 0;

/**
 * Appends the rows of nodes and, for expanded nodes, their children below them.
 */
const appendRows = (
  rows: Array<CounterexampleRow>,
  nodes: Array<CounterexampleNode>,
  parentId: string | undefined,
  depth: number,
  isRowExpanded: (id: string) => boolean
): void => {
  for (const node of nodes) {
    const id = parentId === undefined ? node.name : `${parentId}/${node.name}`;
    const children = node.values.map(getChildren);
    const isExpandable = children.some(hasChildren);
    const isExpanded = isExpandable && isRowExpanded(id);
    rows.push({
      id, name: node.name, type: node.type, depth, cells: node.values.map(formatCell),
      isExpandable, isExpanded, isByteString: isByteStringNode(node)
    });
    if (isExpanded) appendRows(rows, mergeNodes(children), id, depth + 1, isRowExpanded);
  }
};

/**
 * Lists the variables of a step.
 */
const getVariables = (step: CounterexampleStep): Array<CounterexampleVariable> => step.variables;

/**
 * Lists the visible table rows: every variable once, followed by the children of expanded rows.
 * The sort orders only the variables. Children keep their order below their parent.
 * Row ids are the slash-separated path of names from the variable, e.g. "scriptContext/scriptContextTxInfo".
 */
export const getCounterexampleRows = (
  steps: Array<CounterexampleStep>,
  expandedIds: ReadonlySet<string>,
  sort: CounterexampleSort = 'trace-order'
): Array<CounterexampleRow> => {
  const rows: Array<CounterexampleRow> = [];
  const nodes = sortCounterexampleNodes(mergeNodes(steps.map(getVariables)), sort);
  appendRows(rows, nodes, undefined, 0, expandedIds.has.bind(expandedIds));
  return rows;
};

/**
 * Treats every row as expanded.
 */
const isAnyRowExpanded = (): boolean => true;

/**
 * Checks whether a row id is the root row or one of the rows below it.
 */
const isInSubtree = (id: string, rootId: string): boolean => id === rootId || id.startsWith(`${rootId}/`);

/**
 * Lists the ids of every row with children at any depth, to expand the whole table,
 * or only the given row and the rows below it.
 */
export const getExpandableRowIds = (steps: Array<CounterexampleStep>, rootId?: string): Array<string> => {
  const rows: Array<CounterexampleRow> = [];
  appendRows(rows, mergeNodes(steps.map(getVariables)), undefined, 0, isAnyRowExpanded);
  const ids: Array<string> = [];
  for (const row of rows) {
    if (row.isExpandable && (rootId === undefined || isInSubtree(row.id, rootId))) ids.push(row.id);
  }
  return ids;
};

/**
 * Removes a row and every row below it from a set of expanded row ids.
 */
export const removeSubtreeIds = (ids: ReadonlySet<string>, rootId: string): ReadonlySet<string> => {
  const next = new Set<string>();
  for (const id of ids) {
    if (!isInSubtree(id, rootId)) next.add(id);
  }
  return next;
};

/**
 * Cuts a value off in the middle so it fits a width, keeping as much of its start as fits plus its last
 * characters, e.g. "7ae3b0c442…52b855". Returns the value unchanged when it already fits.
 */
export const truncateMiddle = (value: string, width: number, measure: (text: string) => number): string => {
  if (value.length <= BYTE_STRING_TAIL_LENGTH + 1 || measure(value) <= width) return value;
  const tail = value.slice(-BYTE_STRING_TAIL_LENGTH);
  let low = 0;
  let high = value.length - BYTE_STRING_TAIL_LENGTH - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(`${value.slice(0, middle)}${ELLIPSIS}${tail}`) <= width) low = middle;
    else high = middle - 1;
  }
  return `${value.slice(0, low)}${ELLIPSIS}${tail}`;
};
