/**
 * Pure client-side row filtering for the Google Sheets `search` verb.
 *
 * The Sheets API has no server-side WHERE clause, so `search` reads a range
 * and then applies the filter in-memory here. Keeping the filter logic in a
 * separate module lets us unit-test it without any HTTP mocking.
 */

import { IntegrationValidationError } from '@weldable/integration-core'

export interface FilterOptions {
  /**
   * Map of column → expected value. Multiple entries are ANDed together.
   * With `hasHeaders: true`, keys are matched against the first row
   * (case-insensitive). Without headers, keys must be column letters
   * ('A', 'B', 'AA') or 1-based column indices.
   */
  where: Record<string, unknown>
  /** Treat the first row as headers. Defaults to true at the handler layer. */
  hasHeaders: boolean
  /** Optional cap on the number of matching rows returned. */
  limit?: number
}

export interface FilterResult {
  /** Header row (empty array when `hasHeaders: false`). */
  headers: string[]
  /** Matching data rows (header row NOT included). */
  values: unknown[][]
  /** Number of matching rows returned (after limit). */
  matchCount: number
  /** Number of data rows scanned before the limit kicked in. */
  totalScanned: number
}

/**
 * Filter a raw 2D values array down to rows matching every entry in
 * `where`. Matching is case-insensitive string equality against the
 * trimmed cell value.
 */
export function filterRows(rawValues: unknown[][], opts: FilterOptions): FilterResult {
  const { where, hasHeaders, limit } = opts
  const whereKeys = Object.keys(where)
  if (whereKeys.length === 0) {
    throw new IntegrationValidationError(
      '"where" must contain at least one column → value entry',
      'where',
    )
  }

  // Empty input short-circuits to zero matches — nothing to validate headers
  // against, and throwing would be surprising for "search an empty sheet".
  if (rawValues.length === 0) {
    return { headers: [], values: [], matchCount: 0, totalScanned: 0 }
  }

  let headers: string[] = []
  let dataStart = 0
  if (hasHeaders) {
    headers = (rawValues[0] ?? []).map(v => (v === null || v === undefined ? '' : String(v)))
    dataStart = 1
  }

  // Resolve each where key to a concrete column index in the row.
  const predicates: Array<{ colIndex: number; expected: string }> = []
  for (const key of whereKeys) {
    const colIndex = hasHeaders
      ? resolveHeaderColumn(key, headers)
      : resolveHeaderlessColumn(key)
    predicates.push({ colIndex, expected: normalizeCell(where[key]) })
  }

  const matches: unknown[][] = []
  let totalScanned = 0
  for (let r = dataStart; r < rawValues.length; r++) {
    totalScanned++
    const row = rawValues[r] ?? []
    const hit = predicates.every(p => normalizeCell(row[p.colIndex]) === p.expected)
    if (hit) {
      matches.push(row)
      if (limit !== undefined && matches.length >= limit) break
    }
  }

  return {
    headers,
    values: matches,
    matchCount: matches.length,
    totalScanned,
  }
}

function normalizeCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  return String(v).trim().toLowerCase()
}

function resolveHeaderColumn(key: string, headers: string[]): number {
  const target = key.trim().toLowerCase()
  const idx = headers.findIndex(h => h.trim().toLowerCase() === target)
  if (idx === -1) {
    throw new IntegrationValidationError(
      `Column "${key}" not found. Available headers: ${headers.filter(h => h).join(', ') || '(none)'}`,
      'where',
    )
  }
  return idx
}

function resolveHeaderlessColumn(key: string): number {
  const trimmed = key.trim()
  if (/^[A-Za-z]+$/.test(trimmed)) {
    let n = 0
    for (const ch of trimmed.toUpperCase()) {
      n = n * 26 + (ch.charCodeAt(0) - 64)
    }
    return n - 1
  }
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10) - 1
  }
  throw new IntegrationValidationError(
    `Without headers, "where" keys must be column letters (A, B, ...) or 1-based indices. Got "${key}".`,
    'where',
  )
}
