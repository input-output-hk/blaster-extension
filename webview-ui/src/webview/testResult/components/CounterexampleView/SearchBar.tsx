import { useLayoutEffect, useRef, useState } from 'react';

import TagDropdown from '../../../../components/TagDropdown';
import { applySuggestion, getSuggestions, tokenizeSearch } from '../../utils/counterexampleSearch';

import type { DropdownTag } from '../../../../components/TagDropdown';
import type { SearchSuggestion, SearchToken, SearchValues } from '../../utils/counterexampleSearch';

/** Renders one token of the colored layer, in the link color when it's a valid name term. */
const renderToken = (token: SearchToken, index: number) => (
  <span key={index} className={token.isValid ? 'text-[var(--vscode-textLink-foreground)]' : undefined}>
    {token.text}
  </span>
);

/** Shows a search suggestion (a prefix or a name/type) as a dropdown row. */
const toDropdownTag = (suggestion: SearchSuggestion): DropdownTag => ({
  key: suggestion.label, label: suggestion.label, description: suggestion.description
});

interface Props {
  text: string;
  values: SearchValues;
  onChangeText: (text: string) => void;
}

const SearchBar: React.FC<Props> = ({ text, values, onChangeText }) => {
  const [cursor, setCursor] = useState<number | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const [isListDismissed, setIsListDismissed] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);

  /** After a suggestion is applied, puts the cursor right after it once the new text is rendered. */
  const restoreCursor = () => {
    const input = inputRef.current;
    if (!input || pendingCursorRef.current === null) return;
    input.setSelectionRange(pendingCursorRef.current, pendingCursorRef.current);
    pendingCursorRef.current = null;
  };

  useLayoutEffect(restoreCursor, [text]);

  /** Scrolls the colored layer like the input, so long text stays aligned with the caret. */
  const syncMirrorScroll = () => {
    if (mirrorRef.current && inputRef.current) mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
  };

  useLayoutEffect(syncMirrorScroll);

  const suggestions = cursor === null ? [] : getSuggestions(text, cursor, values);
  const isListOpen = suggestions.length > 0 && !isListDismissed;
  const activeIndex = highlightedIndex < suggestions.length ? highlightedIndex : 0;

  /** Stores the typed text and reopens the list for the cursor position. */
  const handleInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    onChangeText(event.target.value);
    setCursor(event.target.selectionStart);
    setHighlightedIndex(0);
    setIsListDismissed(false);
  };

  /** Opens the list when the input gets focus. */
  const handleFocus = (event: React.FocusEvent<HTMLInputElement>) => {
    setCursor(event.currentTarget.selectionStart);
    setIsListDismissed(false);
  };

  /** Tracks the cursor, so clicks and arrow keys update the list for the cursor position. */
  const handleSelect = (event: React.SyntheticEvent<HTMLInputElement>) => {
    setCursor(event.currentTarget.selectionStart);
  };

  /** Closes the list when the input loses focus. */
  const handleBlur = () => {
    setCursor(null);
  };

  /** Applies the picked suggestion and moves the cursor after it. */
  const handlePick = (suggestion: SearchSuggestion) => {
    const result = applySuggestion(text, suggestion);
    pendingCursorRef.current = result.cursor;
    setCursor(result.cursor);
    setHighlightedIndex(0);
    onChangeText(result.text);
  };

  /** Keeps the colored layer aligned when the input scrolls without a re-render. */
  const handleScroll = () => {
    syncMirrorScroll();
  };

  /** Empties the search, which shows the whole table again. */
  const handleClear = () => {
    onChangeText('');
  };

  /** Keeps the focus where it is, so clearing doesn't open the list. */
  const handleClearMouseDown = (event: React.MouseEvent) => {
    event.preventDefault();
  };

  /** Applies the suggestion of the picked dropdown row. */
  const handlePickAt = (index: number) => {
    handlePick(suggestions[index]);
  };

  /** Moves the list highlight to the given row. */
  const handleHighlight = (index: number) => {
    setHighlightedIndex(index);
  };

  /** Navigates the list while it's open: ↑/↓ move, Enter/Tab pick, Esc closes. Other keys type normally. */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isListOpen) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((activeIndex + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((activeIndex - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      handlePick(suggestions[activeIndex]);
    } else if (event.key === 'Escape') {
      setIsListDismissed(true);
    }
  };

  return (
    <div className="relative flex-1 min-w-0">
      <div
        ref={mirrorRef}
        aria-hidden="true"
        className="absolute inset-0 overflow-hidden whitespace-pre pl-2 pr-7 py-1 text-sm leading-5 rounded-[var(--vscode-cornerRadius-small)] border border-transparent bg-[var(--vscode-input-background)] text-[var(--vscode-input-foreground)] pointer-events-none"
      >
        {tokenizeSearch(text, values.name).map(renderToken)}
      </div>
      <input
        ref={inputRef}
        type="text"
        className="relative w-full pl-2 pr-7 py-1 text-sm leading-5 rounded-[var(--vscode-cornerRadius-small)] border border-[var(--vscode-commandCenter-border)] bg-transparent text-transparent caret-[var(--vscode-input-foreground)] placeholder:text-[var(--vscode-input-placeholderForeground)] outline-none focus:border-[var(--vscode-focusBorder)]"
        placeholder="Search (e.g. name: datum, redeemer type: Integer)"
        value={text}
        onChange={handleInput}
        onFocus={handleFocus}
        onSelect={handleSelect}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        onScroll={handleScroll}
      />
      {text !== '' && (
        <button
          type="button"
          className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center size-5 border-0 bg-transparent p-0 cursor-pointer text-[var(--vscode-icon-foreground)] opacity-70 hover:opacity-100"
          onMouseDown={handleClearMouseDown}
          onClick={handleClear}
          aria-label="Clear Search"
          data-tooltip-id="counterexample-toolbar-action"
          data-tooltip-content="Clear Search"
        >
          <i className="codicon codicon-clear-all" />
        </button>
      )}
      {isListOpen && (
        <TagDropdown
          tags={suggestions.map(toDropdownTag)}
          highlightedIndex={activeIndex}
          className="left-0 right-0"
          onPick={handlePickAt}
          onHighlight={handleHighlight}
        />
      )}
    </div>
  );
};

export default SearchBar;
