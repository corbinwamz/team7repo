# Campus Activities (team7repo)

Campus Activities is a campus activity board and discussion forum. Students can discover
events, host their own activities, see who plans to attend, and discuss plans on each
activity page.

## Instructions for Build and Use

### Build and run

Install Node.js 24 and PostgreSQL. Start PostgreSQL and run these commands from
the repository root. Skip the `CREATE DATABASE` command if `activities` already exists.

```text
npm ci
psql -h localhost -U postgres -c "CREATE DATABASE activities;"
```

If you need an `.env` file, copy `.env.example` to `.env` (`Copy-Item .env.example .env`
in PowerShell or `cp .env.example .env` in Bash). Set `DATABASE_URL` to your local
PostgreSQL connection string and set `SESSION_SECRET` to a long random value.
If PostgreSQL uses a different user or port, update the `psql` command and the
connection string to match.

```text
npm run db:init
npm run db:check
npm run dev
```

If a pull introduces new database columns, rerun `npm run db:init` with the same
`DATABASE_URL` before restarting. `npm run db:check` and server startup report missing
schema objects. The initializer upgrades the schema in place and preserves saved data.

### Use the software

1. Open <http://localhost:3000/register.html> to create an account. Returning users can
   log in at <http://localhost:3000/login.html>.
2. Search the feed or filter by location, date, or category. Select an activity to see
   its details, choose **I'm Going** when space is available, or post a comment.
3. Select **Create activity** to share an event. Enter a title, date and time, location,
   and description. You can add an attendance limit and, with Google Maps configured,
   a map pin. Use the activity page to edit or delete your own posts.
4. Open **Profile** to update your details and see your hosted activities and upcoming plans.

## Development Environment

The browser interface uses HTML, CSS, and JavaScript. The server uses Node.js 24,
Express 5, and PostgreSQL 17 in CI through `pg` 8. Express sessions are stored in
PostgreSQL, and `bcryptjs` hashes passwords. Google Maps JavaScript API and Places
are optional integrations. Jest and SuperTest cover application behavior, and ESLint
and Prettier support code quality and formatting. The lockfile pins npm dependencies.

## Collaborators

The project plan credits David Valverde, Rex Oldham, Corbin Wamsley, and Jay.
The sprint presentations also credit Ryan.

## Useful Websites to Learn More

- [Node.js documentation](https://nodejs.org/en/docs)
- [Express documentation](https://expressjs.com/)
- [PostgreSQL documentation](https://www.postgresql.org/docs/)
- [Google Maps JavaScript API documentation](https://developers.google.com/maps/documentation/javascript)
- [Jest documentation](https://jestjs.io/docs/getting-started)

## Future Work

- [ ] Let students bookmark activities before deciding whether to attend.
- [ ] Notify students when activity details change or new discussion is posted.
- [ ] Add a way to report inappropriate activity posts or comments for moderation.
- [ ] Add custom activity tags to complement the existing categories.

See the [project plan](Activities_Web_App_Project_Plan.docx) for the original scope and roadmap.

## Google Maps

The **Map** link in the campus feed opens all activities with saved pins.
Each pin links to its activity details, and activities at the same spot share a
pin. When creating or editing an activity, select a place from search or click
the map to set a pin. The location field is the venue text shown to attendees
and can include a room number or meeting instructions. Pins are optional.
Activity details open an interactive map centered on the saved pin and provide
an **Open in Maps** link for the device.

Enable **Maps JavaScript API** in Google Cloud and set
`GOOGLE_MAPS_BROWSER_API_KEY` to a separate browser key restricted to that API
and your site's HTTP referrers. For local development, allow
`http://localhost:3000/*`. Set `GOOGLE_MAPS_MAP_ID` to your JavaScript map ID for
deployment. Local development can use the default `DEMO_MAP_ID`.
For local prototyping, a [Maps Demo Key](https://developers.google.com/maps/documentation/javascript/demo-key)
can load interactive maps and markers without billing.

Set `GOOGLE_MAPS_API_KEY` in `.env` to a separate server key that can use
**Places API (New)**. Activity details use the browser key, so Maps Static API
is optional. If you use the existing static image proxy separately, enable
Maps Static API with billing on the server key's project and allow it on that key.
The proxy is available at:

```
GET /api/maps/static?lat=40.015&lng=-105.2705&zoom=15
```

Use the endpoint as an image source, for example:

```html
<img src="/api/maps/static?lat=40.015&lng=-105.2705" alt="Activity location map" />
```

The route validates coordinates and Static Maps dimensions, then fetches the
image server-side so the API key does not appear in browser HTML or JavaScript.

The location picker can search for places around Rexburg through:

```
GET /api/maps/search?q=library
```

The response is normalized to `{ places: [{ name, address, latitude, longitude }] }`.
Search input is trimmed and limited to 100 characters. The server applies a
Rexburg-centered bias, limits results, and returns application-level errors for
invalid input or Google provider failures.

## Scripts

| cmd                         | purpose          |
| --------------------------- | ---------------- |
| `npm run dev`               | nodemon          |
| `npm start`                 | prod start       |
| `npm test`                  | jest + supertest |
| `npm run lint` / `lint:fix` | eslint           |
| `npm run format`            | prettier         |
| `npm run db:check`          | check DB schema  |
| `npm run db:init`           | apply DB schema  |

## Layout

`app.js` (app factory) · `server.js` (listen) · `routes/` · `controllers/` · `models/` · `middleware/` · `services/` · `public/` · `views/` · `tests/`

## Database

PostgreSQL via `pg`. Shared pool in `models/db.js`: `db.query(sql, params)` – always use `$1` placeholders. Sessions stored in Postgres (`session` table auto-created); tests use memory store.

## Optional core PostgreSQL integration tests

Create a dedicated, disposable database whose name ends in `_test` (for example,
`CREATE DATABASE campus_activities_test;`). Never point these tests at development
or production. The PostgreSQL role needs permission to create and drop schemas in
that test database; it does not need permission to create databases during tests.

Set `CORE_TEST_DATABASE_URL` in your shell, using your own local credentials. Jest
does not load `.env` automatically. The following connection string is a placeholder:

```powershell
$env:CORE_TEST_DATABASE_URL = 'postgres://TEST_USER:TEST_PASSWORD@localhost:5432/campus_activities_test'
npm test -- --runInBand coreDatabaseIntegration
Remove-Item Env:CORE_TEST_DATABASE_URL
```

Or in Bash:

```bash
CORE_TEST_DATABASE_URL='postgres://TEST_USER:TEST_PASSWORD@localhost:5432/campus_activities_test' npm test -- --runInBand coreDatabaseIntegration
```

The suite never falls back to `DATABASE_URL`. It rejects database names without
the `_test` suffix and connections matching `DATABASE_URL` when that variable is
set. Use a genuinely separate test database even if your development database
also has a test-like name. Keep real credentials out of tracked files.

Each test creates a unique schema, uses a search path containing only that schema,
and drops it afterward, including when an assertion fails. Existing application
tables are not migrated or deleted. The initialization test invokes the real
`npm run db:init` command with its connection explicitly redirected to the test
database and isolated schema. An empty schema exercises fresh initialization;
rerunning initialization verifies existing user, activity, attendance, and comment
data survives. Other tests verify case-insensitive usernames, coordinate pairing,
activity/user deletion cascades, unrelated data preservation, and a real-model
create -> attend -> comment -> read flow. A forcibly terminated process may leave
a schema named `core_test_<random id>` in the disposable test database.

Without `CORE_TEST_DATABASE_URL`, the suite is skipped. With it configured, a
connection or initialization failure fails the suite rather than silently skipping.
Normal checks require no live database:

```text
npm test -- --runInBand
npm run lint
```

## Comments and profile pictures

Run `npm run db:init` after configuring `DATABASE_URL`, before starting this version.
It creates or upgrades `users.avatar_url` and creates `user_avatars` for uploaded
picture bytes (`BYTEA`) and revision UUIDs. Each user has at most one stored
picture; deleting the user cascades to that picture. Setup is safe to repeat and
preserves existing users and URL-based pictures. Run it before using uploads on
an existing database; the application does not apply schema changes at startup.

| Endpoint                             | Authentication | Request / response                                                                                             |
| ------------------------------------ | -------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET /activities/:id/comments`       | Public         | `{ comments: [...] }`, oldest first                                                                            |
| `POST /activities/:id/comments`      | Login required | Send `{ "message": "See you there!" }`; returns `201` with `{ comment: ... }`                                  |
| `PUT /users/me/avatar`               | Login required | Send `multipart/form-data` with one file field named `avatar` and no text fields; returns `{ avatarUrl: ... }` |
| `DELETE /users/me/avatar`            | Login required | Removes the stored picture or legacy URL; returns `{ avatarUrl: null }`                                        |
| `GET /users/:id/avatar?v=<revision>` | Public         | Returns WebP bytes for the matching revision, or JSON `404` for missing/stale pictures                         |
| `GET /users/me`                      | Login required | Existing `{ user: ... }` response now includes `user.avatarUrl`                                                |

Each comment includes `id`, `activityId`, `authorId`, `authorUsername`,
`authorAvatarUrl`, `message`, and `createdAt`. Author details come from the account,
never from the posted request. Contact information and password hashes are not
included in comments. Messages are trimmed and must contain 1–2,000 characters.
An invalid request returns JSON with `error` and validation `details`; a missing
activity returns `404`.

The profile page offers a file picker, local preview, Save picture, and Remove
picture. Selecting a file does not upload it. The current saved picture remains
until saving succeeds; upload failures preserve it. Controls are disabled during
requests, status messages announce results, and missing/unavailable pictures fall
back to an initial. Preview URLs are released when cleared or leaving the page.

Uploads accept JPEG, PNG, or WebP files up to 5 MiB (5,242,880 bytes; shown as
"5 MB" in the UI) and at most 25 million pixels. Actual file content must match
the declared type. Corrupt, unsupported, and animated pictures are rejected.
Sharp applies orientation, center-crops to 256 x 256, and encodes WebP at quality
80 without original metadata. File-size failures return JSON `413`; invalid
uploads return JSON `400`. Authentication is checked before parsing uploads, and
the session user determines whose picture changes. JSON URL updates are retired;
existing external picture URLs remain visible until replaced or removed.

The data flow is browser `FormData` -> authenticated route -> Multer upload
middleware -> Sharp image service -> controller -> avatar model -> PostgreSQL.
The model uses one connection and a transaction to update picture bytes and the
user's URL together, locking the user row to serialize concurrent changes. Each
replacement gets a fresh revision URL. Profile/comment queries read the URL,
not binary bytes; comments use the author's current URL when loaded. The browser
fetches the image URL separately. Pictures are public, including those displayed
on comments. Image responses use an ETag and `Cache-Control: public, no-cache`
so clients revalidate; a still-current matching ETag can return `304`.

For example, a browser upload uses:

```js
const form = new FormData();
form.append('avatar', fileInput.files[0]);
await fetch('/users/me/avatar', {
  method: 'PUT',
  credentials: 'same-origin',
  body: form,
});
```

Let the browser set `Content-Type` and its multipart boundary. Do not send the
file as JSON or set `Content-Type: application/json`.

For optional live PostgreSQL tests, set `AVATAR_TEST_DATABASE_URL` to a test
database connection string and run `npm test -- --runInBand avatarIntegration`.
Use `NODE_ENV=test` when loading environment configuration into a custom test
launcher; normal `npm test` sets it automatically when not already defined.
These tests use session-local tables in `pg_temp`, discarded after each test;
they do not migrate or change persistent application tables. They verify fresh
initialization, repeated upgrades, binary persistence, transaction rollback,
and the authenticated upload -> comments -> replacement -> removal flow. The
test database must allow temporary tables. Without this variable, these tests
are skipped. Normal `npm test` also covers processing, HTTP contracts, and
frontend behavior using mocked browser/DB boundaries; those checks do not replace
a live browser and PostgreSQL smoke test.

## Open decisions

- Frontend tech (static `public/` for now)

## Workflow

Branch per feature area (auth, activities, interaction, discovery); PR into `main`.
See [WORKFLOW.md](WORKFLOW.md) for the complete workflow and conflict recovery guide.

## Production configuration

Before deploying this version, run `npm run db:init` against the intended application
database. It adds the nullable activity `capacity` column; existing activities stay
unlimited and rerunning initialization preserves saved limits and existing data.
The application does not migrate tables automatically. See
[LAUNCH_READINESS.md](LAUNCH_READINESS.md) for verification and remaining release checks.

When `NODE_ENV=production`, both `SESSION_SECRET` and `DATABASE_URL` are required.
Startup fails immediately if either is missing. Use a long random session secret
and keep all real credentials in environment configuration, not in Git.

The app trusts one reverse-proxy hop in production so secure session cookies work
when HTTPS terminates at a reverse proxy.

Login, registration, and logout reject explicitly cross-origin browser requests,
including opaque (`null`) origins and `Sec-Fetch-Site: cross-site`. The proxy must
preserve the public `Host` header and supply the original HTTPS protocol correctly.
Same-origin browser requests and clients without browser-origin headers continue
to work. Do not expose the application behind an untrusted forwarding proxy.

Malformed JSON returns a generic error without echoing or logging the request body.
New passwords are limited to 72 UTF-8 bytes to avoid bcrypt truncation. Legacy
accounts with longer passwords can still log in; bcrypt's historical 72-byte
prefix behavior remains for those accounts.

### Future self-hosting procedure

The current milestone is local testing; follow [Build and run](#build-and-run) above. No external
hosting is being provisioned now. The steps below are for a later transfer to your
own servers and domains.

Use a host with Node.js 20 or newer (CI uses Node.js 24), PostgreSQL, and HTTPS.
Install the reviewed release with `npm ci --omit=dev`, then run it with `npm start`.
Set `NODE_ENV=production`, the host's `PORT`, a stable random `SESSION_SECRET`, and
the intended `DATABASE_URL` in the host's secret configuration. Follow the database
provider's TLS and certificate requirements; do not disable certificate verification
to work around connection errors. Keep development and test databases separate.

Use exactly one trusted reverse proxy with the Host/protocol behavior described
above. Keep the session secret and application database consistent across restarts
and app instances. Production sessions and processed avatar images are stored in
PostgreSQL, so they require database persistence rather than a writable upload
directory. The database role must be able to create the session table on first use.
The local setup helper is for development, not production provisioning.

Before directing traffic to a release:

1. Confirm CI passed for the exact release revision and record the previous revision.
2. Back up the intended database using the provider's backup tools or `pg_dump`;
   verify that the backup can be restored into a separate database.
3. Run `npm run db:init`, then `npm run db:check` against the intended application
   database. Initialization is repeatable and transactional; run it before starting
   code that expects new columns. It does not replace a backup or provide a down migration.
4. Start the application behind HTTPS. `GET /health` returning `{ "status": "ok" }`
   proves only that the HTTP process responds; it does not check PostgreSQL, schema,
   session writes, or Google Maps. Verify database connectivity separately and test
   real login, an authenticated feed request, activity creation, and logout through
   the public URL. Confirm secure session cookies survive an application restart.
5. Configure the separate restricted Google keys and map ID described above, then
   verify Places selection and interactive pins from the actual deployment origin.
   Automated provider doubles and a working manual-location fallback do not prove
   that live Google configuration works.

For rollback, stop routing traffic to the failing release and redeploy the recorded
working revision with the same database and session secret when its schema remains
compatible. The current capacity change is additive; leave that column in place
when rolling application code back. For an incompatible schema change, restore the
verified backup into a separate database, validate it, and explicitly choose the
cutover after accounting for writes since the backup. Do not drop production tables
or run integration tests against production as a rollback step.

### Required CI protection helper

`bash scripts/configure-github.sh` is an administrator-only maintenance command for
`davidav5000/team7repo` main. It requires Node.js, Bash (Git Bash on Windows), an
authenticated GitHub CLI with repository administration permission, existing
status-check protection, and a completed **Test and lint** run so GitHub can select
its provider. It is not part of application startup or deployment.

The helper reads the current required checks and adds **Test and lint** only when
missing. It preserves strictness and existing check/app bindings, leaves unrelated
branch protection and repository settings alone, and makes no update when the
check already exists. An unreadable, incomplete, or inconsistent response stops
the command before any mutation. It does not create broad protection rules.
Avoid concurrent protection edits while it runs: GitHub's checks-array update is
a read/modify/write operation without an atomic lease. Review the resulting checks
in GitHub after running it.

The existing required gate was verified using [temporary PR #62](https://github.com/davidav5000/team7repo/pull/62):
**Test and lint** was required and failed solely on the intentional probe, while
the PR remained blocked. That draft PR was closed without merging and its branch
deleted; no failing probe belongs in a release. This verifies CI protection, not
deployment readiness.

## Attendance limits and discovery

Create and Edit offer **Attendance limit (optional)**. Leave it blank for unlimited
attendance, or enter a whole number from 1 through 100,000. Hosting does not
automatically reserve a spot. The activity page shows remaining spots, disables
joining a full activity, and lets existing attendees withdraw. Withdrawals free a
spot. The database serializes admission and limit changes so simultaneous requests
cannot overbook; joining again as an existing attendee is safe.

`POST /activities` and `PUT /activities/:id` accept `capacity` as an integer or
`null` (blank form values also mean unlimited). Omitting it on creation means
unlimited; omitting it on update preserves the saved limit for older clients.
Invalid values return `400`; lowering a limit below current attendance returns
`409`. Activity and My Activities responses include `capacity`. Attendance
responses include `capacity`, `remainingSpots` (`null` for unlimited), and `isFull`.
A new join at capacity returns `409` with `{ "error": "This activity is full" }`.

The feed supports text/host search plus location and From/Through date filters.
Text search matches title, description, location, host name, and username.
Filters are combined, saved in the URL, restored by browser Back/Forward, and
cleared together by Clear. The `GET /activities` query fields are `q`, `location`,
`from`, and `to`; dates use `YYYY-MM-DD`, including the entire Through date in the
database timezone. Feed and listing access require a signed-in session.

Attendance and discussion load independently of activity details. A failed
section offers a retry without hiding the activity. Failed writes preserve the
draft, and a successful comment/reply followed by a failed refresh is identified
as posted so it is not accidentally sent twice.

The optional `CORE_TEST_DATABASE_URL` suite also exercises two real accounts
through registration/login/logout, filtered discovery, activity ownership,
capacity conflicts and concurrent admission, discussion ownership/replies,
privacy, My Activities, and deletion cascades. It uses the same isolated schemas
and dedicated `_test` database guard described above. Live avatar coverage remains
in the separate `AVATAR_TEST_DATABASE_URL` suite.

### Private local database setup (macOS)

With PostgreSQL installed, run `npm run setup:local`, then `npm start`.
The setup creates a private project database on `127.0.0.1:55432`, applies
`db/schema.sql`, and writes generated credentials to the ignored `.env` file.
It leaves an existing non-placeholder database configuration alone and refuses
to replace it. Database files stay in ignored `.local-postgres/`.
If PostgreSQL tools are elsewhere, set `POSTGRES_BIN` to their bin directory.
Run setup again after restarting your Mac to start the database again.
Stop it with `npm run db:local:stop`; saved accounts and activities are retained.

Open `http://localhost:3000/register.html` (use the app server, not Live Server).
Register an account, then open Create and post an activity. Log out and sign in
with the same account to verify login and saved activities. Posting requires a
session; the backend identifies the activity creator from that session.
Never commit `.env` or share its generated credentials.

## Activity covers, categories, and student profiles

Before starting this version against an existing application database, run
`npm run db:init` explicitly with the intended `DATABASE_URL`. The additive upgrade
preserves existing records, gives existing activities the **Other** category and no
cover image, and initializes biography, major, and interests as empty strings.
The application does not migrate the database at startup.

Create and Edit accept an optional **Cover image URL** and a category. Cover images
use an HTTPS URL of at most 2,048 characters without embedded credentials; a blank
or `null` URL clears the image. The browser loads the remote image directly, so
choose a host you trust and have permission to use. Missing or unavailable images
use the card's blue-and-white fallback. The server stores the URL rather than
fetching or uploading image bytes. Supported categories are **Social**, **Sports**,
**Arts**, **Academic**, **Service**, and **Other**. Older clients that omit these
fields keep saved values on edit; new activities default to no cover and **Other**.

`GET /activities` also accepts an exact `category` filter, combined with the existing
search, location, and date filters. `GET /activities/discovery` requires a signed-in
session and returns `{ upcoming: [...], trending: [...] }`, with at most five future
activities in each list. Upcoming is ordered by start time and ID; trending is
ordered by current **going** count, then start time and ID. Sidebar discovery is
campus-wide and independent of the feed's selected filters. No sample activities
are inserted or returned.

`GET /users/me` includes `biography`, `major`, and `interests` for the signed-in
student. `PUT /users/me` requires authentication and accepts all three fields as
strings: biography up to 1,000 characters, major up to 100, and interests up to 300.
Interests are free text, with commas suggested for separating topics. Values are
trimmed; empty strings clear a field. The session identifies the account being
updated. The response is `{ user: ... }` with profile fields and the saved avatar
URL, excluding contact information and password hashes. Validation failures return
`400` with `{ error, details }`; a missing account returns `404`.

Profile activity lists continue to use `/users/me/activities`. Past registrations
reflect the student's **going** status for activities whose start time has passed;
the app has no check-in data and does not claim verified attendance.
