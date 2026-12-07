# Non-map launch readiness audit

Scope confirmed by the user: class demo / private pilot. Audit date: December 7, 2026. Baseline: `main` at `792d739`. Working branch: `codex/non-map-launch-fixes`.

This report covers the Campus Activities MVP and nearby discovery gaps. Maps APIs, providers, place picker, coordinate behavior, and map rendering belong to a separate agent and are excluded. The original checkout was fast-forwarded from `51c5d45` to current main before this work. Unrelated untracked financial-project files remain untouched in that checkout; implementation and verification use an isolated Git worktree.

## Current assessment

The core MVP already existed on main: registration and sessions, an authenticated feed, activity ownership and CRUD, attendance, comments/replies, and profile/avatar/My Activities. The audit found missing attendance limits and inaccessible date/location filtering, plus confirmed request-security and browser-state defects. Database, backend, frontend, and integration changes all have explicit independent QA acceptance. The final live suite passes 33 suites / 429 tests with no skips, and real-browser core, capacity, filtering, ownership, and responsive checks pass. No known blocking non-map defect remains in the assigned class demo/private-pilot scope. This is not a public-production sign-off; final branch CI/merge, target-database initialization, and the separate maps workstream still need their release checks.

## Feature audit

| Area | Baseline finding | Result / remaining work |
| --- | --- | --- |
| Registration | Server validation, case-insensitive unique usernames, bcrypt hashing, automatic session creation, and UTF-8 password length guard already implemented. | Retain; test duplicate/invalid accounts and session rotation. |
| Login/logout | Existing sessions and generic invalid-credential response worked; cross-site form login could issue an attacker-account session. | Added Origin/Fetch Metadata guard to login, register, and logout; preserve same-origin, proxy HTTPS, and no-header API clients. |
| Authenticated feed | Feed document and list API require a session. Absolute `sendFile` failed when checkout lived beneath a hidden ancestor such as `.codex`. | Fixed feed delivery using an explicit views root; session boundary and alias protections retained. |
| Request failures | Malformed authentication JSON put the plaintext submitted password in the parser error object's `body`, which was logged. | Expected parser/client errors are not logged; invalid JSON returns a generic message. Unexpected request logging records stable status metadata without serializing request/error objects. |
| Search | Title/description/location search existed. Original project-plan host search was missing. | Added public host-name and username matching with parameterized SQL. |
| Date/location filters | API already supported `q`, `location`, `from`, and `to`; UI exposed only `q`. | Added accessible controls, URL hydration/history/clear behavior, range validation, session guidance, and error states. Existing inclusive date-filter semantics retained. |
| Activity CRUD | Create, detail, owned edit/delete, server validation, and unchanged timestamp precision already implemented. | Retained; added capacity editing, loading/submit guards, and draft preservation. |
| Attendance | Join/withdraw and duplicate-safe rows existed; issue #46 attendance limits were missing. | Added nullable capacity, serialized admission and capacity edits, conflict responses, and live race coverage. Added full/remaining UI states while retaining withdrawal for current attendees. |
| Discussion | Comments, one-level replies, owned edit/delete, 2,000-character validation, and avatar display already implemented. | Added independent loading/error/retry/empty states, draft-safe requests, and stale-response protection. |
| Detail-page recovery | An attendance or comment load failure overwrote a successfully loaded activity title; invalid IDs left mutation controls enabled. | Fixed section-state separation and mutation gating; successful core details survive ancillary failures. |
| Profile / My Activities | Hosting/going lists and saved identity already implemented. | Retained; added capacity summaries. |
| Avatar uploads | Authenticated upload/remove, actual-content validation, 5 MiB/25 MP limits, metadata stripping, revision URLs, fallback images, and transactional persistence already implemented. | Retain; live PostgreSQL and processing regressions pass. |
| Responsive/accessibility | Recent main UI includes responsive layouts and many labels/status messages. Edit page retained older styling and lacked a skip link. | Added shared edit-page styling and a skip link. All seven pages passed measured 361px overflow checks; feed also passed 767px and 1277px checks. Fixed tablet date-control clipping and visually rechecked. |
| Tags/categories | Planned discovery feature absent. | Deferred Phase 2 gap; not a blocker for the defined MVP. |
| Maps | Separate active workstream. | Excluded from this audit and sign-off. |

## Attendance-limit contract

- `activities.capacity` is nullable. `null` means unlimited; a configured limit is an integer from 1 through 100,000.
- `POST /activities` and `PUT /activities/:id` accept `capacity`. An explicit `null` or blank value removes the limit. Omitting it on create means unlimited; omitting it on update preserves the existing limit for older clients.
- Existing activities remain unlimited after initialization. Activity and My Activities projections include `capacity`.
- Attendance responses retain `goingCount`, `currentUserGoing`, and `attendees`, and add `capacity`, `remainingSpots` (`null` for unlimited), and `isFull`.
- A new join to a full activity returns HTTP 409 with `{ error: 'This activity is full' }`. A repeat join by an already-going user succeeds. Withdrawal frees the slot. Hosts are not automatically counted as attending.
- Lowering a limit below the current going count returns HTTP 409. Ownership and authentication rules are unchanged.
- Admission, withdrawal, and capacity edits lock the same activity row in a transaction. Counts are read after acquiring the lock, preventing last-slot overbooking and conflicting reductions. Connections are released and failures roll back.
- Run `npm run db:init` against the intended deployment database before starting the updated version. Initialization is repeatable and preserves existing data.

## Verification evidence

| Check | Evidence so far |
| --- | --- |
| Baseline main CI | GitHub CI run #63 for `792d739`: 31 suites / 353 tests passed with PostgreSQL. |
| Isolated baseline | Found two feed document failures caused by hidden checkout path; lint passed. Original folder also contains unrelated untracked financial code that causes its full test/lint run to fail; those files were not changed. |
| Database QA | Accepted after focused review and real PostgreSQL migration, constraint, rollback, duplicate/rejoin, last-slot race, and capacity-edit race tests. |
| Backend QA | Accepted. Independent full live `npm test -- --runInBand`: 32 suites / 407 tests passed, zero skipped. `npm run lint`: passed. |
| Real-browser flows | Register/login/logout, persisted profile, feed, manual-location create, owned edit with unchanged timestamp, attendance join/withdraw/full state, guest ownership restrictions, comment/reply/edit/delete, and owned activity delete passed. Combined host/location/date search and Clear/Back restored controls and URL correctly. No maps API interactions. |
| Frontend QA | Accepted, including final tablet and singular/plural corrections: independent full live run 33 suites / 429 tests, no skips; lint passed. Invalid-date loading and stale discussion races fixed and regression-covered. |
| Integration QA | Accepted: independent full live run 33 suites / 429 tests, no skips; lint passed. New two-user HTTP/session/database journey covers ownership, capacity, filtering, discussion, privacy, and cascades. Real-browser checks corroborated the current server after restart. |
| Responsive/console | Feed, detail, create, edit, profile, login, and register at measured 361px had scrollWidth <= clientWidth and inspected wrapping. Feed also passed 767px and 1277px; after the tablet fix, viewport 767/client 744/scroll 744 and date controls 226.5px wide showed complete date text/calendar. Browser warnings/errors were empty after recovery. |
| Manual limitations | Real-browser avatar file selection stalled and was not completed; automated live image-processing/HTTP/PostgreSQL upload/replacement/removal tests passed. Browser network-fault injection was not performed; automated failure/retry/draft/stale-response tests passed. Neither is claimed as manual verification. |
| Dependency audit | `npm audit --omit=dev`: zero advisories. Full audit reports 19 moderate findings in development-only glob/minimatch chains used by Jest/nodemon; no automatic direct-dependency fix was available. No forced major overrides applied. |

Live tests use a dedicated disposable PostgreSQL instance and isolated schemas or temporary tables, with credentials outside the repository. They do not touch a development or production database. Configure `CORE_TEST_DATABASE_URL` (dedicated database ending `_test`) and `AVATAR_TEST_DATABASE_URL` to run these tests; without those variables the database suites are skipped. Use `npm test` so the initialization regression receives its required npm environment.

## Release checks and follow-up

1. Commit and review this branch, run its final CI, and merge through the repository workflow. Main was re-fetched at the end and remained `792d739`; it is reported as protected, but exact required-check settings could not be read with available account permissions.
2. Issue #20 still lacks evidence that a deliberately failing PR is prevented from merging. A green CI run does not prove that negative gate.
3. Apply `npm run db:init` to the intended demo/pilot database before starting the updated version. Before an external deployment, configure a real `DATABASE_URL` and strong `SESSION_SECRET`, and verify HTTPS/secure cookies behind the intended single reverse-proxy hop in staging. The disposable test database is verification infrastructure, not a deployment environment.
4. If expanding beyond the confirmed class demo/private pilot, choose deployment-appropriate abuse controls before unrestricted public signups. Application-level authentication throttling is not implemented; it is a public-expansion requirement rather than a blocker for this scoped pilot. The narrow Origin guard fixes demonstrated login CSRF and does not provide rate limiting.
5. Complete the separate maps workstream and its integration check with its owner.

## Compatibility and deferred work

Existing legacy login tests explicitly allow passwords longer than bcrypt's 72-byte input limit. That behavior is preserved to avoid locking out old accounts without a recovery path. New registration rejects passwords over 72 UTF-8 bytes. Legacy passwords share bcrypt's prefix-truncation limitation; changing that behavior requires an account migration/recovery decision.

Tags/categories are the known planned discovery gap. Bookmarks, notifications, and moderation are stretch features from the project plan. Pagination and account editing/recovery are possible future enhancements, not claimed as missing committed MVP requirements. No native mobile app, real-time chat, or SSO was added.

## GitHub issue reconciliation

- [#46 Attendance limit](https://github.com/davidav5000/team7repo/issues/46): implementation and UI/QA complete in this branch; await merge before closing.
- [#39 Release readiness](https://github.com/davidav5000/team7repo/issues/39): this work supplies non-map regression/fixes; deployment and the separate maps/negative-CI gates remain.
- [#38 Core PostgreSQL integration coverage](https://github.com/davidav5000/team7repo/issues/38): coverage is already on main and was exercised here; issue appears ready for owner reconciliation.
- [#31 Responsive/mobile polish](https://github.com/davidav5000/team7repo/issues/31): current-branch viewport checks passed at measured 361px across all seven pages, plus feed at 767px/1277px; tablet date-control clipping fixed. Ready for owner reconciliation after merge.
- [#20 Required CI gate](https://github.com/davidav5000/team7repo/issues/20): deliberate failure/blocking proof remains unverified.
- [#37 Maps frontend](https://github.com/davidav5000/team7repo/issues/37): excluded; coordinate with its active owner.
