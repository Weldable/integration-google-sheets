/**
 * Unit tests for range.ts. Run with `npx tsx --test src/range.test.ts`
 * from the integration-google-sheets package root.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRange, valuesToMarkdownTable, isInvalidRangeError } from './range'

// ---------------------------------------------------------------------------
// parseRange
// ---------------------------------------------------------------------------

test('parseRange: tab only → TAB', () => {
  assert.deepEqual(parseRange('Sheet1'), {
    tab: 'Sheet1',
    hasExplicitCells: false,
    dimension: 'TAB',
  })
})

test('parseRange: explicit single cell → CELLS', () => {
  assert.deepEqual(parseRange('Sheet1!A1'), {
    tab: 'Sheet1',
    hasExplicitCells: true,
    dimension: 'CELLS',
  })
})

test('parseRange: explicit cell range → CELLS', () => {
  assert.deepEqual(parseRange('Sheet1!A1:C5'), {
    tab: 'Sheet1',
    hasExplicitCells: true,
    dimension: 'CELLS',
  })
})

test('parseRange: open column range → COLUMNS with indices', () => {
  assert.deepEqual(parseRange('Sheet1!B:D'), {
    tab: 'Sheet1',
    hasExplicitCells: false,
    dimension: 'COLUMNS',
    startIndex: 1,
    endIndex: 4,
  })
})

test('parseRange: single column → COLUMNS with indices', () => {
  assert.deepEqual(parseRange('Sheet1!A:A'), {
    tab: 'Sheet1',
    hasExplicitCells: false,
    dimension: 'COLUMNS',
    startIndex: 0,
    endIndex: 1,
  })
})

test('parseRange: double-letter column → COLUMNS with indices', () => {
  assert.deepEqual(parseRange('Sheet1!AA:AB'), {
    tab: 'Sheet1',
    hasExplicitCells: false,
    dimension: 'COLUMNS',
    startIndex: 26,
    endIndex: 28,
  })
})

test('parseRange: open row range → ROWS with indices', () => {
  assert.deepEqual(parseRange('Sheet1!2:5'), {
    tab: 'Sheet1',
    hasExplicitCells: false,
    dimension: 'ROWS',
    startIndex: 1,
    endIndex: 5,
  })
})

test('parseRange: tab-less row range → ROWS with empty tab', () => {
  assert.deepEqual(parseRange('2:5'), {
    tab: '',
    hasExplicitCells: false,
    dimension: 'ROWS',
    startIndex: 1,
    endIndex: 5,
  })
})

test('parseRange: tab-less column range → COLUMNS with empty tab', () => {
  assert.deepEqual(parseRange('B:D'), {
    tab: '',
    hasExplicitCells: false,
    dimension: 'COLUMNS',
    startIndex: 1,
    endIndex: 4,
  })
})

test('parseRange: quoted tab name with spaces', () => {
  assert.deepEqual(parseRange("'My Sheet'!A1:B2"), {
    tab: 'My Sheet',
    hasExplicitCells: true,
    dimension: 'CELLS',
  })
})

test('parseRange: empty string', () => {
  assert.deepEqual(parseRange(''), {
    tab: '',
    hasExplicitCells: false,
    dimension: 'TAB',
  })
})

test('parseRange: whitespace padded', () => {
  assert.deepEqual(parseRange('  Sheet1!A1  '), {
    tab: 'Sheet1',
    hasExplicitCells: true,
    dimension: 'CELLS',
  })
})

// ---------------------------------------------------------------------------
// valuesToMarkdownTable
// ---------------------------------------------------------------------------

test('valuesToMarkdownTable: renders header, separator, and rows', () => {
  const md = valuesToMarkdownTable([
    ['Name', 'Age'],
    ['Alice', 30],
    ['Bob', 25],
  ])
  assert.equal(
    md,
    '| Name | Age |\n| --- | --- |\n| Alice | 30 |\n| Bob | 25 |',
  )
})

test('valuesToMarkdownTable: escapes pipes', () => {
  const md = valuesToMarkdownTable([
    ['a|b'],
    ['c|d'],
  ])
  assert.ok(md.includes('a\\|b'))
  assert.ok(md.includes('c\\|d'))
})

test('valuesToMarkdownTable: handles empty input', () => {
  assert.equal(valuesToMarkdownTable([]), '')
})

test('valuesToMarkdownTable: pads short rows to max width', () => {
  const md = valuesToMarkdownTable([
    ['A', 'B', 'C'],
    ['1'],
  ])
  // Second row should still have 3 cells (the missing ones render as empty).
  const rowLine = md.split('\n')[2]
  assert.equal((rowLine.match(/\|/g) || []).length, 4)
})

// ---------------------------------------------------------------------------
// isInvalidRangeError
// ---------------------------------------------------------------------------

test('isInvalidRangeError: matches "Unable to parse range" body', () => {
  assert.equal(
    isInvalidRangeError({
      status: 400,
      response: { error: { message: 'Unable to parse range: NewTab!A1' } },
    }),
    true,
  )
})

test('isInvalidRangeError: matches message without status', () => {
  assert.equal(
    isInvalidRangeError(new Error('Unable to parse range: Foo')),
    true,
  )
})

test('isInvalidRangeError: rejects unrelated errors', () => {
  assert.equal(isInvalidRangeError({ status: 500, message: 'internal' }), false)
  assert.equal(isInvalidRangeError(null), false)
  assert.equal(isInvalidRangeError(undefined), false)
})
