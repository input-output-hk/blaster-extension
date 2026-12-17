import { useState } from 'react';
import { VscodeTableRow, VscodeTableCell } from '@vscode-elements/react-elements';

import CellValue from './CellValue';
import RowToggleButton from './RowToggleButton';

import type { CounterexampleRow } from '../../utils/counterexampleUtils';

interface Props {
  row: CounterexampleRow;
  index: number;
  isFullValue: boolean;
  onToggleRow: (rowId: string) => void;
  onToggleSubtree: (rowId: string) => void;
  onToggleFullValue: (rowId: string) => void;
}

const INDENT_PX = 16;

/**
 * Creates a state update that marks a column as cut off or not, keeping the set when nothing changes.
 */
const updateTruncatedColumns = (column: number, isTruncated: boolean) =>
  (columns: ReadonlySet<number>): ReadonlySet<number> => {
    if (columns.has(column) === isTruncated) return columns;
    const next = new Set(columns);
    if (isTruncated) next.add(column);
    else next.delete(column);
    return next;
  };

const TableRow: React.FC<Props> = ({ row, index, isFullValue, onToggleRow, onToggleSubtree, onToggleFullValue }) => {
  const [truncatedColumns, setTruncatedColumns] = useState<ReadonlySet<number>>(new Set());
  const supportingText = row.path === undefined ? row.type : `${row.type} · ${row.path}`;
  const hasFullValueToggle = !row.isExpandable && (truncatedColumns.size > 0 || isFullValue);

  /**
   * Remembers which values of the row are cut off, to offer the full value while any of them is.
   */
  const handleTruncationChange = (column: number, isTruncated: boolean): void => {
    setTruncatedColumns(updateTruncatedColumns(column, isTruncated));
  };

  return (
    <VscodeTableRow
      className={index % 2 === 0 ? 'bg-[var(--vscode-panel-background)]' : 'bg-[var(--vscode-sideBar-background)]'}
    >
      <VscodeTableCell className="p-2">
        <div className="flex items-center gap-1" style={{ paddingLeft: `${row.depth * INDENT_PX}px` }}>
          {row.isExpandable
            ? <RowToggleButton
                rowId={row.id}
                icon={row.isExpanded ? 'codicon-chevron-down' : 'codicon-chevron-right'}
                label={row.isExpanded ? 'Collapse Row' : 'Expand Row'}
                isExpanded={row.isExpanded}
                onToggle={onToggleRow}
              />
            : <span className="flex-none size-5" />
          }
          <div className="min-w-0 flex-1">
            <span className="block truncate" title={row.name}>{row.name}</span>
            <span className="block truncate text-xs text-[var(--vscode-descriptionForeground)]" title={supportingText}>{supportingText}</span>
          </div>
          {row.isExpandable && row.depth === 0 &&
            <RowToggleButton
              rowId={row.id}
              icon={row.isExpanded ? 'codicon-collapse-all' : 'codicon-expand-all'}
              label={row.isExpanded ? 'Collapse All' : 'Expand All'}
              isExpanded={row.isExpanded}
              onToggle={onToggleSubtree}
            />
          }
          {hasFullValueToggle &&
            <RowToggleButton
              rowId={row.id}
              icon={isFullValue ? 'codicon-fold' : 'codicon-unfold'}
              label={isFullValue ? 'Show Truncated Value' : 'Show Full Value'}
              isExpanded={isFullValue}
              onToggle={onToggleFullValue}
            />
          }
        </div>
      </VscodeTableCell>
      {row.cells.map((value, column) => (
        <VscodeTableCell key={column} className="p-2">
          <CellValue
            value={value}
            column={column}
            isByteString={row.isByteString}
            isFullValue={isFullValue}
            onTruncationChange={handleTruncationChange}
          />
        </VscodeTableCell>
      ))}
    </VscodeTableRow>
  );
};

export default TableRow;
