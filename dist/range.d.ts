/**
 * A1-notation range utilities for the Google Sheets `edit` verb.
 *
 * The edit action branches on the *shape* of the user-supplied range:
 *
 *   - Explicit cell references ('Sheet1!A1', 'Sheet1!A1:C5') → overwrite
 *   - Tab name only ('Sheet1') or open-column ('Sheet1!A:D')  → append
 *
 * See `parseRange` for the classification rules.
 */
export interface ParsedRange {
    /** Tab (sheet) name. Used to auto-create the tab if it doesn't exist. */
    tab: string;
    /**
     * True if the range contains explicit cell coordinates (a letter adjacent
     * to a digit, e.g. 'A1' or 'B5:C10'). False for tab-only ('Sheet1') or
     * open-column ranges ('Sheet1!A:D').
     */
    hasExplicitCells: boolean;
    /**
     * Shape classification used by the delete verb:
     *   - 'TAB'     — tab name only, no cell part ('Sheet1')
     *   - 'ROWS'    — whole-row range ('Sheet1!2:5' or '2:5')
     *   - 'COLUMNS' — whole-column range ('Sheet1!B:D' or 'B:D')
     *   - 'CELLS'   — any range containing explicit cell coordinates
     */
    dimension: 'TAB' | 'ROWS' | 'COLUMNS' | 'CELLS';
    /**
     * 0-based inclusive start index into the row/column dimension. Only
     * populated when dimension is 'ROWS' or 'COLUMNS'.
     */
    startIndex?: number;
    /**
     * 0-based exclusive end index into the row/column dimension. Only
     * populated when dimension is 'ROWS' or 'COLUMNS'.
     */
    endIndex?: number;
}
/**
 * Classify an A1 range for the edit verb.
 *
 * Handles quoted tab names with spaces ('My Sheet'!A1:B2). If the input is
 * not a valid A1 string, we fall back to treating it as a tab name.
 */
export declare function parseRange(range: string): ParsedRange;
/**
 * Render a 2D values array as a GitHub-flavored markdown table. Used by
 * the read verb to give agents a human-legible view of cell contents
 * alongside the raw 2D array.
 */
export declare function valuesToMarkdownTable(values: unknown[][]): string;
/**
 * Return true if the given error looks like a Sheets "invalid range" /
 * missing-tab error — which means the edit verb should auto-create the tab
 * and retry. We match loosely because the runtime wraps HTTP errors in
 * various shapes.
 */
export declare function isInvalidRangeError(err: unknown): boolean;
//# sourceMappingURL=range.d.ts.map