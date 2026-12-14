type TextChange = { range: TestRange; text: string };

/**
 * Returns the position reached by writing a text from a position.
 */
export const advancePosition = ({ line, character }: TestRangePosition, text: string): TestRangePosition => {
  const lines = text.split('\n');
  const last = lines[lines.length - 1];
  return lines.length === 1
    ? { line, character: character + last.length }
    : { line: line + lines.length - 1, character: last.length };
};

/**
 * Moves a position along with an edit of its document. Returns undefined when the edit replaced the text around it.
 */
export const shiftPosition = (position: TestRangePosition, { range: { start, end }, text }: TextChange): TestRangePosition | undefined => {
  const isAfterEnd = end.line < position.line || (end.line === position.line && end.character <= position.character);
  if (isAfterEnd) {
    const newEnd = advancePosition(start, text);
    return {
      line: position.line + newEnd.line - end.line,
      character: position.line === end.line ? newEnd.character + position.character - end.character : position.character,
    };
  }
  const isAfterStart = start.line < position.line || (start.line === position.line && start.character < position.character);
  return isAfterStart ? undefined : position;
};
