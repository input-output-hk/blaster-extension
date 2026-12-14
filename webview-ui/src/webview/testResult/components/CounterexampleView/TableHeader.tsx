import { VscodeTableHeader, VscodeTableHeaderCell } from '@vscode-elements/react-elements';

interface Props {
  headers: Array<string>;
}

const TableHeader: React.FC<Props> = ({ headers }) => (
  <VscodeTableHeader slot="header" className="bg-[var(--vscode-sideBar-background)] min-w-24">
    {headers.map(column => (
      <VscodeTableHeaderCell key={column} className="p-2 border border-[var(--vscode-sideBar-border)] text-[var(--vscode-sideBar-foreground)] text-center">
        {column}
      </VscodeTableHeaderCell>
    ))}
  </VscodeTableHeader>
);

export default TableHeader;
