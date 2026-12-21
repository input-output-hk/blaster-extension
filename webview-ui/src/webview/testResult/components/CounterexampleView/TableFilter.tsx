import TableMenu from './TableMenu';

import type { DiscardedFilter } from '../../utils/counterexampleFilter';
import type { TableMenuOption } from './TableMenu';

interface Props {
  filter: DiscardedFilter | null;
  onToggleFilter: (option: DiscardedFilter) => void;
}

const TableFilter: React.FC<Props> = ({ filter, onToggleFilter }) => {
  const items: Array<TableMenuOption<DiscardedFilter>> = [
    { value: 'hide-non-discarded', label: 'Hide Non-Discarded', checked: filter === 'hide-non-discarded' },
    { value: 'hide-discarded', label: 'Hide Discarded', checked: filter === 'hide-discarded' }
  ];

  return (
    <TableMenu
      label="More Filters..."
      iconClass="codicon-filter"
      itemRole="menuitemcheckbox"
      items={items}
      isActive={filter !== null}
      onSelect={onToggleFilter}
    />
  );
};

export default TableFilter;
