# Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-22 | TypeScript 6.0 and ESLint 9, not the newest majors | Next's lint config supports TypeScript below 6.1; ESLint 9 matches its plugins |
| 2026-12-22 | `better-sqlite3` build script is turned off | The package ships prebuilt binaries, so nobody needs a compiler to run the project |
| 2026-12-22 | `subscriptions:read` is not requested | Current docs use it only for suppression jobs, which we never call |
| 2026-12-22 | One active join per *normalized address*, not per person | Two people in one home should not take two spots or lower the price twice |
| 2026-12-22 | `peak_homes` is stored on the deal | Keeps a reached price after someone cancels |
| 2026-12-22 | The outbox row id is Klaviyo's `unique_id` | A retry can never create a second event |
| 2026-12-22 | A local-only auth secret is built in, and refused on public addresses | A fresh clone runs with no setup, without weakening a real deployment |
