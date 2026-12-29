# Octos Learn public deployment runbook

This runbook deploys the public BYOK release on a dedicated Linux VPS. It uses
email-verified self-registration. Browser ASR/TTS and optional Jev use each
account's own credentials through the product adapter; APK calls are direct.

## Full-BYOK cutover (deployed 2026-10-20)

The user explicitly requested production deployment before TV E2E acceptance.
Public Octos now runs the unmodified official stable release `2.0.3+fca32c4`.
The matching frontend and product adapter are deployed, and the public APK is
installed on the Android 13 TV. Seven isolated device Keystore tests pass;
real-provider TV E2E and Android 8.0 device acceptance remain pending. See the
[deployment record](BYOK_PUBLIC_DEPLOYMENT_2026_10_20.md) for evidence and rollback.

The current implementation uses unmodified Octos plus this repository's
`services/byok` adapter. It replaces the old hosted-TTS process on 50081;
it does not run alongside a second funded speech service. The older sections
below describe the previous production deployment and are not a BYOK credential
recipe. Follow [the current architecture](BYOK_WITH_EXISTING_OCTOS_PLAN.md)
for credential handling and the remaining Android device acceptance gate.

Before any production switch:

1. Back up existing profile data and legacy encrypted settings with their private
   permissions. Do not export plain keys or put them in deployment environment.
2. Install the product service on the Octos host with the one copy command under
   [Learning history service](#learning-history-service-candidate-not-deployed),
   step 1. `services/byok/start.mjs` loads the rest of that service when it
   starts, so its two files alone do not run. The updated `octos-learn-hosted-tts.service.example` deliberately reuses the
   existing unit but points its working directory to `services/byok` and runs
   `start.mjs`. Set `OCTOS_BASE_URL` and `OCTOS_REGISTRY_ROOT` using the updated
   `deploy/hosted-tts/hosted-tts.env.example`, installed as
   `/etc/octos-learn/byok.env`; no vendor secrets are required.
3. The adapter must run as the Octos service account and be able to read its
   private 0600 profile files. The example unit makes that registry read-only in
   the adapter process. Profile changes go through existing Octos HTTP APIs.
4. Apply the new Nginx `/api/learn/byok` route to 50081 with no caching, 8 MiB
   request limit and preserved Host / Authorization. Keep the generic Octos
   API on 50080. Close the withdrawn `/api/my/client-services` routes and old
   platform speech routes; the legacy native-config endpoint only returns off.
5. Verify anonymous product requests return 401. Verify an authenticated account
   sees metadata without any key; `POST .../prepare` migrates only that account's
   previous encrypted candidate settings when present. Never overwrite failed
   migration with an empty configuration. Recheck another account cannot select
   the first with X-Profile-Id.
6. Build and deploy the matching static frontend **only** with
   `scripts/deploy-public-web.sh`. This script still deploys only the frontend;
   it does not install/restart the product service, Octos or skills. Coordinate
   the service and frontend cutover and rollback to avoid a half migration.
7. Check microphone recognition, test voice and generated-course narration using
   the account's own saved Speech Key. A previous hosted-platform Key is never
   sent to a browser/APK. TV users enter their own Key once on the TV; no saved
   server Key is downloaded, including after app restart or remote key changes.

The original Android 8.0 pre-deployment gate was deferred by the user's explicit
2026-10-20 instruction to deploy publicly and then test the APK. This is not
evidence of Android 8.0 or real-provider TV acceptance. Keep PR #59 as Draft
until its remaining acceptance is completed; no main merge was performed.

## Guest showcase and optional trial codes

The guest catalog uses reviewed, digest-locked archives. For a release build,
set `OCTOS_WEB_COURSE_PACK_DIR` to the reviewed release directory containing
`<packId>/<version>/archive.ocpack` for each entry in the embedded lock.
Use `OCTOS_EMBEDDED_PACKS_JSON` to select a different reviewed lock.
Run `pnpm build:public` and verify the expected titles in the generated embedded
catalog before publishing. The same preparation runs for development.
A complete local archive cache also works. With neither source nor cache,
a default source checkout builds with the three local examples and a warning.
Missing or changed archives in an explicitly supplied release fail the build.
To verify the prepared release archives in the browser, run
`OCTOS_TEST_RELEASE_SHOWCASE=1 pnpm exec playwright test -c playwright.showcase.config.ts`.
Omit the flag to run with the tracked test fixture.

Trials are off by default. Configure only the product service environment.
Keep credentials out of build inputs, profiles, client configuration and logs.

| Setting | Purpose |
| --- | --- |
| `OCTOS_TRIAL_LLM_API_KEY` | Dedicated server credential |
| `OCTOS_TRIAL_LLM_BASE_URL` | Trusted HTTPS API base including its version prefix |
| `OCTOS_TRIAL_LLM_MODEL` | Model supporting structured JSON responses |
| `OCTOS_TRIAL_LLM_FAMILY` | `openai` for Chat Completions compatibility |
| `OCTOS_TRIAL_DAILY_LIMIT` | Global dispatches per UTC day, default 50, zero pauses spending |
| `OCTOS_TRIAL_DB` | Private writable SQLite file, defaults to `trials.sqlite` beside the history database |
| `OCTOS_TRIAL_TRUST_PROXY` | Set to `true` only behind the example loopback proxy which overwrites the client IP and scheme |

Serve the trial endpoints over HTTPS. Keep the product listener private.
The proxy must preserve Host and Origin. All workers must use the same
database and daily limit. The service accepts five redemption attempts per
client IP in a 60-second window. Sessions expire after seven days or when
the code expires or is revoked. Clearing a session invalidates its cookie.
Redeeming the same code on another device shares the remaining credits.

Set `OCTOS_TRIAL_DB=/var/lib/octos-learn/learning/trials.sqlite` in the
production service environment. Run the CLI from the release root as the
service account with that same path, even when the shell has no service settings.
Capture newly issued codes privately. Only their hashes are stored.

```bash
DB=/var/lib/octos-learn/learning/trials.sqlite
node scripts/trial-codes.mjs create --db "$DB" --count 10 --credits 3 --campaign launch --expires-days 7
node scripts/trial-codes.mjs list --db "$DB"
node scripts/trial-codes.mjs stats --db "$DB"
node scripts/trial-codes.mjs revoke --db "$DB" --code "$TRIAL_CODE"
```

Each accepted lesson or request for AI feedback reserves one credit from both
budgets in a single transaction before calling the provider. Invalid input,
unavailable configuration and refused reservations cost nothing. Once the
reservation commits, errors and timeouts count because the provider may have
received the request. There are no automatic retries. Guest lessons use
text-only OLL cards and recorded courses use bundled narration. Trial
sessions grant no access to account data, saved whiteboards or BYOK settings.

## 1. Server layout

Use a dedicated, non-login service account and keep code, configuration, and
persistent data separate:

```text
/opt/octos-learn/bin/octos          Octos binary
/opt/octos-learn/web/               contents of octos-learn/dist
/opt/octos-learn/skills/learning-coach/  product-owned learning runtime
/opt/octos-learn/services/hosted-tts/    optional public hosted-TTS service
/opt/octos-learn/course-packs/           reviewed immutable CoursePack releases
/etc/octos-learn/config.json        non-secret Octos configuration
/etc/octos-learn/octos-learn.env    SMTP and service secrets (0600)
/etc/octos-learn/hosted-tts.env     platform TTS credential (0600)
/var/lib/octos-learn/hosted-tts/audio-cache/  private persistent narration cache
/var/lib/octos-learn/octos/         users, profiles, sessions, whiteboards
/var/lib/octos-learn/hosted-tts/    hosted-TTS quota and usage database
/var/lib/octos-learn/runtime/       process working directory only
```

The Octos process listens only on `127.0.0.1:50080`; the optional hosted-TTS
service listens only on `127.0.0.1:50081`. Nginx is the only public listener.

## 2. Build artifacts

Build the web application from a clean `octos-learn` checkout:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm build:public
```

Build Octos from a clean `octos` checkout. The `api` feature is required for
`octos serve`:

```bash
cargo build --release -p octos-cli --features api
```

Deploy `dist/` and `target/release/octos`; do not run Vite on the VPS. For a
public release with platform-funded narration, also deploy
`services/hosted-tts/` unchanged. It uses only Node.js built-ins and does not
require `npm install`.

CoursePacks are published separately from the web build. Build and validate
them from a clean `octos-course-library` checkout, then run its publication CLI
against `/opt/octos-learn/course-packs`. Never copy an unreviewed source
directory or an Octos learner session into this public location. The
publication procedure is documented in the library's
`docs/SERVER_PUBLISHING.md`.

For hosting through the product service, set
`OCTOS_LEARN_COURSE_PACKS_DIR=/opt/octos-learn/course-packs` in
`/etc/octos-learn/byok.env` (0600). Use a dedicated reviewed directory with
`catalog.json` and versioned assets under `releases/<packId>/<version>/` or
`<packId>/<version>/` for a prepared embedded tree. The product service omits
missing archives and fills missing topic and grade labels from matching
`embedded-course-packs.json` pins in that directory or the reviewed K–12
syllabus installed with the service. Replace both CoursePack
aliases in the nginx example with proxies to `http://127.0.0.1:50081`,
preserving the request URI and range headers. The default aliases bypass
the product service and its catalog URL rewriting. An unset directory leaves
the product routes disabled and lets the app fall back to embedded packs.

## 3. Install configuration

1. Copy `deploy/octos/config.json.example` to
   `/etc/octos-learn/config.json`.
2. Copy `deploy/octos/octos-learn.env.example` to
   `/etc/octos-learn/octos-learn.env`.
3. Replace `learn.example.com`, SMTP fields, the SMTP password, the private-ASR
   control URL, and its server-to-server service token.
4. Deploy the tested `learning-coach` package to
   `/opt/octos-learn/skills/learning-coach`, keep it root-owned and executable,
   and set `OCTOS_SKILLS_PATH=/opt/octos-learn/skills`. Do not install a copy in
   each user's profile: this is a product runtime dependency, not a user-managed
   extension.
5. Each user selects the lesson model in Settings. Do not set `OLL_PROVIDER`
   or `OLL_MODEL` in the product service environment. User model API keys
   remain profile-scoped. Verify that the service environment contains no
   `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `VERTEX_*`, or `OCTOS_AUTH_TOKEN`;
   administrator tokens belong in the server `config.json`.
6. Set `allow_self_registration` to `true` for public email-verified signup.
   Set it to `false` to return to invite-only access. Never add `--solo` on a public server.
7. Create `/var/lib/octos-learn/runtime`, owned by the Octos Learn service
   account with mode `0700`. Do not configure `appui.default_session_cwd` for
   this multi-user deployment. Octos must derive a separate workspace under
   each profile and session so generated lessons remain visible to
   `session/files.list` and isolated from other users.
8. Set ownership to the Octos Learn service account for persistent data. Keep
   the environment file root-owned and mode `0600`.
9. Copy the systemd unit and Nginx configuration, update hostnames and TLS
   paths, then validate them before reload. The hosted Learn proxy should return
   `404` for `/api/my/profile/skills` and `/api/my/profile/skills/*`; the generic
   Octos backend retains those routes for other products, but Octos Learn does
   not expose user Skill installation.
10. Optional hosted narration: copy `deploy/hosted-tts/hosted-tts.env.example`
    to `/etc/octos-learn/hosted-tts.env`, fill the dedicated platform TTS
    credential, and keep it root-owned mode `0600`. Install
    `deploy/systemd/octos-learn-hosted-tts.service.example`; create
    `/var/lib/octos-learn/hosted-tts` owned by the service account. Do not place
    this credential in the Octos environment or an administrator profile.
    The temporary public deployment policy (2026-10-04) explicitly sets
    `OCTOS_LEARN_TTS_PLATFORM_TOKEN_DISTRIBUTE=1` to preserve Android direct
    synthesis and avoid the Singapore audio round trip. Preserve this value
    when upgrading the service, then verify native narration after restart;
    do not replace the existing environment file with an unfilled example.
    This opt-in distributes the shared platform credential to authenticated
    clients outside hosted quota enforcement. See
    [the TTS policy](PUBLIC_ONBOARDING_AND_TTS.md) before changing it.
11. For CoursePacks, create `/opt/octos-learn/course-packs` on the publication
    filesystem, owned by a dedicated operator or the non-login service
    account. Nginx needs read/traverse access to `catalog.json` and
    `releases/`, including `/opt` and `/opt/octos-learn` parent directories;
    the publisher keeps `catalog.source.json` and `audit.ndjson` mode `0600`.
    The example Nginx config exposes only the public catalog and releases,
    ahead of the generic `/api/` proxy. Do not enable directory indexing or
    point the alias at the entire CoursePack root. Run the library publisher's
    `init` command once so an empty `200` catalog exists before the first
    approved release.

The first administrator must already exist in the Octos data directory. After
login, public registration admits a new user after email verification; it does
not grant administrator privileges or copy model credentials. In invite-only
mode, manage invitations at **Settings → Access → Authentication → Allowed
Emails**. See [Public onboarding and platform TTS](PUBLIC_ONBOARDING_AND_TTS.md)
for setup cards, optional services, shared voice budgets, and migration.

## 4. Start and verify

After installing the unit:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now octos-learn
curl --fail http://127.0.0.1:50080/health
sudo systemctl enable --now octos-learn-hosted-tts
curl --fail http://127.0.0.1:50081/health
sudo nginx -t
sudo systemctl reload nginx
curl --fail https://learn.example.com/health
```

Then verify in a private browser window:

1. With `allow_self_registration=true`, a new email can complete OTP login and
   receives one normal user account and one isolated profile. It must not gain
   administrator access or inherit another user's credentials.
2. A second new email receives a different profile and cannot see the first
   user's courses, files, handwriting, images, or model settings. If the server
   is deliberately returned to invite-only mode, separately verify that an
   uninvited email cannot finish registration.
3. Save and test a user-owned Gemini key and primary model in Settings, then
   generate a lesson. Verify the trace uses that model and `route_source=profile`.
   Change the saved model and confirm the next lesson follows the new selection;
   an in-flight lesson keeps its original model.
4. A newly registered user can generate a lesson without installing
   `learning-coach`; Settings has no Skills page and the hosted user Skill API
   returns `404`.
5. Refreshing the page preserves the current whiteboard and course history.
6. A second user cannot see the first user's courses, files, or model settings.
7. Without personal TTS, narration uses the hosted pool and increments only
   that user's usage. With personal TTS configured, narration uses the personal
   route and hosted usage does not increase. A normal user cannot update limits
   or read platform-wide usage.
8. Enabling voice obtains a one-time ASR grant, creates an Agora session, and
   produces a lesson from the returned final transcript without exposing the
   long-lived service token in browser storage or network responses.
   Confirm the session response sets its HttpOnly cookie with
   `Path=/private-asr/` and the subsequent
   `/private-asr/ws/client/<session-id>` request upgrades with HTTP `101`.
   HTTP `201` from session creation alone is not sufficient: HTTP `403` on the
   event WebSocket usually means the proxy did not translate the trusted Learn
   origin to the ASR control plane origin; HTTP `401` means the session cookie
   was not sent to the WebSocket path.
9. During lesson narration the private-ASR publisher is disabled; after the
   lesson the first intentional utterance is handled exactly once.
10. Send a camera image, confirm its question-card preview and enlarged view
   load, then refresh and check again. The `/api/` and `/private-asr/` proxy
   locations must use `^~`: otherwise the static-asset regex intercepts API
   file URLs ending in `.jpg` or `.png`, returning an Nginx 404 even when the
   uploaded file exists. Confirm an image response is `200 image/jpeg` (or
   `image/png`) and does not receive the static assets' public cache policy.
   Keep configuration backups outside `sites-enabled/`; Nginx may load every
   file there, including `.orig` backups.
11. After publishing a reviewed CoursePack, confirm its catalog metadata,
    archive digest, file URLs, cache headers, and pinned older-version URL.
    A withdrawn version should disappear from the catalog but remain
    byte-identical at its immutable archive URL.

## 5. Upgrade and rollback

For the web frontend, use `scripts/deploy-public-web.sh` from a clean
`octos-learn` checkout after `pnpm build:public`. It mirrors `dist/` onto the
server with `rsync --delete` (via `sudo rsync` so root-owned files can be
replaced), keeps a single `web.bak-pre-deploy` rollback directory, and then
verifies that every referenced asset in `dist/` returns `200` on the public
URL — this catches partial deploys (e.g. `index.html` uploaded without its JS
chunks) immediately. Use `--verify` to re-check without deploying.

Before every upgrade, back up `/var/lib/octos-learn/octos` and
`/var/lib/octos-learn/hosted-tts` with encryption. Back up the root-only
hosted-TTS environment separately; never place it in source control.
Keep the previous Octos binary and previous web directory next to the new
artifacts. Upgrade the binary, static files and hosted-TTS service source
without replacing either data directory. Restart both services, check both
loopback health endpoints, then reload Nginx.

Keep skill rollback copies outside every directory named by
`OCTOS_SKILLS_PATH`. Each immediate child containing `manifest.json` is scanned
as an active skill, regardless of suffixes such as `.rollback` or `.backup`.
Two children declaring the same manifest ID make Octos reject that skill
entirely. For this deployment, store Learning Coach rollback copies under
`/opt/octos-learn/backups/skills/`, never alongside the active
`/opt/octos-learn/skills/learning-coach/` directory. Before restarting, verify
that the active root contains exactly one Learning Coach manifest:

```bash
find /opt/octos-learn/skills -mindepth 2 -maxdepth 2 -name manifest.json -print
```

If verification fails, restore the previous binary and web directory and
restart the service. Do not roll back or overwrite the data directory unless a
documented data migration explicitly requires it.

## 6. Operational checks

- Alert when disk usage exceeds 75%, the Octos service restarts repeatedly, or
  `/health` fails.
- Search logs after every release for credential-shaped values. API keys,
  session tokens, OTP codes, and SMTP passwords must not appear.
- Keep ports other than SSH, HTTP, and HTTPS closed at the firewall.
- Keep the existing Agora service independent. Do not copy its App Certificate,
  Bridge secret, service token, or shared operator token into the public
  frontend. The service token belongs only in Octos's root-owned environment
  file.

The profile-model lesson change requires Learning Coach commit `a37c9eb` or later
(on `codex/profile-model-lessons` until reviewed). The code is not yet deployed.
For startup-pinned local profiles, saved model changes require a service restart.


For the profile-model feature, upgrade **Octos → Learning Coach → frontend**.
Remove `OLL_*` at any time; profile-mode Coach ignores these overrides. Before
upgrading Octos, confirm the actual live commit: this branch starts at
`ae230ce0`; an older deployed version also brings intervening upstream changes,
which need a separate review. The feature itself only needs an Octos that
includes #2227 (`25ff2734`), which exports the profile model to skills.

Strict BYOK is a deployment requirement, not Octos code: Octos falls back to
the service process environment when a profile has no key. The service
environment must therefore contain no model credentials (`GEMINI_API_KEY`,
`GOOGLE_API_KEY`, `VERTEX_*`, `OPENAI_API_KEY`, ...) and no `OCTOS_AUTH_TOKEN`
(keep the admin token in `config.json`). Check this before every start.


## Learning history service (candidate, not deployed)

Phase two adds raw learning records to the existing product process on 50081.
It does not add another authentication system or process the teacher's memory.
These instructions describe a candidate release; implementation and acceptance
status are tracked in [the phase-two implementation record](personalized-teachers-phase2/IMPLEMENTATION.md).

1. Install the product service's files together, from the root of the matching
   release, keeping their relative paths. Copy the directories whole, with
   everything under them. The product server loads the entire worksheet bank,
   including `services/learning-history/worksheet-bank/geometry.mjs` and
   `services/learning-history/worksheet-bank/review.mjs`, along with
   `services/learning-history/worksheet-facts.mjs`,
   when the service starts, also while worksheets are off, and three files under
   `src/` are read then too. With any of them missing the service does not start
   at all. `services/product-server.test.mjs` runs this very command and starts
   the service from the copy, so keep it here and in one piece:

   ```bash
   RELEASE=/opt/octos-learn
   tar -cf - --exclude '*.test.mjs' --exclude '*.fixture.sql' --exclude '*.d.mts' \
     services/product-server.mjs services/course-packs services/byok services/learning-history services/learner-lessons scripts/trial-codes.mjs \
     scripts/k12-flagship/syllabus.json src/learning/map/topic-names-zh.json src/learning/map/topic-names-en.json src/i18n/messages/en.json \
     | tar -xf - -C "$RELEASE"
   ```

   Use Node with both `node:sqlite` `DatabaseSync` and `backup` available;
   the production host was checked read-only with Node 22.23.2.
2. Before restarting the service, create `/var/lib/octos-learn/learning`
   owned by its actual service user, mode 0700. Add
   `OCTOS_LEARN_HISTORY_DB=/var/lib/octos-learn/learning/history.sqlite` to
   `/etc/octos-learn/byok.env` (0600). Keep credentials in Octos profile
   storage. Install the matching unit's `ReadWritePaths` permission and run
   `systemctl daemon-reload`. Database files are private, never web assets.
   The worksheet routes (docs/WORKSHEETS.md, still on trial) stay off unless
   `OCTOS_LEARN_WORKSHEET_PROTOTYPE=true` is set there; do not set it in production.
2a. Topic analysis runs as Learning Coach's `learning.topics.analyze`
   background action inside Octos and posts its result to
   `/api/learn/history/analysis/callback/<job>` with a single-use capability.
   Set `OCTOS_LEARN_HISTORY_URL=http://127.0.0.1:50081` in
   `/etc/octos-learn/octos-learn.env` (see the example) and install Learning
   Coach 0.17.0 or later, which bundles the topic catalog. The callback needs
   no Nginx location: Octos reaches the product service on loopback.
3. Install the `/api/learn/history/` Nginx location from the matching example,
   proxying to 50081 with Host and authentication preserved, cache disabled and
   a 1 MiB request limit. Validate with `nginx -t` before reloading. Without
   this location, the generic `/api` route reaches Octos on 50080 instead.
4. Back up before changing code or schema. Use the online SQLite backup helper
   as the service account, with an explicit database path and a **new** private
   destination on protected storage:

   ```bash
   node services/learning-history/backup.mjs /var/lib/octos-learn/learning/history.sqlite /private-backups/history-20261021.sqlite
   ```

   Replace the destination with the real approved backup directory and a unique
   name. The helper refuses to overwrite files. Do not copy only the live
   `.sqlite` file: committed changes may still be in `-wal`. This backup covers
   learning facts, deletion receipts and pending message/session-cleanup tasks; Octos profiles, keys, sessions and
   memory require their own existing backup procedure.
5. Restore first to a separate private path and verify expected test records
   and deletion receipts there. For a production restore, stop the product
   service, preserve the entire old database directory as the rollback copy,
   and install the restored database in a fresh 0700 directory owned by the
   service user, file mode 0600. Never combine a restored main database with
   stale `-wal`/`-shm` files. Restart and check authenticated reads through Nginx.
   Production rollback/restore must explicitly account for records received
   after the backup; do not silently discard them.
6. Schema 3 is created transactionally; schema 1/2 databases migrate in one transaction. An unrecognized schema fails rather
   than downgrading or deleting data. Roll back the code, route and unit
   together only when the prior code can read the saved schema. Otherwise keep
   the new database intact and resolve compatibility before resuming writes.
   The frontend deployment script does not publish these modules, the unit,
   Nginx configuration or database backups.
7. Verify anonymous history requests return 401, records are isolated between
   two automated fixture accounts, and BYOK still works. Do not create fake
   classroom memories in a person's real account to perform negative tests.
   Complete the device and classroom acceptance before describing history as
   available to students.
8. Release the matching frontend and product modules together. Raw learning
   facts can sync independently of Octos message copies. Message delivery must
   remain gated until Octos explicitly negotiates
   `session.append_message.full_history_retry.v1` (upstream PR #2854 merged as
   `413b4b68`; verify the deployed binary actually negotiates it).
   Older builds leave durable copies pending; do not remove that check.
9. Keep unreviewed topic mappings inactive. The candidate slope course map is
   pinned to archive and taxonomy versions but still needs the documented
   content review. Missing mappings mean unknown progress, not zero mastery.
   A successful Octos session-delete receipt is not proof that all memory or
   physical copies were erased. Preserve pending cleanup state in backups.
