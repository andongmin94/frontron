# Changelog

## Unreleased

These changes describe repository source, not a newly published npm version.
The package manifests remain at `0.13.4` during stabilization; that number does
not identify this unpublished source on the registry. Select a fresh matching
version and complete [release preparation](docs/RELEASING.md) before publication.

### Changed

- The create-frontron starter ships every current shadcn/ui component
  (shadcn 4.23.0, `base-nova`, Base UI, Tailwind CSS 4, 63 components) instead
  of the plain-CSS screen. `shadcn/tailwind.css` is ejected into
  `src/index.css` so the shadcn CLI and its ts-morph → minimatch chain are not
  installed; a fresh npm install audits clean. The starter screen uses Card,
  Badge and Button, and the `.dark` class follows the OS color scheme.

### Security

- npm, pnpm and Yarn starters and retrofits move `app-builder-lib`'s pinned
  `semver` 7.7.x to `^7.8.6` (GHSA-rfgr-cjwv-66j6, moderate, published
  2026-12-15). Both package lockfiles also resolve semver 7.8.6.
- npm, pnpm and Yarn starters and retrofits now also move electron-builder's
  `tar` 7.x to `^8.1.8` (node-tar advisories of 2026-12, high) and
  `@electron/rebuild`'s `node-gyp` 12.x to `^13.2.0`, whose tar 8 matches. Each
  package is skipped when the project already overrides it. A real npm
  retrofit build produced NSIS, zip and tar.gz targets with tar 8.
- `release.mjs verify` and the consumer smoke runs judge `npm audit` through
  `scripts/audit-policy.mjs`: moderate and above fail unless
  `security/audit-exceptions.json` lists the advisory with its scope,
  reachability analysis and expiry. The only entry is glob GHSA-c6wh-w8c3-cv3g
  in generated apps, which has no compatible fix and no reachable caller.
- The frontron and create-frontron build toolchains override `svgo`'s
  `css-select`/`css-what` to the fixed 7.x/8.1 lines (css-what advisories of
  2026-12-10); both packages audit clean again.

### Fixed

- `frontron doctor` reports whether the managed electron-builder minimatch
  override still applies, from the ranges the installed packages request.
  `frontron init`, `doctor` and Bun starters warn that Bun cannot mitigate it.
- The starter `<meta>` CSP drops `frame-ancestors`, which browsers ignore in
  meta; the Electron response header keeps it.

- Recovery checks recorded before/after states and refuses to overwrite or
  delete conflicting user edits. Unsafe links and unrecognized partial writes
  preserve both files and the journal instead of forcing restoration.
- Transaction journal snapshot permissions are validated against the actual
  captured Unix permission-bit range before recovery. Invalid journal metadata
  is rejected without modifying the current files or discarding the journal.
- Help, doctor, dry-run and unapproved commands do not recover pending work.
  Explicit recovery exits before a new operation is planned.
- Windows path canonicalization and owned-process-tree shutdown are covered by
  real Electron consumer checks.
- The private renderer proxy streams request bodies using Node fetch with
  manual redirects. Only localhost/127.0.0.1 aliases of the exact runtime HTTP
  port are rewritten to the stable application origin.
- npm starters and retrofits override only the electron-builder `minimatch`
  majors affected by GHSA-g3hv-75wg-m249 (`minimatch@>=9 <12` → `^11.0.8`).
  An unscoped override forced minimatch 11 onto glob 7, `@electron/asar`,
  dir-compare and filelist, whose minimatch 3/5 default-export calls then
  failed. Existing user `minimatch` overrides, scoped or not, are left alone.
- pnpm and Yarn projects get the same scoped mitigation in their own syntax:
  parent-scoped `pnpm-workspace.yaml` overrides and Yarn `resolutions`, both
  recorded as ownership claims and restored by clean. Starters keep the npm
  `overrides` field only for npm. Bun has no safe equivalent and gets none;
  see the [support matrix](docs/SUPPORT.md#electron-builder-dependency-advisories).
- Iconless retrofits receive the managed canonical SVG packaging default.
  Custom icons/settings and edits to managed icons remain subject to ownership
  checks during update and clean.

### Maintainability

- High-branching CLI, doctor, init/package patching, clean planning/application,
  manifest validation and dry-run reporting paths are split into focused helpers.
  Safety-sensitive orchestration points include concise Korean comments so the
  recovery and ownership boundaries are visible without tracing every branch.
- The Frontron cyclomatic-complexity gate is reduced from the previous 50-point
  ceiling to 20 after the orchestration and parsing paths were decomposed.
  `frontron` and `create-frontron` now enforce the same 20-point ceiling.

### Validation and release process

- Verify and native consumer workflows run daily and macOS every other day on a
  schedule, so the same checks repeat without code changes. Concurrency groups
  include the event so a push no longer cancels a scheduled run.
  `node scripts/ci-history.mjs` accumulates job results in
  `docs/ci-history.json` and renders `docs/CI_HISTORY.md`.

- `npm run check` also runs `oxfmt --check`, so `node release.mjs verify` and CI
  catch formatting drift. Hand-aligned package.json files are excluded from the
  formatter, which had been undoing their alignment.
- npm 12 prints `npm pack --json` as an object keyed by package name; package,
  release and consumer smoke tests accept both shapes. Verify adds an Ubuntu
  Node 26 (npm 12) quality job. The full verify passes on Windows with Node 26.
- A generated starter passes its own `format:check` immediately; template
  Electron files and the task runner were reformatted with the template config.
- `actions/upload-artifact` moves from v4 to v7.0.2 (Node 24 runtime).

- Real React/Vite starter and retrofit development and distribution checks on
  Windows x64, Linux x64 and macOS 15 ARM64; Windows MSI/portable and macOS
  ZIP/DMG are included. See the [support matrix](docs/SUPPORT.md) for exclusions.
- A real Linux Next.js 16.3.4 standalone fixture with application-owned nonce
  CSP checks hydration, APIs, assets, redirects and client-side navigation.
- CSP tests distinguish parser-inserted scripts and inline event handlers from
  scripts permitted by strict-dynamic; production security is not weakened.
- Explicit local verification and npm publication replace obsolete Actions-only
  publishing assumptions. CI now also verifies pushes to `main`.
- Active workflows use `actions/checkout@v7.0.1` and `actions/setup-node@v7.0.0`
  so repository checks do not rely on the deprecated Node 20 action runtime.

### Intentional compatibility boundaries

- Only current manifest/journal schemas are accepted; old state is rejected,
  not migrated. Preserve a full project/journal backup before intentional manual
  recovery or removing an old integration. Do not delete a journal merely to
  silence a warning. See [recovery](docs/RECOVERY_AND_VALIDATION.md).
- CLI commands are the supported interface; internal JavaScript modules are not
  a public API. No legacy publish command or transport fallback is restored.
- Real server-adapter support is limited to the stated Next.js fixture.
  Authentication/cookies, other real frameworks, signing/notarization and
  additional platform/package-manager combinations are not certified.
