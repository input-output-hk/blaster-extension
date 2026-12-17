import { useEffect, useState } from 'react';

import Toolbar from './Toolbar';
import TableHeader from './TableHeader';
import TableBody from './TableBody';
import ScrollableTable from '../../../../components/ScrollableTable';
import Tooltip from '../../../../components/Tooltip';
import { getCounterexampleRows, getExpandableRowIds, removeSubtreeIds } from '../../utils/counterexampleUtils';
import { filterSteps, toggleFilter } from '../../utils/counterexampleFilter';
import { getSearchValues, isSearchActive, parseSearch, searchRows } from '../../utils/counterexampleSearch';

import type { DiscardedFilter } from '../../utils/counterexampleFilter';
import type { CounterexampleRow } from '../../utils/counterexampleUtils';

interface Props {
  test: Test;
  testResult: TestResult;
  isActive: boolean;
}

const NAME_COLUMN_PX = 240;
const STEP_COLUMN_MIN_PX = 150;

const toStepHeader = (step: CounterexampleStep): string => `Step ${step.stepNumber}`;

/**
 * Adds an id to a set when it is missing, or removes it when present.
 */
const toggleId = (ids: ReadonlySet<string>, id: string): ReadonlySet<string> => {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
};

/**
 * Checks whether a row has children.
 */
const isExpandableRow = (row: CounterexampleRow): boolean => row.isExpandable;

/**
 * Checks whether a row shows its children.
 */
const isExpandedRow = (row: CounterexampleRow): boolean => row.isExpanded;

const CounterexampleView: React.FC<Props> = ({ test, testResult, isActive }) => {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
  const [fullValueIds, setFullValueIds] = useState<ReadonlySet<string>>(new Set());
  const [searchText, setSearchText] = useState('');
  const [filter, setFilter] = useState<DiscardedFilter | null>(null);
  const steps = filterSteps(testResult.steps ?? [], filter);
  const rows = getCounterexampleRows(steps, expandedIds);
  // Search looks at every row, collapsed ones included
  const allRows = getCounterexampleRows(steps, new Set(getExpandableRowIds(steps)));
  const query = parseSearch(searchText);
  const visibleRows = isSearchActive(query) ? searchRows(allRows, query) : rows;
  const searchValues = getSearchValues(allRows);
  const columns = [`${NAME_COLUMN_PX}px`, ...new Array<string>(steps.length).fill('auto')];
  // Step columns share the table width: the table fills the panel, but never so narrow that a step column is under 150px.
  const tableStyle = {
    width: `max(${NAME_COLUMN_PX + steps.length * STEP_COLUMN_MIN_PX}px, 100%)`
  };
  const isTableExpanded = rows.some(isExpandedRow);

  /**
   * Clears the search and the filter when another test is shown or the table tab is left, so they never persist.
   */
  const resetSearchAndFilter = (): void => {
    setSearchText('');
    setFilter(null);
  };

  useEffect(resetSearchAndFilter, [test.workspaceId, test.id, isActive]);

  /**
   * Stores the search text. The table is filtered on the next render.
   */
  const handleChangeSearch = (text: string): void => {
    setSearchText(text);
  };

  /**
   * Turns a filter option on or off. Turning one on turns the other one off.
   */
  const handleToggleFilter = (option: DiscardedFilter): void => {
    setFilter(toggleFilter(filter, option));
  };

  /**
   * Expands a collapsed row or collapses an expanded one. Nested rows keep their state while hidden.
   */
  const handleToggleRow = (rowId: string): void => {
    setExpandedIds(toggleId(expandedIds, rowId));
  };

  /**
   * Expands a row and every row with children below it, or collapses them all when the row is expanded.
   */
  const handleToggleSubtree = (rowId: string): void => {
    setExpandedIds(expandedIds.has(rowId)
      ? removeSubtreeIds(expandedIds, rowId)
      : new Set([...expandedIds, ...getExpandableRowIds(steps, rowId)]));
  };

  /**
   * Shows the full values of a row, wrapped, or cuts them off again.
   */
  const handleToggleFullValue = (rowId: string): void => {
    setFullValueIds(toggleId(fullValueIds, rowId));
  };

  /**
   * Expands every row with children at any depth, or collapses them all when any row is expanded.
   */
  const handleToggleTable = (): void => {
    setExpandedIds(isTableExpanded ? new Set() : new Set(getExpandableRowIds(steps)));
  };

  return (
  <div className="flex flex-col h-full border border-[var(--vscode-sideBar-border)]">
    <Toolbar
      searchText={searchText}
      searchValues={searchValues}
      filter={filter}
      isTableExpanded={isTableExpanded}
      disabled={!rows.some(isExpandableRow)}
      onChangeSearch={handleChangeSearch}
      onToggleFilter={handleToggleFilter}
      onToggleTable={handleToggleTable}
    />
    <div className="flex flex-1 min-h-0 flex-col overflow-x-auto overflow-y-hidden">
      <ScrollableTable
        key={`${test.workspaceId}:${test.id}`}
        isActive={isActive}
        columns={columns}
        style={tableStyle}
      >
        <TableHeader headers={['Variable Name', ...steps.map(toStepHeader)]} />
        <TableBody
          rows={visibleRows}
          fullValueIds={fullValueIds}
          onToggleRow={handleToggleRow}
          onToggleSubtree={handleToggleSubtree}
          onToggleFullValue={handleToggleFullValue}
        />
      </ScrollableTable>
    </div>
    <Tooltip id="counterexample-row-action" place="bottom" />
    <Tooltip id="counterexample-toolbar-action" place="bottom" />
  </div>
  );
};

export default CounterexampleView;
