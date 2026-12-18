import TableMenu from './TableMenu';

import type { CounterexampleSort } from '../../utils/counterexampleSort';
import type { TableMenuOption } from './TableMenu';

interface Props {
  sort: CounterexampleSort;
  onChangeSort: (sort: CounterexampleSort) => void;
}

type SortOption = Omit<TableMenuOption<CounterexampleSort>, 'checked'>;

const SORT_OPTIONS: ReadonlyArray<SortOption> = [
  { value: 'trace-order', label: 'Trace Order' },
  { value: 'discarded', label: 'Discarded' },
  { value: 'name-asc', label: 'Name A-Z' },
  { value: 'type-asc', label: 'Type A-Z' }
];

/** Renders the toolbar sort button and its single-select sort menu. */
const TableSort: React.FC<Props> = ({ sort, onChangeSort }) => {
  /** Adds the checked state to a sort option. */
  const toItem = (option: SortOption): TableMenuOption<CounterexampleSort> => ({
    ...option,
    checked: option.value === sort
  });

  return (
    <TableMenu
      label="Sort"
      iconClass="codicon-arrow-swap -rotate-90"
      itemRole="menuitemradio"
      items={SORT_OPTIONS.map(toItem)}
      onSelect={onChangeSort}
    />
  );
};

export default TableSort;
