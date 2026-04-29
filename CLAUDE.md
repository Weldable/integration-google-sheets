# @weldable/integration-google-sheets

This is one integration in the Weldable integrations family. Conventions, action authoring patterns, error classes, and the release process are documented canonically in **[integration-core's CLAUDE.md](https://github.com/weldable/integration-core/blob/main/CLAUDE.md)** — read that first for any non-trivial change.

## Local quirks

- Has helper modules in `src/`: `range.ts` (A1-notation range parsing and serialization) and `search.ts` (cell search helpers), both with corresponding `*.test.ts` files.

## Releasing

Use the `/commit` skill — it handles the version bump, build check, and push to trigger the automated npm publish.
