import { defineIntegration, IntegrationValidationError, fakeId } from '@weldable/integration-core'
import { parseRange, valuesToMarkdownTable, isInvalidRangeError } from './range.js'
import { filterRows } from './search.js'

interface SheetProperties {
  sheetId?: number
  title?: string
  gridProperties?: { rowCount?: number; columnCount?: number }
}

interface SpreadsheetResource {
  properties?: { title?: string }
  sheets?: Array<{ properties?: SheetProperties }>
}

interface ValuesResource {
  range?: string
  values?: unknown[][]
}

interface UpdateValuesResponse {
  updatedRange?: string
  updatedCells?: number
}

interface AppendValuesResponse {
  updates?: {
    updatedRange?: string
    updatedRows?: number
    updatedCells?: number
  }
}

export default defineIntegration({
  id: 'google_sheets',
  name: 'Google Sheets',
  description: 'Read, create, edit, search, and delete rows in Google Sheets spreadsheets.',
  icon: 'sheets',
  version: 2,
  baseUrl: 'https://sheets.googleapis.com/v4/spreadsheets',
  auth: {
    type: 'oauth2',
    test: async (_, ctx) => ctx.http.get('https://www.googleapis.com/oauth2/v1/userinfo').then(r => r.data as Record<string, unknown>),
  },
  nangoProvider: 'google-sheet',
  nangoScopes: 'openid,email,https://www.googleapis.com/auth/spreadsheets',
  nangoCredentialEnvPrefix: 'GOOGLE',
  exampleUsage: "Pull the latest numbers from my Q1 budget spreadsheet",
  actions: [
    {
      actionId: 'read',
      name: 'Read spreadsheet',
      description:
        "Read a spreadsheet. With no range: returns the title and list of tabs (name, rowCount, colCount). With a range: returns the values as a 2D array plus a markdown table rendering. Ranges use A1 notation, e.g. 'Sheet1!A1:D50'. To paginate large sheets, request successive ranges (A1:D1000, A1001:D2000, ...).",
      intents: [
        'pull data from the spreadsheet',
        'read cells from a sheet',
        'get numbers from the spreadsheet',
        'look up data in google sheets',
        'fetch rows from a tab',
        'show me what is in the sheet',
        'list the tabs in a spreadsheet',
      ],
      preview: '{spreadsheetId} {range}',
      inputFields: [
        {
          name: 'spreadsheetId',
          type: 'string',
          required: true,
          description: 'The spreadsheet ID (from the Google Sheets URL).',
          // Auto-populate the picker with the user's spreadsheets via Google Drive,
          // and refresh the dependent `range` picker when the spreadsheet changes.
          altersDynamicFields: true,
          dynamic: {
            action: 'google_drive.find',
            args: { type: 'spreadsheet' },
            optionsPath: 'files',
            valueKey: 'id',
            labelKey: 'name',
          },
        },
        {
          name: 'range',
          type: 'string',
          required: false,
          description: "Optional A1-notation range to read (e.g. 'Sheet1!A1:D50'). If omitted, returns spreadsheet metadata (title + list of tabs) instead of cell values.",
          // Self-contained: list this spreadsheet's tabs by reading it with no range.
          dynamic: {
            action: 'google_sheets.read',
            argsFrom: { spreadsheetId: 'spreadsheetId' },
            optionsPath: 'tabs',
            valueKey: 'name',
          },
        },
      ],
      outputFields: [
        { name: 'title', type: 'string', description: 'Title of the spreadsheet.' },
        { name: 'tabs', type: 'array', description: '(No range) Array of tabs: { name, rowCount, colCount }.' },
        { name: 'range', type: 'string', description: '(With range) The actual range returned.' },
        { name: 'values', type: 'array', description: '(With range) 2D array of cell values (rows of columns).' },
        { name: 'markdown', type: 'string', description: '(With range) Values rendered as a markdown table for legibility.' },
      ],
      mockExecute: async (args, ctx) => {
        if (!args.range) {
          return { title: 'Mock Spreadsheet', tabs: [{ name: 'Sheet1', rowCount: 3, colCount: 3 }] }
        }
        const headers = ['Name', 'Status', 'Value']
        const rows = [['Alice', 'active', '100'], ['Bob', 'inactive', '200']]
        const values = [headers, ...rows]
        return { title: 'Mock Spreadsheet', range: String(args.range), values, markdown: `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}` }
      },
      execute: async (args, ctx) => {
        const spreadsheetId = requireString(args, 'spreadsheetId')
        const range = typeof args.range === 'string' && args.range ? args.range : undefined

        if (!range) {
          const res = await ctx.http.get(`/${encodeURIComponent(spreadsheetId)}`, {
            query: {
              fields: 'properties.title,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))',
            },
          })
          const sheet = res.data as SpreadsheetResource
          const tabs = (sheet.sheets ?? []).map(s => ({
            name: s.properties?.title ?? '',
            rowCount: s.properties?.gridProperties?.rowCount ?? 0,
            colCount: s.properties?.gridProperties?.columnCount ?? 0,
          }))
          return {
            title: sheet.properties?.title ?? '',
            tabs,
          }
        }

        const [valuesRes, metaRes] = await Promise.all([
          ctx.http.get(`/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`),
          ctx.http.get(`/${encodeURIComponent(spreadsheetId)}`, {
            query: { fields: 'properties.title' },
          }),
        ])
        const values = (valuesRes.data as ValuesResource).values ?? []
        const returnedRange = (valuesRes.data as ValuesResource).range ?? range
        const title = (metaRes.data as SpreadsheetResource).properties?.title ?? ''
        return {
          title,
          range: returnedRange,
          values,
          markdown: valuesToMarkdownTable(values),
        }
      },
    },
    {
      actionId: 'create',
      name: 'Create spreadsheet',
      description:
        "Create a new spreadsheet. Pass rows of data as a 2D array in the `values` field and they'll populate the first sheet. For multiple tabs, create the spreadsheet first, then use edit with a tab-only range (e.g. 'Reports') — edit auto-creates tabs that don't exist.",
      intents: [
        'create a new google sheet',
        'make a spreadsheet called',
        'start a new spreadsheet',
        'new google sheet',
        'set up a budget spreadsheet',
        'create a google sheet with data',
      ],
      preview: '{title}',
      inputFields: [
        {
          name: 'title',
          type: 'string',
          required: true,
          description: 'Title of the new spreadsheet.',
        },
        {
          name: 'values',
          type: 'array',
          required: false,
          description: "Optional 2D array of initial rows to populate the first sheet with. Example: [['Name','Age'],['Alice',30],['Bob',25]]",
        },
      ],
      outputFields: [
        { name: 'spreadsheetId', type: 'string', description: 'Unique ID of the newly created spreadsheet.' },
        { name: 'title', type: 'string', description: 'Title of the created spreadsheet.' },
        { name: 'url', type: 'string', description: 'Shareable web URL of the spreadsheet.' },
      ],
      mockExecute: async (args, ctx) => {
        const spreadsheetId = fakeId(ctx.seed, 44)
        const title = String(args.title ?? 'Mock Spreadsheet')
        return { spreadsheetId, title, url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` }
      },
      execute: async (args, ctx) => {
        const title = requireString(args, 'title')
        const values = args.values === undefined ? undefined : requireValues(args.values)

        const created = await ctx.http.post('/', { properties: { title } })
        const spreadsheet = created.data as {
          spreadsheetId?: string
          sheets?: Array<{ properties?: { title?: string } }>
        }
        const spreadsheetId = spreadsheet.spreadsheetId
        if (!spreadsheetId) {
          throw new Error('google_sheets.create: Sheets API returned no spreadsheetId')
        }

        if (values && values.length > 0) {
          const firstTab = spreadsheet.sheets?.[0]?.properties?.title ?? 'Sheet1'
          await ctx.http.put(
            `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${firstTab}!A1`)}`,
            { values },
            { query: { valueInputOption: 'USER_ENTERED' } },
          )
        }

        return {
          spreadsheetId,
          title,
          url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        }
      },
    },
    {
      actionId: 'edit',
      name: 'Edit spreadsheet',
      description:
        "Write values to a spreadsheet. The range shape decides the behavior: explicit cell references ('Sheet1!A1', 'Sheet1!A1:C5') OVERWRITE those cells; a tab name only ('Sheet1') or open columns ('Sheet1!A:D') APPEND new rows. If the target tab does not exist it is auto-created and the write retries. Values is a 2D array (rows of columns). For explicit vendor semantics without the range-shape branching, prefer update_values (overwrite) or append_values (append).",
      intents: [
        'update cells in a spreadsheet',
        'write values to a sheet',
        'append a row to the spreadsheet',
        'log this data to google sheets',
        'fill in cells in a sheet',
        'add a row to the sheet',
        'set the value of a cell',
      ],
      preview: '{spreadsheetId} {range}',
      inputFields: [
        {
          name: 'spreadsheetId',
          type: 'string',
          required: true,
          description: 'The spreadsheet ID.',
        },
        {
          name: 'range',
          type: 'string',
          required: true,
          description: "Target range. Cell-addressed ('Sheet1!A1', 'Sheet1!A1:C5') → overwrite. Tab-only ('Sheet1') or open columns ('Sheet1!A:D') → append as new rows.",
        },
        {
          name: 'values',
          type: 'array',
          required: true,
          description: "2D array of rows. Example: [['Month','Revenue'],['Jan',1000]]",
        },
      ],
      outputFields: [
        { name: 'mode', type: 'string', description: "Which branch ran: 'overwrite' or 'append'." },
        { name: 'updatedRange', type: 'string', description: 'The A1 range that was written.' },
        { name: 'updatedCells', type: 'number', description: 'Number of cells written (overwrite only).' },
        { name: 'updatedRows', type: 'number', description: 'Number of rows appended (append only).' },
      ],
      mockExecute: async (args, ctx) => ({
        mode: 'append',
        updatedRange: String(args.range ?? 'Sheet1!A2:A3'),
        updatedCells: 2,
        updatedRows: 1,
      }),
      execute: async (args, ctx) => {
        const spreadsheetId = requireString(args, 'spreadsheetId')
        const range = requireString(args, 'range')
        const values = requireValues(args.values)
        const { tab, hasExplicitCells } = parseRange(range)

        const attempt = async () => {
          if (hasExplicitCells) {
            const res = await ctx.http.put(
              `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
              { values },
              { query: { valueInputOption: 'USER_ENTERED' } },
            )
            const data = res.data as UpdateValuesResponse
            return {
              mode: 'overwrite',
              updatedRange: data.updatedRange ?? range,
              updatedCells: data.updatedCells ?? 0,
            }
          }
          const res = await ctx.http.post(
            `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append`,
            { values },
            { query: { valueInputOption: 'USER_ENTERED' } },
          )
          const data = res.data as AppendValuesResponse
          return {
            mode: 'append',
            updatedRange: data.updates?.updatedRange ?? range,
            updatedRows: data.updates?.updatedRows ?? 0,
          }
        }

        try {
          return await attempt()
        } catch (err) {
          if (!tab || !isInvalidRangeError(err)) throw err
          // Auto-create the missing tab and retry once.
          await ctx.http.post(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
            requests: [{ addSheet: { properties: { title: tab } } }],
          })
          return await attempt()
        }
      },
    },
    {
      actionId: 'search',
      name: 'Search spreadsheet rows',
      description:
        "Return rows from a spreadsheet that match a set of column → value conditions. Matching is case-insensitive exact equality; multiple `where` entries are ANDed together. By default the first row is treated as headers and `where` keys are matched against header names. Example: where: { Status: 'active', Region: 'EU' }. The API has no server-side WHERE clause, so the full range is read and filtered in-memory — prefer passing a narrow `range` on very large sheets. In a workflow, get_values plus a transform step expresses arbitrary filtering beyond exact equality.",
      intents: [
        'find rows in the spreadsheet where',
        'get rows matching a value in google sheets',
        'filter rows in a sheet',
        'look up rows by column value',
        'search the spreadsheet for rows where',
        'show me entries in the sheet with status',
        'which rows have this value',
      ],
      preview: '{spreadsheetId} {range}',
      inputFields: [
        {
          name: 'spreadsheetId',
          type: 'string',
          required: true,
          description: 'The spreadsheet ID.',
        },
        {
          name: 'range',
          type: 'string',
          required: false,
          description:
            "Optional A1 range to search within (tab name like 'Customers', or explicit cells like 'Customers!A1:D2000'). Defaults to the first tab.",
        },
        {
          name: 'where',
          type: 'object',
          required: true,
          description:
            "Object mapping column name → expected value. Multiple entries are ANDed. With headers (the default), keys are header names (case-insensitive). Example: { Status: 'active', Region: 'EU' }.",
        },
        {
          name: 'hasHeaders',
          type: 'boolean',
          required: false,
          default: true,
          description:
            "Whether to treat the first row as headers. When false, `where` keys must be column letters (A, B, AA) or 1-based column indices.",
        },
        {
          name: 'limit',
          type: 'number',
          required: false,
          description: 'Optional maximum number of matching rows to return.',
        },
      ],
      outputFields: [
        { name: 'headers', type: 'array', description: 'Header row (empty when hasHeaders is false).' },
        { name: 'values', type: 'array', description: '2D array of matching data rows (header row not included).' },
        { name: 'markdown', type: 'string', description: 'Matching rows rendered as a markdown table (includes headers).' },
        { name: 'matchCount', type: 'number', description: 'Number of matching rows returned.' },
        { name: 'totalScanned', type: 'number', description: 'Number of data rows scanned before the limit was reached.' },
      ],
      mockExecute: async (_args, _ctx) => {
        const headers = ['Name', 'Status']
        const values = [['Alice', 'active'], ['Bob', 'active']]
        return { headers, values, markdown: `| Name | Status |\n| --- | --- |\n| Alice | active |\n| Bob | active |`, matchCount: 2, totalScanned: 3 }
      },
      execute: async (args, ctx) => {
        const spreadsheetId = requireString(args, 'spreadsheetId')
        const rawRange = typeof args.range === 'string' && args.range ? args.range : undefined
        const whereRaw = args.where
        if (!whereRaw || typeof whereRaw !== 'object' || Array.isArray(whereRaw)) {
          throw new IntegrationValidationError(
            '"where" is required and must be an object mapping column names to values',
            'where',
          )
        }
        const hasHeaders = args.hasHeaders === undefined ? true : Boolean(args.hasHeaders)
        const limit = typeof args.limit === 'number' && args.limit > 0 ? args.limit : undefined

        // Resolve range: default to the first tab if the caller omitted it.
        let effectiveRange = rawRange
        if (!effectiveRange) {
          const meta = await ctx.http.get(`/${encodeURIComponent(spreadsheetId)}`, {
            query: { fields: 'sheets.properties(title)' },
          })
          const firstTab = (meta.data as SpreadsheetResource).sheets?.[0]?.properties?.title
          if (!firstTab) {
            throw new IntegrationValidationError(
              'Spreadsheet has no tabs to search. Create one first or pass an explicit range.',
              'spreadsheetId',
            )
          }
          effectiveRange = firstTab
        }

        const valuesRes = await ctx.http.get(
          `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(effectiveRange)}`,
        )
        const rawValues = (valuesRes.data as ValuesResource).values ?? []

        const result = filterRows(rawValues, {
          where: whereRaw as Record<string, unknown>,
          hasHeaders,
          limit,
        })

        const mdRows = result.headers.length > 0 ? [result.headers, ...result.values] : result.values
        return {
          headers: result.headers,
          values: result.values,
          markdown: valuesToMarkdownTable(mdRows),
          matchCount: result.matchCount,
          totalScanned: result.totalScanned,
        }
      },
    },
    // ── Vendor values surface (spreadsheets.values pass-throughs) ──────────
    {
      actionId: 'get_values',
      name: 'Get values (raw)',
      description:
        "Read a range with the vendor spreadsheets.values.get surface: returns the raw { range, majorDimension, values } response. Ranges use A1 notation ('Sheet1!A1:D50'). Use read for a friendlier tabbed/markdown view; use this when downstream steps consume the vendor shape directly.",
      intents: [
        'get raw cell values from a sheet',
        'read a range with vendor semantics',
        'fetch spreadsheet values as returned by the api',
        'get values from a range in google sheets',
        'read formulas from a spreadsheet',
      ],
      preview: '{spreadsheetId} {range}',
      inputFields: [
        {
          name: 'spreadsheetId',
          type: 'string',
          required: true,
          description: 'The spreadsheet ID.',
        },
        {
          name: 'range',
          type: 'string',
          required: true,
          description: "A1-notation range to read (e.g. 'Sheet1!A1:D50').",
        },
        {
          name: 'majorDimension',
          type: 'enum',
          required: false,
          description: 'Whether values are grouped by rows or columns.',
          default: 'ROWS',
          options: [
            { label: 'Rows', value: 'ROWS' },
            { label: 'Columns', value: 'COLUMNS' },
          ],
        },
        {
          name: 'valueRenderOption',
          type: 'enum',
          required: false,
          description: 'How values render: calculated values, unformatted numbers, or the formulas themselves.',
          default: 'FORMATTED_VALUE',
          options: [
            { label: 'Formatted value', value: 'FORMATTED_VALUE' },
            { label: 'Unformatted value', value: 'UNFORMATTED_VALUE' },
            { label: 'Formula', value: 'FORMULA' },
          ],
        },
      ],
      outputFields: [
        { name: 'range', type: 'string', description: 'The actual range covered by the response.' },
        { name: 'majorDimension', type: 'string', description: 'ROWS or COLUMNS.' },
        { name: 'values', type: 'array', description: '2D array of cell values. Trailing empty rows/columns are omitted.' },
      ],
      mockExecute: async (args, _ctx) => ({
        range: String(args.range ?? 'Sheet1!A1:B2'),
        majorDimension: String(args.majorDimension ?? 'ROWS'),
        values: [['Name', 'Value'], ['Alice', '100']],
      }),
      execute: async (args, ctx) => {
        const spreadsheetId = requireString(args, 'spreadsheetId')
        const range = requireString(args, 'range')
        const query: Record<string, string> = {}
        if (typeof args.majorDimension === 'string' && args.majorDimension) query.majorDimension = args.majorDimension
        if (typeof args.valueRenderOption === 'string' && args.valueRenderOption) query.valueRenderOption = args.valueRenderOption
        const res = await ctx.http.get(
          `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
          { query },
        )
        return res.data as Record<string, unknown>
      },
    },
    {
      actionId: 'update_values',
      name: 'Update values (raw)',
      description:
        'Overwrite a range with the vendor spreadsheets.values.update surface. Always overwrites exactly the addressed cells — no append branching, no tab auto-creation. Returns the raw vendor response.',
      intents: [
        'overwrite cells in a range',
        'set values in a spreadsheet range',
        'update a range with vendor semantics',
        'write values to specific cells',
        'replace cell contents in google sheets',
      ],
      preview: '{spreadsheetId} {range}',
      inputFields: [
        {
          name: 'spreadsheetId',
          type: 'string',
          required: true,
          description: 'The spreadsheet ID.',
        },
        {
          name: 'range',
          type: 'string',
          required: true,
          description: "A1-notation range to overwrite (e.g. 'Sheet1!A1:C5').",
        },
        {
          name: 'values',
          type: 'array',
          required: true,
          description: "2D array of rows. Example: [['Month','Revenue'],['Jan',1000]]",
        },
        {
          name: 'valueInputOption',
          type: 'enum',
          required: false,
          description: 'How input is interpreted: USER_ENTERED parses as if typed into the UI (numbers, dates, formulas); RAW stores strings verbatim.',
          default: 'USER_ENTERED',
          options: [
            { label: 'User entered', value: 'USER_ENTERED' },
            { label: 'Raw', value: 'RAW' },
          ],
        },
      ],
      outputFields: [
        { name: 'spreadsheetId', type: 'string', description: 'The spreadsheet that was updated.' },
        { name: 'updatedRange', type: 'string', description: 'The A1 range that was written.' },
        { name: 'updatedRows', type: 'number', description: 'Number of rows updated.' },
        { name: 'updatedColumns', type: 'number', description: 'Number of columns updated.' },
        { name: 'updatedCells', type: 'number', description: 'Number of cells updated.' },
      ],
      mockExecute: async (args, _ctx) => ({
        spreadsheetId: String(args.spreadsheetId ?? 'mock-spreadsheet'),
        updatedRange: String(args.range ?? 'Sheet1!A1:B2'),
        updatedRows: 2,
        updatedColumns: 2,
        updatedCells: 4,
      }),
      execute: async (args, ctx) => {
        const spreadsheetId = requireString(args, 'spreadsheetId')
        const range = requireString(args, 'range')
        const values = requireValues(args.values)
        const valueInputOption =
          typeof args.valueInputOption === 'string' && args.valueInputOption ? args.valueInputOption : 'USER_ENTERED'
        const res = await ctx.http.put(
          `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
          { values },
          { query: { valueInputOption } },
        )
        return res.data as Record<string, unknown>
      },
    },
    {
      actionId: 'append_values',
      name: 'Append values (raw)',
      description:
        'Append rows after a table with the vendor spreadsheets.values.append surface. The range locates the table to append to (a tab name is typical); the API finds the first empty row. No tab auto-creation. Returns the raw vendor response with an updates object.',
      intents: [
        'append rows to a sheet table',
        'add rows after existing data',
        'append values with vendor semantics',
        'insert new rows at the end of a sheet',
        'log a row to google sheets raw',
      ],
      preview: '{spreadsheetId} {range}',
      inputFields: [
        {
          name: 'spreadsheetId',
          type: 'string',
          required: true,
          description: 'The spreadsheet ID.',
        },
        {
          name: 'range',
          type: 'string',
          required: true,
          description: "A1 range locating the table to append to — typically the tab name ('Sheet1').",
        },
        {
          name: 'values',
          type: 'array',
          required: true,
          description: "2D array of rows to append. Example: [['Jan', 1000]]",
        },
        {
          name: 'valueInputOption',
          type: 'enum',
          required: false,
          description: 'How input is interpreted: USER_ENTERED parses as if typed into the UI; RAW stores strings verbatim.',
          default: 'USER_ENTERED',
          options: [
            { label: 'User entered', value: 'USER_ENTERED' },
            { label: 'Raw', value: 'RAW' },
          ],
        },
        {
          name: 'insertDataOption',
          type: 'enum',
          required: false,
          description: 'INSERT_ROWS inserts new rows for the data; OVERWRITE writes over anything after the table.',
          default: 'INSERT_ROWS',
          options: [
            { label: 'Insert rows', value: 'INSERT_ROWS' },
            { label: 'Overwrite', value: 'OVERWRITE' },
          ],
        },
      ],
      outputFields: [
        { name: 'spreadsheetId', type: 'string', description: 'The spreadsheet that was updated.' },
        { name: 'tableRange', type: 'string', description: 'The range of the table the data was appended after.' },
        { name: 'updates', type: 'object', description: 'Vendor update summary: { updatedRange, updatedRows, updatedColumns, updatedCells }.' },
      ],
      mockExecute: async (args, _ctx) => ({
        spreadsheetId: String(args.spreadsheetId ?? 'mock-spreadsheet'),
        tableRange: 'Sheet1!A1:B3',
        updates: { updatedRange: 'Sheet1!A4:B4', updatedRows: 1, updatedColumns: 2, updatedCells: 2 },
      }),
      execute: async (args, ctx) => {
        const spreadsheetId = requireString(args, 'spreadsheetId')
        const range = requireString(args, 'range')
        const values = requireValues(args.values)
        const query: Record<string, string> = {
          valueInputOption:
            typeof args.valueInputOption === 'string' && args.valueInputOption ? args.valueInputOption : 'USER_ENTERED',
        }
        if (typeof args.insertDataOption === 'string' && args.insertDataOption) {
          query.insertDataOption = args.insertDataOption
        }
        const res = await ctx.http.post(
          `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append`,
          { values },
          { query },
        )
        return res.data as Record<string, unknown>
      },
    },
    {
      actionId: 'delete',
      name: 'Delete rows or columns',
      description:
        "Remove whole rows or whole columns from a spreadsheet using A1 notation. Row ranges ('Sheet1!2:5' or '2:5') delete those rows; column ranges ('Sheet1!B:D' or 'B:D') delete those columns. Cell ranges like 'Sheet1!A2:C5' are NOT supported here — use edit with empty values to clear cell contents. If the tab is omitted, the first tab is used.",
      intents: [
        'delete rows from the spreadsheet',
        'remove rows from a google sheet',
        'delete a column from the sheet',
        'drop rows from the spreadsheet',
        'remove columns from google sheets',
        'clear out rows in a spreadsheet',
      ],
      preview: '{spreadsheetId} {range}',
      inputFields: [
        {
          name: 'spreadsheetId',
          type: 'string',
          required: true,
          description: 'The spreadsheet ID.',
        },
        {
          name: 'range',
          type: 'string',
          required: true,
          description:
            "A1 range naming whole rows ('Sheet1!2:5') or whole columns ('Sheet1!B:D'). Omit the tab prefix to target the first tab.",
        },
      ],
      outputFields: [
        { name: 'deletedDimension', type: 'string', description: "'ROWS' or 'COLUMNS'." },
        { name: 'deletedCount', type: 'number', description: 'Number of rows or columns removed.' },
        { name: 'tab', type: 'string', description: 'Tab the deletion was applied to.' },
      ],
      execute: async (args, ctx) => {
        const spreadsheetId = requireString(args, 'spreadsheetId')
        const range = requireString(args, 'range')
        const parsed = parseRange(range)

        if (parsed.dimension === 'CELLS') {
          throw new IntegrationValidationError(
            `"${range}" is a cell range. google_sheets.delete only removes whole rows or columns. To clear cell contents, use google_sheets.edit with empty values.`,
            'range',
          )
        }
        if (
          (parsed.dimension !== 'ROWS' && parsed.dimension !== 'COLUMNS') ||
          parsed.startIndex === undefined ||
          parsed.endIndex === undefined
        ) {
          throw new IntegrationValidationError(
            `"${range}" is not a row or column range. Use A1 notation like 'Sheet1!2:5' for rows or 'Sheet1!B:D' for columns.`,
            'range',
          )
        }

        // Resolve tab name → numeric sheetId (batchUpdate deleteDimension
        // requires the gid, not the title).
        const metaRes = await ctx.http.get(`/${encodeURIComponent(spreadsheetId)}`, {
          query: { fields: 'sheets.properties(sheetId,title)' },
        })
        const sheets = (metaRes.data as SpreadsheetResource).sheets ?? []
        const resolvedTab = parsed.tab || sheets[0]?.properties?.title || ''
        const match = sheets.find(s => s.properties?.title === resolvedTab)
        if (!match || typeof match.properties?.sheetId !== 'number') {
          const available = sheets.map(s => s.properties?.title).filter(Boolean).join(', ') || '(none)'
          throw new IntegrationValidationError(
            `Tab "${resolvedTab}" not found in spreadsheet. Available tabs: ${available}`,
            'range',
          )
        }
        const sheetId = match.properties.sheetId

        await ctx.http.post(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
          requests: [
            {
              deleteDimension: {
                range: {
                  sheetId,
                  dimension: parsed.dimension,
                  startIndex: parsed.startIndex,
                  endIndex: parsed.endIndex,
                },
              },
            },
          ],
        })

        return {
          deletedDimension: parsed.dimension,
          deletedCount: parsed.endIndex - parsed.startIndex,
          tab: resolvedTab,
        }
      },
    },
  ],
})

// ---------------------------------------------------------------------------
// Input helpers
// ---------------------------------------------------------------------------

function requireString(args: Record<string, unknown>, field: string): string {
  const v = args[field]
  if (typeof v !== 'string' || !v) {
    throw new IntegrationValidationError(`"${field}" is required and must be a string`, field)
  }
  return v
}

function requireValues(v: unknown): unknown[][] {
  if (!Array.isArray(v)) {
    throw new IntegrationValidationError('"values" must be a 2D array (array of rows)', 'values')
  }
  for (const row of v) {
    if (!Array.isArray(row)) {
      throw new IntegrationValidationError(
        '"values" must be a 2D array — each row must itself be an array',
        'values',
      )
    }
  }
  return v as unknown[][]
}

