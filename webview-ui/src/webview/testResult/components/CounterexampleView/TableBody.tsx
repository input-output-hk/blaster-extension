import { VscodeTableBody } from '@vscode-elements/react-elements';

import TableRow from './TableRow';

import type { CounterexampleRow } from '../../utils/counterexampleUtils';

interface Props {
  rows: Array<CounterexampleRow>;
  fullValueIds: ReadonlySet<string>;
  onToggleRow: (rowId: string) => void;
  onToggleSubtree: (rowId: string) => void;
  onToggleFullValue: (rowId: string) => void;
}

const TableBody: React.FC<Props> = ({ rows, fullValueIds, onToggleRow, onToggleSubtree, onToggleFullValue }) => (
  <VscodeTableBody slot="body" className="flex-1 min-h-0 overflow-y-auto">
    {rows.map((row, index) =>
      <TableRow
        key={row.id}
        row={row}
        index={index}
        isFullValue={fullValueIds.has(row.id)}
        onToggleRow={onToggleRow}
        onToggleSubtree={onToggleSubtree}
        onToggleFullValue={onToggleFullValue}
      />
    )}
  </VscodeTableBody>
);

export default TableBody;
