# ub-mode log — Purple Stock Next

Worktree `refactor/ub-mode` from `origin/develop`. Scope: `src/lib`, `src/app/api`, `src/db`.

## Work

- Isolated a worktree so the dirty main clone stayed put.
- Ran crapper `--no-coverage` and dryer `--threshold 0.8` on the scoped trees. Hottest CC was `parseItemPayload` (55) and `getTeamStockTransactionsWithDetails` (49). Dryer started with dozens of pairs at ≥ 0.8.
- Split payload parsers, email chrome, super-admin access, sqlite-first, CSV, stock bounds, and S3 key helpers so each function stays under CC 10 (CRAP with no coverage is CC).
- Shrunk named wrappers under dryer `--min-lines 4` and extracted `updateEqReturning` / API route factories so Jaccard ≥ 0.8 disappeared without collapsing greppable error names.
- Pin tests first, then the structure change. Restored the `count` import in `db/teams.ts` after `getTeamWithStats` crashed in the user/admin suites.

## Right

- `npm run crap` — no function at CC ≥ 10. Highest remaining is 9.
- `npm run dry` — no duplicate candidates at 0.8.
- Mutator overlay was blind while Vitest aliased `@` to `__dirname`. Pointed the alias at `process.cwd()` so workers under `target/mutation-workers` load the mutated copy.
- Mutated the new helper files with `--max-workers 1`. Score 100% on those units (parse-helpers, csv-parse, company-slug, chrome, image-upload-error, item-stock-bound, super-admin-access, session-token-parts). Full `--changed` is ~2k sites; not run on this Air.

## Practice

- Gates: `npm run crap`, `npm run dry`, `npm run mutate` / `mutate:scan`. `.metrics/` and `/target/` are gitignored.
- Architecture `npm run verify:architecture` passed after the route factories (Rule 12 still sees `parseRouteParamId(` in each dynamic route file).
- `next build` typecheck failed on the first push. Narrowed generic `parseOptionalNumeric`, imported `ItemWritePayload` instead of a stale local type, dropped `itemOnTeamError`'s unused generic, and kept `parseRouteParamIds(` in the route files. `tsc --noEmit` is clean.
- Feature PR targets `develop`. No merge unless asked.
