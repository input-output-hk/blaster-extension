interface Props {
  rowId: string;
  icon: string;
  label: string;
  isExpanded: boolean;
  onToggle: (rowId: string) => void;
}

const RowToggleButton: React.FC<Props> = ({ rowId, icon, label, isExpanded, onToggle }) => {
  /**
   * Toggles the row state this button controls.
   */
  const handleClick = (): void => {
    onToggle(rowId);
  };

  return (
    <button
      type="button"
      className="flex flex-none items-center justify-center size-5 rounded border-0 bg-transparent p-0 cursor-pointer text-[var(--vscode-icon-foreground)] hover:bg-[var(--vscode-toolbar-hoverBackground)]"
      onClick={handleClick}
      aria-label={label}
      aria-expanded={isExpanded}
      data-tooltip-id="counterexample-row-action"
      data-tooltip-content={label}
    >
      <i className={`codicon ${icon}`} />
    </button>
  );
};

export default RowToggleButton;
