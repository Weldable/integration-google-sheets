/**
 * Unit tests for search.ts. Run with `npx tsx --test src/search.test.ts`
 * from the integration-google-sheets package root.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IntegrationValidationError } from '@weldable/integration-core'
import { filterRows } from './search'

const SAMPLE = [
  ['Name', 'Status', 'Count'],
  ['Alice', 'active', 5],
  ['Bob', 'inactive', 2],
  ['Carol', 'active', 9],
  ['Dave', 'ACTIVE', 1],
]

test('filterRows: single where clause, case-insensitive match', () => {
  const res = filterRows(SAMPLE, { where: { Status: 'active' }, hasHeaders: true })
  assert.equal(res.matchCount, 3)
  assert.equal(res.totalScanned, 4)
  assert.deepEqual(res.headers, ['Name', 'Status', 'Count'])
  assert.deepEqual(res.values.map((r: unknown[]) => r[0]), ['Alice', 'Carol', 'Dave'])
})

test('filterRows: multiple where clauses are ANDed', () => {
  const res = filterRows(SAMPLE, {
    where: { Status: 'active', Name: 'carol' },
    hasHeaders: true,
  })
  assert.equal(res.matchCount, 1)
  assert.equal(res.values[0][0], 'Carol')
})

test('filterRows: limit caps matches and stops scanning early', () => {
  const res = filterRows(SAMPLE, { where: { Status: 'active' }, hasHeaders: true, limit: 1 })
  assert.equal(res.matchCount, 1)
  // We scanned Alice (match) then stopped.
  assert.equal(res.totalScanned, 1)
  assert.equal(res.values[0][0], 'Alice')
})

test('filterRows: header lookup is case-insensitive', () => {
  const res = filterRows(SAMPLE, { where: { status: 'inactive' }, hasHeaders: true })
  assert.equal(res.matchCount, 1)
  assert.equal(res.values[0][0], 'Bob')
})

test('filterRows: missing header throws IntegrationValidationError', () => {
  assert.throws(
    () => filterRows(SAMPLE, { where: { Email: 'x' }, hasHeaders: true }),
    (err: unknown) =>
      err instanceof IntegrationValidationError &&
      /Email/.test((err as Error).message) &&
      /Available headers/.test((err as Error).message),
  )
})

test('filterRows: empty where throws', () => {
  assert.throws(
    () => filterRows(SAMPLE, { where: {}, hasHeaders: true }),
    IntegrationValidationError,
  )
})

test('filterRows: numeric cell matches stringified expected value', () => {
  const res = filterRows(SAMPLE, { where: { Count: '5' }, hasHeaders: true })
  assert.equal(res.matchCount, 1)
  assert.equal(res.values[0][0], 'Alice')
})

test('filterRows: headerless mode with column letter keys', () => {
  const raw = [
    ['Alice', 'active'],
    ['Bob', 'inactive'],
    ['Carol', 'active'],
  ]
  const res = filterRows(raw, { where: { B: 'active' }, hasHeaders: false })
  assert.equal(res.matchCount, 2)
  assert.equal(res.totalScanned, 3)
  assert.deepEqual(res.headers, [])
  assert.deepEqual(res.values.map((r: unknown[]) => r[0]), ['Alice', 'Carol'])
})

test('filterRows: headerless mode with 1-based numeric keys', () => {
  const raw = [
    ['Alice', 'active'],
    ['Bob', 'inactive'],
  ]
  const res = filterRows(raw, { where: { '2': 'inactive' }, hasHeaders: false })
  assert.equal(res.matchCount, 1)
  assert.equal(res.values[0][0], 'Bob')
})

test('filterRows: headerless mode rejects mixed letter+digit keys', () => {
  assert.throws(
    () => filterRows([['a', 'b']], { where: { 'col1': 'a' }, hasHeaders: false }),
    IntegrationValidationError,
  )
})

test('filterRows: empty input yields zero matches', () => {
  const res = filterRows([], { where: { Status: 'active' }, hasHeaders: true })
  assert.equal(res.matchCount, 0)
  assert.equal(res.totalScanned, 0)
  assert.deepEqual(res.headers, [])
})

test('filterRows: short rows (missing cells) do not crash and do not match', () => {
  const raw = [
    ['Name', 'Status'],
    ['Alice'], // missing Status
    ['Bob', 'active'],
  ]
  const res = filterRows(raw, { where: { Status: 'active' }, hasHeaders: true })
  assert.equal(res.matchCount, 1)
  assert.equal(res.values[0][0], 'Bob')
})
