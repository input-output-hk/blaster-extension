import { useEffect, useRef, useState } from 'react';

export interface TableMenuOption<T extends string> {
  value: T;
  label: string;
  checked: boolean;
}

interface Props<T extends string> {
  label: string;
  iconClass: string;
  itemRole: 'menuitemcheckbox' | 'menuitemradio';
  items: ReadonlyArray<TableMenuOption<T>>;
  isActive?: boolean;
  onSelect: (value: T) => void;
}

interface ItemProps<T extends string> {
  option: TableMenuOption<T>;
  role: Props<T>['itemRole'];
  onPick: (value: T) => void;
}

const ITEM_CLASS =
  'flex items-center gap-1 w-full px-3 py-1 border-0 bg-transparent text-left text-inherit cursor-pointer ' +
  'hover:bg-[var(--vscode-menu-selectionBackground)] hover:text-[var(--vscode-menu-selectionForeground)]';

/** Returns the check icon classes, visible only when the option is on. */
const getCheckClass = (isChecked: boolean): string =>
  `codicon codicon-check ${isChecked ? 'opacity-100' : 'opacity-0'}`;

/** One menu option with a check icon, shown only when the option is on. */
const TableMenuItem = <T extends string>({ option, role, onPick }: ItemProps<T>) => {
  /** Reports the option as picked. */
  const handleClick = () => {
    onPick(option.value);
  };

  return (
    <button type="button" role={role} aria-checked={option.checked} className={ITEM_CLASS} onClick={handleClick}>
      <i className={getCheckClass(option.checked)} />
      <span>{option.label}</span>
    </button>
  );
};

/** A toolbar button that opens a menu of options, used by the table filter and sort. */
const TableMenu = <T extends string>({ label, iconClass, itemRole, items, isActive = false, onSelect }: Props<T>) => {
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  /** Closes the menu on clicks, right-clicks and Escape outside the button and menu. */
  const listenForMenuClose = () => {
    /** Closes the menu when the click lands outside the button and menu. */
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

  /** Opens or closes the menu. */
  const handleMenuToggle = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  /** Reports the picked option, then closes the menu. */
  const handlePick = (value: T) => {
    onSelect(value);
    setIsMenuOpen(false);
  };

  /** Renders one menu option. */
  const renderItem = (option: TableMenuOption<T>) => (
    <TableMenuItem key={option.value} option={option} role={itemRole} onPick={handlePick} />
  );

  return (
    <div ref={wrapperRef} className="relative flex flex-none">
      <button
        type="button"
        className={
          'group flex items-center justify-center rounded-[4px] border p-[3px] cursor-pointer text-inherit ' +
          (isActive ?
            'bg-blue-06/50 border-blue-06' :
            isMenuOpen ?
              'bg-[var(--vscode-inputOption-hoverBackground)] border-transparent' :
              'bg-transparent border-transparent hover:bg-[var(--vscode-inputOption-hoverBackground)]')
        }
        onClick={handleMenuToggle}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        data-tooltip-id="counterexample-toolbar-action"
        data-tooltip-content={isMenuOpen ? undefined : label}
      >
        <i className={`codicon ${iconClass} ${isActive || isMenuOpen ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'}`} />
      </button>
      {isMenuOpen && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1 z-10 min-w-56 w-max py-2 border border-[var(--vscode-menu-border)] bg-[var(--vscode-menu-background)] text-[var(--vscode-menu-foreground)] shadow-[0_2px_8px_var(--vscode-widget-shadow)]"
        >
          {items.map(renderItem)}
        </div>
      )}
    </div>
  );
};

export default TableMenu;
