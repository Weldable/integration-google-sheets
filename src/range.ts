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
  tab: string
  /**
   * True if the range contains explicit cell coordinates (a letter adjacent
   * to a digit, e.g. 'A1' or 'B5:C10'). False for tab-only ('Sheet1') or
   * open-column ranges ('Sheet1!A:D').
   */
  hasExplicitCells: boolean
  /**
   * Shape classification used by the delete verb:
   *   - 'TAB'     — tab name only, no cell part ('Sheet1')
   *   - 'ROWS'    — whole-row range ('Sheet1!2:5' or '2:5')
   *   - 'COLUMNS' — whole-column range ('Sheet1!B:D' or 'B:D')
   *   - 'CELLS'   — any range containing explicit cell coordinates
   */
  dimension: 'TAB' | 'ROWS' | 'COLUMNS' | 'CELLS'
  /**
   * 0-based inclusive start index into the row/column dimension. Only
   * populated when dimension is 'ROWS' or 'COLUMNS'.
   */
  startIndex?: number
  /**
   * 0-based exclusive end index into the row/column dimension. Only
   * populated when dimension is 'ROWS' or 'COLUMNS'.
   */
  endIndex?: number
}

/**
 * Classify an A1 range for the edit verb.
 *
 * Handles quoted tab names with spaces ('My Sheet'!A1:B2). If the input is
 * not a valid A1 string, we fall back to treating it as a tab name.
 */
export function parseRange(range: string): ParsedRange {
  const trimmed = range.trim()
  if (!trimmed) return { tab: '', hasExplicitCells: false, dimension: 'TAB' }

  // Split on the last unquoted '!' — a tab name can itself contain '!' if
  // quoted, though this is rare. We handle the common case: at most one '!'
  // separator, with an optional leading quoted name.
  let tab = ''
  let cellPart = ''

  if (trimmed.startsWith("'")) {
    // Quoted tab name: 'My Sheet'!A1:B2
    const closing = trimmed.indexOf("'", 1)
    if (closing === -1) {
      return { tab: trimmed.slice(1), hasExplicitCells: false, dimension: 'TAB' }
    }
    tab = trimmed.slice(1, closing).replace(/''/g, "'")
    cellPart = trimmed.slice(closing + 1)
    if (cellPart.startsWith('!')) cellPart = cellPart.slice(1)
  } else {
    const bang = trimmed.indexOf('!')
    if (bang === -1) {
      // Could be a bare tab name OR a tab-less row/column range ('2:5', 'B:D').
      // Only the row/column shapes are recognized here — a bare cell token
      // like 'A1' or 'Sheet1' is treated as a tab name, matching prior behavior.
      if (/^\d+:\d+$/.test(trimmed) || /^[A-Za-z]+:[A-Za-z]+$/.test(trimmed)) {
        const bareDim = classifyCellPart(trimmed)
        return { tab: '', hasExplicitCells: false, ...bareDim }
      }
      return { tab: trimmed, hasExplicitCells: false, dimension: 'TAB' }
    }
    tab = trimmed.slice(0, bang)
    cellPart = trimmed.slice(bang + 1)
  }

  if (!cellPart) {
    return { tab, hasExplicitCells: false, dimension: 'TAB' }
  }

  const classified = classifyCellPart(cellPart)
  return {
    tab,
    hasExplicitCells: classified.dimension === 'CELLS',
    ...classified,
  }
}

/**
 * Classify the cell portion of an A1 range (the part after `!`).
 * Determines the dimension and, for row/column ranges, the 0-based
 * half-open index pair used by Sheets batchUpdate.deleteDimension.
 */
function classifyCellPart(
  cellPart: string,
): { dimension: 'ROWS' | 'COLUMNS' | 'CELLS' | 'TAB'; startIndex?: number; endIndex?: number } {
  if (!cellPart) return { dimension: 'TAB' }

  // Whole-row range: '2:5' (inclusive on both ends).
  const rowMatch = cellPart.match(/^(\d+):(\d+)$/)
  if (rowMatch) {
    const start = parseInt(rowMatch[1], 10)
    const end = parseInt(rowMatch[2], 10)
    if (start >= 1 && end >= start) {
      return { dimension: 'ROWS', startIndex: start - 1, endIndex: end }
    }
  }

  // Whole-column range: 'B:D' (inclusive on both ends).
  const colMatch = cellPart.match(/^([A-Za-z]+):([A-Za-z]+)$/)
  if (colMatch) {
    const start = columnLettersToIndex(colMatch[1])
    const end = columnLettersToIndex(colMatch[2])
    if (end >= start) {
      return { dimension: 'COLUMNS', startIndex: start, endIndex: end + 1 }
    }
  }

  // Explicit cell reference iff a letter is adjacent to a digit somewhere
  // in the cell part. 'A:D' has no digits → open column. 'A1' does → cell.
  if (/[A-Z]\d|\d[A-Z]/i.test(cellPart)) {
    return { dimension: 'CELLS' }
  }

  // Fall through: unknown shape. Treat as tab-like so existing append behavior
  // is preserved for ambiguous inputs.
  return { dimension: 'TAB' }
}

/** Convert 'A' → 0, 'B' → 1, 'Z' → 25, 'AA' → 26, etc. */
function columnLettersToIndex(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64)
  }
  return n - 1
}

/**
 * Render a 2D values array as a GitHub-flavored markdown table. Used by
 * the read verb to give agents a human-legible view of cell contents
 * alongside the raw 2D array.
 */
export function valuesToMarkdownTable(values: unknown[][]): string {
  if (!values || values.length === 0) return ''
  const width = Math.max(...values.map(row => (row ? row.length : 0)))
  if (width === 0) return ''

  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return ''
    return String(v).replace(/\|/g, '\\|').replace(/\n/g, ' ')
  }

  const header = values[0] ?? []
  const headerCells: string[] = []
  for (let i = 0; i < width; i++) headerCells.push(cell(header[i]))
  const sep: string[] = []
  for (let i = 0; i < width; i++) sep.push('---')

  const lines: string[] = []
  lines.push('| ' + headerCells.join(' | ') + ' |')
  lines.push('| ' + sep.join(' | ') + ' |')
  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? []
    const cells: string[] = []
    for (let i = 0; i < width; i++) cells.push(cell(row[i]))
    lines.push('| ' + cells.join(' | ') + ' |')
  }
  return lines.join('\n')
}

/**
 * Return true if the given error looks like a Sheets "invalid range" /
 * missing-tab error — which means the edit verb should auto-create the tab
 * and retry. We match loosely because the runtime wraps HTTP errors in
 * various shapes.
 */
export function isInvalidRangeError(err: unknown): boolean {
  if (!err) return false
  const asAny = err as { status?: number; response?: unknown; message?: string }
  const status = asAny.status
  const message = typeof asAny.message === 'string' ? asAny.message : ''
  const responseStr = (() => {
    try {
      return JSON.stringify(asAny.response ?? '')
    } catch {
      return ''
    }
  })()
  const blob = `${message}\n${responseStr}`.toLowerCase()
  if (status === 400 || status === 404) {
    if (blob.includes('unable to parse range')) return true
    if (blob.includes('invalid_range')) return true
    if (blob.includes('unable to parse')) return true
  }
  // Some responses come back without a status; fall back to message match.
  if (blob.includes('unable to parse range')) return true
  return false
}
