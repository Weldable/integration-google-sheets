# Tech Debt — integration-google-sheets

## [2026-04-29] src/index.ts — requireString() duplication
`requireString()` is defined identically here and in `integration-google-docs`. Should be extracted to `integration-core` as a public helper and imported from there.
