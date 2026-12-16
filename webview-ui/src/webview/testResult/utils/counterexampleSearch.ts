import type { CounterexampleRow } from './counterexampleUtils';

export type SearchKind = 'name' | 'type';

export type SearchQuery = {
  names: Array<string>;
  types: Array<string>;
};

// The names and types the table shows, for autocomplete
export type SearchValues = Record<SearchKind, Array<string>>;

// One dropdown row. Picking it replaces text[from, to) with `insert`
export type SearchSuggestion = {
  label: string;
  description?: string;
  from: number;
  to: number;
  insert: string;
};

type PrefixMatch = {
  kind: SearchKind;
  start: number;
  end: number;
};

const SEARCH_OPTIONS: Array<{ kind: SearchKind; description: string }> = [
  { kind: 'name', description: 'Search by variable name' },
  { kind: 'type', description: 'Search by variable type' }
];

const MAX_VALUE_SUGGESTIONS = 10;

// `name:` or `type:` at the start of a word, any case
const PREFIX_PATTERN = /(?<![\w])(name|type):/gi;

/** Lowercases and trims a name, type or term, so matching ignores case and outer spaces. */
const normalize = (value: string): string => value.trim().toLowerCase();

/** Tells whether a term is not empty. */
const isNonEmpty = (term: string): boolean => term !== '';

/** Splits a comma-separated term list into normalized, non-empty terms. */
const splitTerms = (text: string): Array<string> => text.split(',').map(normalize).filter(isNonEmpty);

/** Finds every `name:` / `type:` prefix in the text, in order. */
const getPrefixMatches = (text: string): Array<PrefixMatch> => {
  const matches: Array<PrefixMatch> = [];
  for (const match of text.matchAll(PREFIX_PATTERN)) {
    matches.push({ kind: match[1].toLowerCase() as SearchKind, start: match.index, end: match.index + match[0].length });
  }
  return matches;
};

/**
 * Reads the `name:` / `type:` segments of the search text. A segment runs until the next prefix.
 * Text before the first prefix is ignored. A repeated prefix is ignored (each prefix counts once).
 * @example parseSearch('name: a,b type: List Integer') // { names: ['a', 'b'], types: ['list integer'] }
 */
export const parseSearch = (text: string): SearchQuery => {
  const query: SearchQuery = { names: [], types: [] };
  const seen = new Set<SearchKind>();
  const matches = getPrefixMatches(text);
  for (const [index, match] of matches.entries()) {
    if (seen.has(match.kind)) continue;
    seen.add(match.kind);
    const terms = splitTerms(text.slice(match.end, matches[index + 1]?.start ?? text.length));
    if (match.kind === 'name') query.names.push(...terms);
    else query.types.push(...terms);
  }
  return query;
};

/** Tells whether the query has at least one term, so the table is filtered. */
export const isSearchActive = (query: SearchQuery): boolean => query.names.length > 0 || query.types.length > 0;

/** Tells whether a value contains one of the terms. No terms means no restriction. */
const matchesAnyTerm = (terms: Array<string>, value: string): boolean => {
  if (terms.length === 0) return true;
  const normalized = normalize(value);
  for (const term of terms) {
    if (normalized.includes(term)) return true;
  }
  return false;
};

/** Tells whether a row matches a name term (if any) AND a type term (if any). */
export const matchesQuery = (row: Pick<CounterexampleRow, 'name' | 'type'>, query: SearchQuery): boolean =>
  matchesAnyTerm(query.names, row.name) && matchesAnyTerm(query.types, row.type);

const ROOT_PATH = 'Root';

/**
 * Builds the path shown next to a search result's type: its parents, nearest first, joined by dots,
 * or "Root" for a top-level variable.
 * @example getRowPath('scriptContext/txInfo/fee') // 'txInfo.scriptContext'
 */
export const getRowPath = (rowId: string): string => {
  const parents = rowId.split('/').slice(0, -1).reverse();
  return parents.length === 0 ? ROOT_PATH : parents.join('.');
};

/**
 * Lists the rows at any depth that match, flat: no indent, no children, with their path.
 * Expects every row of the table, collapsed ones included. Returns the rows unchanged when the search has no terms.
 */
export const searchRows = (rows: Array<CounterexampleRow>, query: SearchQuery): Array<CounterexampleRow> => {
  if (!isSearchActive(query)) return rows;
  const result: Array<CounterexampleRow> = [];
  for (const row of rows) {
    if (!matchesQuery(row, query)) continue;
    result.push({ ...row, depth: 0, isExpandable: false, isExpanded: false, path: getRowPath(row.id) });
  }
  return result;
};

/** Lists the distinct, sorted names and types of the rows, for autocomplete. */
export const getSearchValues = (rows: Array<CounterexampleRow>): SearchValues => {
  const names = new Set<string>();
  const types = new Set<string>();
  for (const row of rows) {
    names.add(row.name);
    types.add(row.type);
  }
  return { name: [...names].sort(), type: [...types].sort() };
};

/** Finds where the word at the cursor starts: after the last space, comma or colon. */
const getWordStart = (text: string, cursor: number): number => {
  let start = cursor;
  while (start > 0 && !/[\s,:]/.test(text[start - 1])) start--;
  return start;
};

/** Offers the prefixes not used yet that start with the word text[from, to). */
const getPrefixSuggestions = (text: string, from: number, to: number, used: ReadonlySet<SearchKind>): Array<SearchSuggestion> => {
  const word = text.slice(from, to).toLowerCase();
  const suggestions: Array<SearchSuggestion> = [];
  for (const option of SEARCH_OPTIONS) {
    if (used.has(option.kind) || !option.kind.startsWith(word)) continue;
    suggestions.push({ label: `${option.kind}:`, description: option.description, from, to, insert: `${option.kind}: ` });
  }
  return suggestions;
};

/** Offers up to 10 values that contain the term text[from, to), leaving out terms already typed. */
const getValueSuggestions = (
  text: string, from: number, to: number, values: Array<string>, typed: Array<string>
): Array<SearchSuggestion> => {
  const query = text.slice(from, to).toLowerCase();
  const suggestions: Array<SearchSuggestion> = [];
  for (const value of values) {
    if (suggestions.length === MAX_VALUE_SUGGESTIONS) break;
    const normalized = normalize(value);
    if (!normalized.includes(query) || (typed.includes(normalized) && normalized !== query)) continue;
    suggestions.push({ label: value, from, to, insert: value });
  }
  return suggestions;
};

/**
 * Lists the dropdown rows for the cursor position: the prefixes on an empty field or after a finished term
 * and a space, matching names/types while typing a term, nothing right after a prefix or a comma.
 * @example getSuggestions('', 0, values)             // name:, type:
 * @example getSuggestions('name: foo ', 10, values)  // type:
 * @example getSuggestions('name: fo', 8, values)     // names containing "fo"
 * @example getSuggestions('name: foo, ', 11, values) // []
 */
export const getSuggestions = (text: string, cursor: number, values: SearchValues): Array<SearchSuggestion> => {
  const prefixes = getPrefixMatches(text);
  const used = new Set<SearchKind>();
  let segment: PrefixMatch | undefined;
  for (const prefix of prefixes) {
    used.add(prefix.kind);
    if (prefix.end <= cursor) segment = prefix;
  }

  // Before any prefix: the word at the cursor may start one
  if (segment === undefined) return getPrefixSuggestions(text, getWordStart(text, cursor), cursor, used);

  const termStart = Math.max(segment.end, text.lastIndexOf(',', cursor - 1) + 1);
  const term = text.slice(termStart, cursor);
  // Right after `name: `: the user is about to type a term
  if (term.trim() === '' && termStart === segment.end) return [];
  // Right after `,` or `, `: offer every value not typed yet
  if (term.trim() === '') {
    const query = parseSearch(text);
    const typed = segment.kind === 'name' ? query.names : query.types;
    return getValueSuggestions(text, cursor, cursor, values[segment.kind], typed);
  }

  const suggestions: Array<SearchSuggestion> = [];
  const wordStart = getWordStart(text, cursor);
  // A finished term followed by a space: the last word may start the other prefix
  if (text.slice(termStart, wordStart).trim() !== '') {
    suggestions.push(...getPrefixSuggestions(text, wordStart, cursor, used));
  }
  // Still typing the term (types may contain spaces, e.g. `List Integer`)
  if (!/\s$/.test(term)) {
    const valueStart = termStart + term.length - term.trimStart().length;
    const query = parseSearch(text);
    const typed = segment.kind === 'name' ? query.names : query.types;
    suggestions.push(...getValueSuggestions(text, valueStart, cursor, values[segment.kind], typed));
  }
  return suggestions;
};

/** Applies a picked suggestion and returns the new text and the cursor right after the inserted text. */
export const applySuggestion = (text: string, suggestion: SearchSuggestion): { text: string; cursor: number } => {
  const before = text.slice(0, suggestion.from) + suggestion.insert;
  return { text: before + text.slice(suggestion.to), cursor: before.length };
};

// One piece of the search text, for the colored layer behind the input
export type SearchToken = { text: string; isValid: boolean };

/** Tells whether a name term matches at least one known name (substring, any case). */
const isKnownTerm = (term: string, names: Array<string>): boolean => {
  const normalized = normalize(term);
  if (normalized === '') return false;
  for (const name of names) {
    if (normalize(name).includes(normalized)) return true;
  }
  return false;
};

/** Splits one term into leading spaces, the term and trailing spaces, so only the term is colored. */
const pushTerm = (tokens: Array<SearchToken>, part: string, names: Array<string>): void => {
  const [, lead, term, trail] = /^(\s*)(.*?)(\s*)$/s.exec(part) ?? ['', '', part, ''];
  tokens.push({ text: lead, isValid: false });
  tokens.push({ text: term, isValid: isKnownTerm(term, names) });
  tokens.push({ text: trail, isValid: false });
};

/** Tells whether a token has text to render. */
const hasText = (token: SearchToken): boolean => token.text !== '';

/**
 * Splits the search text into tokens whose concatenation is exactly the text. Name terms that match a
 * known variable are valid. Prefixes, commas, type terms, repeated prefixes and ignored text are not.
 * @example tokenizeSearch('name: foo, x', ['foobar']) // 'name:', ' ', 'foo' (valid), ',', ' ', 'x'
 */
export const tokenizeSearch = (text: string, names: Array<string>): Array<SearchToken> => {
  const tokens: Array<SearchToken> = [];
  const seen = new Set<SearchKind>();
  const matches = getPrefixMatches(text);
  let last = 0;
  for (const [index, match] of matches.entries()) {
    const end = matches[index + 1]?.start ?? text.length;
    tokens.push({ text: text.slice(last, match.end), isValid: false });
    if (match.kind === 'name' && !seen.has(match.kind)) {
      for (const part of text.slice(match.end, end).split(/(,)/)) {
        if (part === ',') tokens.push({ text: part, isValid: false });
        else pushTerm(tokens, part, names);
      }
    } else {
      tokens.push({ text: text.slice(match.end, end), isValid: false });
    }
    seen.add(match.kind);
    last = end;
  }
  tokens.push({ text: text.slice(last), isValid: false });
  return tokens.filter(hasText);
};
