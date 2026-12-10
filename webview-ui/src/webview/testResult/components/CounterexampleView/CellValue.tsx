import { useEffect, useRef, useState } from 'react';

import { truncateMiddle } from '../../utils/counterexampleUtils';

interface Props {
  value: string;
  column: number;
  isByteString: boolean;
  isFullValue: boolean;
  onTruncationChange: (column: number, isTruncated: boolean) => void;
}

let measureContext: CanvasRenderingContext2D | undefined;

/**
 * Checks whether an element's text is cut off.
 */
const isOverflowing = (element: HTMLElement): boolean => element.scrollWidth > element.clientWidth;

/**
 * Measures the width of a text in the font last set on the shared canvas.
 */
const measureText = (text: string): number => measureContext!.measureText(text).width;

/**
 * Prepares measuring texts in an element's font.
 */
const createTextMeasure = (element: HTMLElement): (text: string) => number => {
  measureContext ??= document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
  measureContext.font = getComputedStyle(element).font;
  return measureText;
};

const CellValue: React.FC<Props> = ({ value, column, isByteString, isFullValue, onTruncationChange }) => {
  const valueRef = useRef<HTMLSpanElement | null>(null);
  const [text, setText] = useState(value);

  useEffect(() => {
    const element = valueRef.current;
    if (!element || isFullValue) return;

    /**
     * Fits the value to the cell width, also after a column is resized, and reports whether it is cut off.
     * Byte strings are cut in the middle here; other values are cut at the end by CSS.
     */
    const updateTruncation = (): void => {
      if (!isByteString) {
        onTruncationChange(column, isOverflowing(element));
        return;
      }
      const fitted = truncateMiddle(value, element.clientWidth, createTextMeasure(element));
      setText(fitted);
      onTruncationChange(column, fitted !== value);
    };

    const observer = new ResizeObserver(updateTruncation);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value, column, isByteString, isFullValue, onTruncationChange]);

  if (isFullValue) {
    // The row is at most 240px high: the cell's 8px padding on each side plus 224px of value.
    return <span className="block max-h-56 overflow-y-auto whitespace-pre-wrap break-all">{value}</span>;
  }
  if (isByteString) {
    return <span ref={valueRef} className="block overflow-hidden whitespace-nowrap" title={value}>{text}</span>;
  }
  return <span ref={valueRef} className="block truncate" title={value}>{value}</span>;
};

export default CellValue;
