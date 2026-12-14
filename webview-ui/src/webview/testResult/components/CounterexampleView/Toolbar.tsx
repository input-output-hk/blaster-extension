interface Props {
  isTableExpanded: boolean;
  disabled: boolean;
  onToggleTable: () => void;
}

const Toolbar: React.FC<Props> = ({ isTableExpanded, disabled, onToggleTable }) => {
  const label = isTableExpanded ? 'Collapse Table' : 'Expand Table';
  return (
    <div className="flex flex-none items-center justify-end gap-1 px-3 py-2 border-b border-[var(--vscode-sideBar-border)] bg-[var(--vscode-sideBar-background)]">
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
