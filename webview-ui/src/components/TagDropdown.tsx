export type DropdownTag = {
  key: string;
  label: string;
  description?: string;
};

interface ItemProps {
  tag: DropdownTag;
  index: number;
  isHighlighted: boolean;
  onPick: (index: number) => void;
  onHighlight: (index: number) => void;
}

const TagDropdownItem: React.FC<ItemProps> = ({ tag, index, isHighlighted, onPick, onHighlight }) => {
  /** Keeps the focus in the input, so the click lands before the input blurs. */
  const handleMouseDown = (event: React.MouseEvent) => {
    event.preventDefault();
  };

  /** Picks this row. */
  const handleClick = () => {
    onPick(index);
  };

  /** Moves the highlight to the hovered tag. */
  const handleMouseEnter = () => {
    onHighlight(index);
  };

  return (
    <button
      type="button"
      className={
        'flex items-center gap-1 w-full px-3 py-1 border-0 text-left text-[13px] cursor-pointer ' +
        (isHighlighted ?
          'bg-[var(--vscode-list-activeSelectionBackground)] text-[var(--vscode-list-activeSelectionForeground)]' :
          'bg-transparent text-[var(--vscode-editorSuggestWidget-foreground)]')
      }
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      onMouseEnter={handleMouseEnter}
    >
      <i className="codicon codicon-check opacity-0" />
      <span className="flex-1 truncate">{tag.label}</span>
      {isHighlighted && tag.description && <span className="text-[11px]">{tag.description}</span>}
    </button>
  );
};

interface Props {
  tags: Array<DropdownTag>;
  highlightedIndex: number;
  // Horizontal position under the input, e.g. "left-2 right-2"
  className: string;
  onPick: (index: number) => void;
  onHighlight: (index: number) => void;
}

const TagDropdown: React.FC<Props> = ({ tags, highlightedIndex, className, onPick, onHighlight }) => {
  /** Renders one tag row of the list. */
  const renderTag = (tag: DropdownTag, index: number) => (
    <TagDropdownItem
      key={tag.key}
      tag={tag}
      index={index}
      isHighlighted={index === highlightedIndex}
      onPick={onPick}
      onHighlight={onHighlight}
    />
  );

  return (
    <div className={`absolute ${className} top-full z-10 py-2 bg-[var(--vscode-editorSuggestWidget-background)] shadow-[0_2px_8px_var(--vscode-widget-shadow)]`}>
      {tags.map(renderTag)}
    </div>
  );
};

export default TagDropdown;
