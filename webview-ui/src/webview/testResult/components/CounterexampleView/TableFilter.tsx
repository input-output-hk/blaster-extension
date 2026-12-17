import { useEffect, useRef, useState } from 'react';

import type { DiscardedFilter } from '../../utils/counterexampleFilter';

interface Props {
  filter: DiscardedFilter | null;
  onToggleFilter: (option: DiscardedFilter) => void;
}

const ITEM_CLASS =
  'flex items-center gap-1 w-full px-3 py-1 border-0 bg-transparent text-left text-inherit cursor-pointer ' +
  'hover:bg-[var(--vscode-menu-selectionBackground)] hover:text-[var(--vscode-menu-selectionForeground)]';

/** Returns the check icon classes, visible only when the option is on. */
const getCheckClass = (isChecked: boolean): string =>
  `codicon codicon-check ${isChecked ? 'opacity-100' : 'opacity-0'}`;

const TableFilter: React.FC<Props> = ({ filter, onToggleFilter }) => {
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  /** Closes the filter menu on clicks, right-clicks and Escape outside the filter button and menu. */
  const listenForMenuClose = () => {
    /** Closes the menu when the click lands outside the filter button and menu. */
    const handleDocumentClick = (event: MouseEvent) => {
      const wrapper = wrapperRef.current;
      if (wrapper && !wrapper.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };

    /** Closes the menu on Escape. */
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };

    /** Removes the document listeners. */
    const removeListeners = () => {
      document.removeEventListener('click', handleDocumentClick, true);
      document.removeEventListener('contextmenu', handleDocumentClick, true);
      document.removeEventListener('keydown', handleKeyDown);
    };

    document.addEventListener('click', handleDocumentClick, true);
    document.addEventListener('contextmenu', handleDocumentClick, true);
    document.addEventListener('keydown', handleKeyDown);
    return removeListeners;
  };

  useEffect(listenForMenuClose, []);

  /** Opens or closes the filter menu. */
  const handleMenuToggle = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  /** Toggles the "Hide Non-Discarded" option, then closes the menu. */
  const handleHideNonDiscarded = () => {
    onToggleFilter('hide-non-discarded');
    setIsMenuOpen(false);
  };

  /** Toggles the "Hide Discarded" option, then closes the menu. */
  const handleHideDiscarded = () => {
    onToggleFilter('hide-discarded');
    setIsMenuOpen(false);
  };

  return (
    <div ref={wrapperRef} className="relative flex flex-none">
      <button
        type="button"
        className={
          'group flex items-center justify-center rounded-[4px] border p-[3px] cursor-pointer text-inherit ' +
          (filter !== null ?
            'bg-blue-06/50 border-blue-06' :
            isMenuOpen ?
              'bg-[var(--vscode-inputOption-hoverBackground)] border-transparent' :
              'bg-transparent border-transparent hover:bg-[var(--vscode-inputOption-hoverBackground)]')
        }
        onClick={handleMenuToggle}
        aria-label="More Filters..."
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        data-tooltip-id="counterexample-toolbar-action"
        data-tooltip-content="More Filters..."
      >
        <i
          className={
            'codicon codicon-filter ' +
            (filter !== null || isMenuOpen ? 'opacity-100' : 'opacity-70 group-hover:opacity-100')
          }
        />
      </button>
      {isMenuOpen && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1 z-10 min-w-56 w-max py-2 border border-[var(--vscode-menu-border)] bg-[var(--vscode-menu-background)] text-[var(--vscode-menu-foreground)] shadow-[0_2px_8px_var(--vscode-widget-shadow)]"
        >
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={filter === 'hide-non-discarded'}
            className={ITEM_CLASS}
            onClick={handleHideNonDiscarded}
          >
            <i className={getCheckClass(filter === 'hide-non-discarded')} />
            <span>Hide Non-Discarded</span>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={filter === 'hide-discarded'}
            className={ITEM_CLASS}
            onClick={handleHideDiscarded}
          >
            <i className={getCheckClass(filter === 'hide-discarded')} />
            <span>Hide Discarded</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default TableFilter;
