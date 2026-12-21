import SearchBar from './SearchBar';
import TableFilter from './TableFilter';
import TableSort from './TableSort';

import type { DiscardedFilter } from '../../utils/counterexampleFilter';
import type { CounterexampleSort } from '../../utils/counterexampleSort';
import type { SearchValues } from '../../utils/counterexampleSearch';

interface Props {
  searchText: string;
  searchValues: SearchValues;
  filter: DiscardedFilter | null;
  sort: CounterexampleSort;
  isTableExpanded: boolean;
  disabled: boolean;
  onChangeSearch: (text: string) => void;
  onToggleFilter: (option: DiscardedFilter) => void;
  onChangeSort: (sort: CounterexampleSort) => void;
  onToggleTable: () => void;
}

const Toolbar: React.FC<Props> = ({
  searchText, searchValues, filter, sort, isTableExpanded, disabled,
  onChangeSearch, onToggleFilter, onChangeSort, onToggleTable
}) => {
  const label = isTableExpanded ? 'Collapse Table' : 'Expand Table';
  return (
    <div className="flex flex-none items-center justify-between gap-2 px-3 py-2 border-b border-[var(--vscode-sideBar-border)] bg-[var(--vscode-sideBar-background)]">
      <SearchBar text={searchText} values={searchValues} onChangeText={onChangeSearch} />
      <TableFilter filter={filter} onToggleFilter={onToggleFilter} />
      <TableSort sort={sort} onChangeSort={onChangeSort} />
      <button
        type="button"
        className="flex flex-none items-center justify-center size-6 rounded border-0 bg-transparent p-0 cursor-pointer text-[var(--vscode-icon-foreground)] hover:bg-[var(--vscode-toolbar-hoverBackground)] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent"
        onClick={onToggleTable}
        disabled={disabled}
        aria-label={label}
        data-tooltip-id="counterexample-toolbar-action"
        data-tooltip-content={label}
      >
        <i className={`codicon ${isTableExpanded ? 'codicon-collapse-all' : 'codicon-expand-all'}`} />
      </button>
    </div>
  );
};

export default Toolbar;
