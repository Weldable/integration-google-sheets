/**
 * Pure client-side row filtering for the Google Sheets `search` verb.
 *
 * The Sheets API has no server-side WHERE clause, so `search` reads a range
 * and then applies the filter in-memory here. Keeping the filter logic in a
 * separate module lets us unit-test it without any HTTP mocking.
 */
export interface FilterOptions {
    /**
     * Map of column → expected value. Multiple entries are ANDed together.
     * With `hasHeaders: true`, keys are matched against the first row
     * (case-insensitive). Without headers, keys must be column letters
     * ('A', 'B', 'AA') or 1-based column indices.
     */
    where: Record<string, unknown>;
    /** Treat the first row as headers. Defaults to true at the handler layer. */
    hasHeaders: boolean;
    /** Optional cap on the number of matching rows returned. */
    limit?: number;
}
export interface FilterResult {
    /** Header row (empty array when `hasHeaders: false`). */
    headers: string[];
    /** Matching data rows (header row NOT included). */
    values: unknown[][];
    /** Number of matching rows returned (after limit). */
    matchCount: number;
    /** Number of data rows scanned before the limit kicked in. */
    totalScanned: number;
}
/**
 * Filter a raw 2D values array down to rows matching every entry in
 * `where`. Matching is case-insensitive string equality against the
 * trimmed cell value.
 */
export declare function filterRows(rawValues: unknown[][], opts: FilterOptions): FilterResult;
//# sourceMappingURL=search.d.ts.map