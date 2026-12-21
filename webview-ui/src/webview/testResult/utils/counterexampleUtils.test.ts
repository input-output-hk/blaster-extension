import { describe, expect, test } from 'vitest';
import { formatCounterexampleValue, getCounterexampleChildren, getCounterexampleRows, getExpandableRowIds, removeSubtreeIds, truncateMiddle } from './counterexampleUtils';

describe('formatCounterexampleValue', () => {
  test('shows primitive values as text', () => {
    expect(formatCounterexampleValue('180000')).toBe('180000');
    expect(formatCounterexampleValue(false)).toBe('false');
    expect(formatCounterexampleValue({ int: '-42' })).toBe('-42');
    expect(formatCounterexampleValue({ bytes: 'e3b0c442' })).toBe('e3b0c442');
  });

  test('shows Plutus Data constructors as their field count', () => {
    expect(formatCounterexampleValue({ constructor: 1, fields: [{ int: '7' }] })).toBe('1 field');
    expect(formatCounterexampleValue({ constructor: 0, fields: [{ int: '1' }, { bytes: '' }] })).toBe('2 fields');
    expect(formatCounterexampleValue({ constructor: 0, fields: [] })).toBe('0 fields');
  });

  test('shows structures and Lean constructors with fields as their field count', () => {
    const field: CounterexampleField = { name: 'txOutRefIdx', type: 'Int', value: '0' };
    expect(formatCounterexampleValue({ fields: [field, field, field] })).toBe('3 fields');
    expect(formatCounterexampleValue({ constructor: 'some', fields: [field] })).toBe('1 field');
  });

  test('shows Lean constructors without fields by name', () => {
    expect(formatCounterexampleValue({ constructor: 'NoOutputDatum', fields: [] })).toBe('NoOutputDatum');
  });

  test('shows lists and maps as their item count', () => {
    const field: CounterexampleField = { name: '[0]', type: 'v3.PubKeyHash', value: 'ab' };
    expect(formatCounterexampleValue({ items: [field] })).toBe('1 item');
    expect(formatCounterexampleValue({ items: [] })).toBe('0 items');
    expect(formatCounterexampleValue({ list: [{ int: '1' }, { int: '2' }] })).toBe('2 items');
    expect(formatCounterexampleValue({ map: [{ k: { int: '1' }, v: { bytes: '' } }] })).toBe('1 item');
  });
});

describe('getCounterexampleChildren', () => {
  test('has no children for primitive values', () => {
    expect(getCounterexampleChildren('1')).toBeUndefined();
    expect(getCounterexampleChildren(true)).toBeUndefined();
    expect(getCounterexampleChildren({ int: '1' })).toBeUndefined();
    expect(getCounterexampleChildren({ bytes: 'ab' })).toBeUndefined();
  });

  test('returns the named fields of structures, Lean constructors and lists', () => {
    const field: CounterexampleField = { name: 'txInfoFee', type: 'v3.Lovelace', value: '180000' };
    expect(getCounterexampleChildren({ fields: [field] })).toEqual([field]);
    expect(getCounterexampleChildren({ constructor: 'some', fields: [field] })).toEqual([field]);
    expect(getCounterexampleChildren({ items: [field] })).toEqual([field]);
  });

  test('names Plutus Data constructor fields and list items by position', () => {
    expect(getCounterexampleChildren({ constructor: 0, fields: [{ int: '7' }, { bytes: '' }] })).toEqual([
      { name: '[0]', type: 'Data', value: { int: '7' } },
      { name: '[1]', type: 'Data', value: { bytes: '' } }
    ]);
    expect(getCounterexampleChildren({ list: [{ int: '1' }] })).toEqual([{ name: '[0]', type: 'Data', value: { int: '1' } }]);
  });

  test('turns Plutus Data map entries into key/value pairs', () => {
    expect(getCounterexampleChildren({ map: [{ k: { int: '1' }, v: { bytes: 'ab' } }] })).toEqual([
      { name: '[0]', type: 'Data × Data', value: { fields: [
        { name: 'key', type: 'Data', value: { int: '1' } },
        { name: 'value', type: 'Data', value: { bytes: 'ab' } }
      ] } }
    ]);
  });
});

describe('getCounterexampleRows', () => {
  const steps: Array<CounterexampleStep> = [
    { stepNumber: 0, variables: [
      { name: 'redeemer', type: 'Data', value: { constructor: 1, fields: [{ int: '5' }] }, discarded: false },
      { name: 'fee', type: 'Int', value: '180000', discarded: false },
      { name: 'policyId', type: 'ByteString', value: 'ab', discarded: true }
    ] },
    { stepNumber: 1, variables: [
      { name: 'redeemer', type: 'Data', value: { constructor: 1, fields: [{ int: '10' }, { bytes: '' }] }, discarded: false },
      { name: 'fee', type: 'Int', value: '214000', discarded: false },
      { name: 'policyId', type: 'ByteString', value: 'ab', discarded: false },
      { name: 'balance', type: 'Int', value: '-3', discarded: false }
    ] }
  ];

  test('lists each variable once in order of first appearance, with a cell per step', () => {
    expect(getCounterexampleRows(steps, new Set())).toEqual([
      { id: 'redeemer', name: 'redeemer', type: 'Data', depth: 0, cells: ['1 field', '2 fields'], isExpandable: true, isExpanded: false, isByteString: false },
      { id: 'fee', name: 'fee', type: 'Int', depth: 0, cells: ['180000', '214000'], isExpandable: false, isExpanded: false, isByteString: false },
      { id: 'policyId', name: 'policyId', type: 'ByteString', depth: 0, cells: ['-', 'ab'], isExpandable: false, isExpanded: false, isByteString: true },
      { id: 'balance', name: 'balance', type: 'Int', depth: 0, cells: ['-', '-3'], isExpandable: false, isExpanded: false, isByteString: false }
    ]);
  });

  test('shows the children of expanded rows below them, merged across steps', () => {
    const rows = getCounterexampleRows(steps, new Set(['redeemer']));
    expect(rows.slice(0, 3)).toEqual([
      { id: 'redeemer', name: 'redeemer', type: 'Data', depth: 0, cells: ['1 field', '2 fields'], isExpandable: true, isExpanded: true, isByteString: false },
      { id: 'redeemer/[0]', name: '[0]', type: 'Data', depth: 1, cells: ['5', '10'], isExpandable: false, isExpanded: false, isByteString: false },
      { id: 'redeemer/[1]', name: '[1]', type: 'Data', depth: 1, cells: ['-', ''], isExpandable: false, isExpanded: false, isByteString: true }
    ]);
    expect(rows[3].id).toBe('fee');
  });

  test('expands nested rows only when every parent is expanded', () => {
    const nested: Array<CounterexampleStep> = [{ stepNumber: 0, variables: [{
      name: 'scriptContext', type: 'v3.ScriptContext', discarded: false, value: { fields: [
        { name: 'scriptContextTxInfo', type: 'v3.TxInfo', value: { fields: [
          { name: 'txInfoFee', type: 'v3.Lovelace', value: '180000' }
        ] } }
      ] }
    }] }];
    expect(getCounterexampleRows(nested, new Set(['scriptContext/scriptContextTxInfo'])).map(row => row.id))
      .toEqual(['scriptContext']);
    expect(getCounterexampleRows(nested, new Set(['scriptContext', 'scriptContext/scriptContextTxInfo'])).map(row => row.id))
      .toEqual(['scriptContext', 'scriptContext/scriptContextTxInfo', 'scriptContext/scriptContextTxInfo/txInfoFee']);
  });

  test('does not make rows without children expandable', () => {
    const empty: Array<CounterexampleStep> = [{ stepNumber: 0, variables: [
      { name: 'signatories', type: 'List v3.PubKeyHash', value: { items: [] }, discarded: false },
      { name: 'datum', type: 'v3.OutputDatum', value: { constructor: 'NoOutputDatum', fields: [] }, discarded: false }
    ] }];
    const rows = getCounterexampleRows(empty, new Set(['signatories', 'datum']));
    expect(rows.map(row => [row.cells[0], row.isExpandable, row.isExpanded])).toEqual([
      ['0 items', false, false],
      ['NoOutputDatum', false, false]
    ]);
  });

  test('marks rows holding byte strings by type or as Plutus Data bytes', () => {
    const values: Array<CounterexampleStep> = [{ stepNumber: 0, variables: [
      { name: 'txId', type: 'v3.TxId', value: 'c4a8', discarded: false },
      { name: 'bytes', type: 'Data', value: { bytes: 'ab' }, discarded: false },
      { name: 'int', type: 'Data', value: { int: '1' }, discarded: false },
      { name: 'message', type: 'String', value: 'cafe', discarded: false }
    ] }];
    expect(getCounterexampleRows(values, new Set()).map(row => row.isByteString)).toEqual([true, true, false, false]);
  });
});

describe('getCounterexampleRows with a sort', () => {
  const steps: Array<CounterexampleStep> = [
    { stepNumber: 0, variables: [
      { name: 'redeemer', type: 'Data', value: { fields: [
        { name: 'zebra', type: 'Int', value: '5' },
        { name: 'alpha', type: 'ByteString', value: 'ab' }
      ] }, discarded: false },
      { name: 'policyId', type: 'ByteString', value: 'ab', discarded: true },
      { name: 'fee', type: 'Int', value: '1', discarded: true }
    ] },
    { stepNumber: 1, variables: [
      { name: 'redeemer', type: 'Data', value: { fields: [
        { name: 'zebra', type: 'Int', value: '6' },
        { name: 'alpha', type: 'ByteString', value: 'cd' }
      ] }, discarded: false },
      { name: 'policyId', type: 'ByteString', value: 'ab', discarded: true },
      { name: 'fee', type: 'Int', value: '2', discarded: true },
      { name: 'balance', type: 'Int', value: '-3', discarded: false }
    ] },
    { stepNumber: 2, variables: [
      { name: 'policyId', type: 'ByteString', value: 'ab', discarded: false }
    ] }
  ];

  test('keeps the trace order by default', () => {
    expect(getCounterexampleRows(steps, new Set()).map(row => row.id)).toEqual(['redeemer', 'policyId', 'fee', 'balance']);
    expect(getCounterexampleRows(steps, new Set(), 'trace-order').map(row => row.id))
      .toEqual(['redeemer', 'policyId', 'fee', 'balance']);
  });

  test('sorts variables that appear in different subsets of steps', () => {
    expect(getCounterexampleRows(steps, new Set(), 'discarded').map(row => row.id))
      .toEqual(['fee', 'redeemer', 'policyId', 'balance']);
    expect(getCounterexampleRows(steps, new Set(), 'name-asc').map(row => row.id))
      .toEqual(['balance', 'fee', 'policyId', 'redeemer']);
    expect(getCounterexampleRows(steps, new Set(), 'type-asc').map(row => row.id))
      .toEqual(['policyId', 'redeemer', 'balance', 'fee']);
  });

  test('keeps the children of an expanded row in their natural order below the sorted parent', () => {
    const rows = getCounterexampleRows(steps, new Set(['redeemer']), 'name-asc');
    expect(rows.map(row => row.id)).toEqual(['balance', 'fee', 'policyId', 'redeemer', 'redeemer/zebra', 'redeemer/alpha']);
    expect(rows.map(row => row.depth)).toEqual([0, 0, 0, 0, 1, 1]);
  });

  test('keeps row ids, cells and expansion state', () => {
    const rows = getCounterexampleRows(steps, new Set(['redeemer']), 'type-asc');
    const redeemer = rows.find(row => row.id === 'redeemer');
    expect(redeemer).toEqual({
      id: 'redeemer', name: 'redeemer', type: 'Data', depth: 0, cells: ['2 fields', '2 fields', '-'],
      isExpandable: true, isExpanded: true, isByteString: false
    });
    expect(rows.find(row => row.id === 'balance')?.isExpanded).toBe(false);
  });
});

describe('truncateMiddle', () => {
  const measure = (text: string): number => text.length * 10;
  const hash = '7ae3b0c442a1f09e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f52b855';

  test('keeps values that fit', () => {
    expect(truncateMiddle(hash, hash.length * 10, measure)).toBe(hash);
  });

  test('keeps as much of the start as fits before the ellipsis and the last 6 characters', () => {
    expect(truncateMiddle(hash, 170, measure)).toBe('7ae3b0c442…52b855');
    expect(truncateMiddle(hash, 179, measure)).toBe('7ae3b0c442…52b855');
    expect(truncateMiddle(hash, 180, measure)).toBe('7ae3b0c442a…52b855');
  });

  test('keeps only the ellipsis and the last 6 characters when nothing else fits', () => {
    expect(truncateMiddle(hash, 20, measure)).toBe('…52b855');
  });

  test('leaves values too short to cut in the middle', () => {
    expect(truncateMiddle('52b855a', 10, measure)).toBe('52b855a');
  });
});

describe('getExpandableRowIds', () => {
  const steps: Array<CounterexampleStep> = [{ stepNumber: 0, variables: [
    { name: 'scriptContext', type: 'v3.ScriptContext', discarded: false, value: { fields: [
      { name: 'scriptContextTxInfo', type: 'v3.TxInfo', value: { fields: [
        { name: 'txInfoFee', type: 'v3.Lovelace', value: '180000' },
        { name: 'txInfoSignatories', type: 'List v3.PubKeyHash', value: { items: [] } }
      ] } },
      { name: 'scriptContextRedeemer', type: 'Data', value: { constructor: 1, fields: [{ list: [{ int: '7' }] }] } }
    ] } },
    { name: 'scriptContextCopy', type: 'Data', value: { list: [{ int: '1' }] }, discarded: false },
    { name: 'fee', type: 'Int', value: '180000', discarded: false }
  ] }];

  test('lists every row with children at any depth', () => {
    expect(getExpandableRowIds(steps)).toEqual([
      'scriptContext',
      'scriptContext/scriptContextTxInfo',
      'scriptContext/scriptContextRedeemer',
      'scriptContext/scriptContextRedeemer/[0]',
      'scriptContextCopy'
    ]);
  });

  test('lists only a row and the rows below it when given a root', () => {
    expect(getExpandableRowIds(steps, 'scriptContext/scriptContextRedeemer')).toEqual([
      'scriptContext/scriptContextRedeemer',
      'scriptContext/scriptContextRedeemer/[0]'
    ]);
    expect(getExpandableRowIds(steps, 'scriptContext')).not.toContain('scriptContextCopy');
  });
});

describe('removeSubtreeIds', () => {
  test('removes a row and the rows below it, but not rows that only share a name prefix', () => {
    const ids = new Set(['scriptContext', 'scriptContext/scriptContextTxInfo', 'scriptContextCopy', 'datum']);
    expect([...removeSubtreeIds(ids, 'scriptContext')]).toEqual(['scriptContextCopy', 'datum']);
  });
});
