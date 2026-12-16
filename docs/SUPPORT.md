# Support and validation matrix

This is the entry point for the repository's tested scope. **Implemented** means
code exists; **verified** means the named consumer actually ran on the specified
platform. Neither means every framework configuration, installer or package
manager is covered. Repository validation does not establish which code is in an
npm release; see [Unreleased](../CHANGELOG.md) and [releasing](RELEASING.md).

## Primary path: React/Vite with npm

Both a new `create-frontron` app and an initially iconless `frontron` retrofit are
included. The baseline uses Node 22; package metadata requires Node `22.15+`.
Dependency ranges are resolved during consumer installation. Exact resolved
versions are recorded in the workflow artifacts, not guaranteed by a version
range printed in a README.

| Environment | Development | Distributed application | Limits |
| --- | --- | --- | --- |
| Windows x64 hosted runner | Real Electron rendering and IPC | Unpacked executable; portable twice; MSI install, run and uninstall | No signing/SmartScreen, MSI upgrade, non-admin or interactive installer claim |
| Linux x64 Ubuntu hosted runner | Real Electron rendering and IPC | Unpacked executable | Xvfb and test-only no-sandbox flags; no Linux sandbox or AppImage/DEB/RPM claim |
| macOS 15 ARM64 hosted runner | Real Electron rendering, IPC and clipboard | ZIP twice; copy app from DMG, unmount, then run | Direct bundle executable; no Intel/universal, Finder, Developer ID, notarization or Gatekeeper claim |

The retrofit must pass init/doctor/update/clean and rebuild the original web app
without changing its source bytes or web scripts. Native distribution tests move
the source out of the original location and launch from unrelated directories.
macOS additionally checks close/activate window recreation and localStorage
across windows and process launches; `activate` is emitted by the test, not by a
physical Dock click.

## Existing-project adapters

| Adapter | Implementation | Native validation boundary |
| --- | --- | --- |
| `generic-static` | Static output server | The React/Vite path above, not every static framework |
| `next-standalone` | Packaged Node server | Conditional: Next.js 16.3.4 App Router on Linux, dynamic rendering and application-owned nonce CSP |
| `next-export` | Static export | Implemented; no real Next.js export consumer in this baseline |
| `nuxt-node-server` | Nuxt/Nitro server | Implemented; no real Nuxt native consumer in this baseline |
| `remix-node-server` | Remix server | Implemented; no real Remix native consumer in this baseline |
| `sveltekit-static` | SvelteKit static adapter | Implemented; no real SvelteKit native consumer in this baseline |
| `sveltekit-node` | SvelteKit Node adapter | Implemented; no real SvelteKit native consumer in this baseline |
| `generic-node-server` | Explicit custom Node server | Implemented; arbitrary user server behavior is not established by the fixtures |

The Next.js fixture checks hydration/clicks, CSS/public assets, GET query strings,
JSON POST, nonce changes, blocked inline handlers/parser scripts, redirects,
client-side Link navigation and IPC, followed by clean and the original web
build. Default inline scripts without an upstream nonce/hash policy remain
unsupported by the restrictive default CSP. Cookies/authentication, Server
Actions, image optimization, development-mode CSP, and Windows/macOS Next.js
are not covered. The private Node-fetch hop does not share Chromium's cookie
jar or proxy settings implicitly.

## Package managers

npm is the package manager in the completed native baseline above. pnpm build
approvals, Yarn's node-modules linker, and Bun trusted dependencies have
implementation and contract coverage. Do not extrapolate the npm native result
to those managers or every version. Any additional package-manager run must be
reported with its own command, resolved version and platform before expanding
this table.

### electron-builder dependency advisories

electron-builder 26.18.0, the newest release on 2026-12-14, still pulls
dependencies with published advisories and no upstream fix. Frontron replaces
only the affected majors, using each manager's narrowest syntax, and adds
nothing for a package that the project already overrides in any form.

| Package | Advisory | Why Frontron replaces it this way |
| --- | --- | --- |
| `minimatch` 9.x/10.x via `app-builder-lib`, `@electron/universal` | GHSA-g3hv-75wg-m249 (moderate, `>=7.0.0 <11.0.1`) | glob 7, `@electron/asar`, dir-compare and filelist in the same tree call minimatch 3.x/5.x and break on 11, so only `>=9 <12` moves to `^11.0.8` |
| `tar` 7.x via `app-builder-lib` | node-tar advisories of 2026-12-01/02, e.g. GHSA-mhqm-9wj8-w7r4 (high, symlink extraction escape); every 7.x is affected | The fix exists only in 8.x. `app-builder-lib` calls `create()`/`extract()` with a `file` option and awaits them, which tar 8 keeps, so `tar@7` moves to `^8.1.8` |
| `node-gyp` 12.x via `@electron/rebuild` | none itself | node-gyp 12 extracts Node headers through tar 7's stream API, which tar 8 removed; node-gyp 13 depends on tar `^8.0.2`, so `node-gyp@12` moves to `^13.2.0` |
| `semver` 7.7.x via `app-builder-lib` | GHSA-rfgr-cjwv-66j6 (moderate, published 2026-12-15, fixed in 7.8.6) | `app-builder-lib` pins `~7.7.3`, so a normal update cannot reach the fix. `semver@7` moves to `^7.8.6`; the 5.x and 6.x callers already resolve to fixed 5.7.3 and 6.3.2 |

| Manager | Written setting | Lockfile check |
| --- | --- | --- |
| npm 12.2.1 | `package.json` `overrides.electron-builder` keys `"minimatch@>=9 <12"`, `"tar@7"`, `"node-gyp@12"`, `"semver@7"` | audit: tar high gone, minimatch 3.x/5.x kept, only the glob exception below remains |
| pnpm 12.29.0 | `pnpm-workspace.yaml` `overrides` keys `"app-builder-lib>minimatch@>=9 <12"`, `"@electron/universal>minimatch@>=9 <12"`, `"app-builder-lib>tar@7"`, `"@electron/rebuild>node-gyp@12"`, `"app-builder-lib>semver@7"` | only tar 8.1.8 and node-gyp 13.2.0 resolve; `pnpm audit` shows only glob |
| Yarn 4.19.0 | `package.json` `resolutions` keys `app-builder-lib/minimatch`, `@electron/universal/minimatch`, `app-builder-lib/tar`, `@electron/rebuild/node-gyp`, `app-builder-lib/semver` | only tar 8.x and node-gyp 13.2.0 resolve; `yarn npm audit` shows only glob and deprecations |
| Bun 1.3.14 | Nothing | Not mitigated: Bun ignores nested and version-scoped overrides, and a top-level `minimatch` or `tar` override would reach unrelated callers. `frontron init`, `frontron doctor` and Bun starters say so |

The npm row was also packaged for real on Windows x64 with Node 26 on
2026-12-14: an npm retrofit with the three overrides built its NSIS, zip and
`tar.gz` targets through `frontron:build`, and the `tar.gz` written by tar 8
lists the same 77 entries in system `tar` and node-tar. Generated builds set
`build.npmRebuild: false`, so node-gyp only runs when a project turns native
rebuilds back on; node-gyp 13's programmatic API that `@electron/rebuild`
calls (`parseArgv`, `todo`, `commands`) was checked, not a native compile.
node-gyp 13 declares Node `^22.22.2 || ^24.15.0 || >=26`, narrower than
Frontron's `>=22.15.0`; npm only warns about that unless `engine-strict` is on.
pnpm 11.11.0 did not run under Node 26, so pnpm 12 was used for resolution.

`frontron doctor` reads the minimatch ranges that the installed
`app-builder-lib` and `@electron/universal` request and reports whether the
managed override still applies or has become redundant. A pnpm
`electron-builder>minimatch` override has no effect because pnpm only matches
direct dependencies.

### Audit exceptions

`node release.mjs verify` and every consumer smoke run judge `npm audit` with
[`scripts/audit-policy.mjs`](../scripts/audit-policy.mjs) instead of a bare
`--audit-level=moderate`. Any advisory at moderate or above fails unless
[`security/audit-exceptions.json`](../security/audit-exceptions.json) lists it
for that scope (`package` for Frontron's own dependency trees,
`generated-app` for starters and retrofits), with the reason, the
reachability analysis and an expiry date. An expired exception fails, and an
exception that is no longer reported is printed as `UNUSED` so it can be
removed.

| Advisory | Scope | Expires | Decision |
| --- | --- | --- | --- |
| GHSA-c6wh-w8c3-cv3g, glob ≤14.0.5 (moderate) | generated-app | 2027-01-31 | Accepted. glob 7.2.3 comes from `@electron/asar` 3.4.1 and electron-winstaller → temp → rimraf 2; the fix is only in glob 14.0.6+, whose promise API those callbacks cannot use. The bug needs an absolute `ignore` pattern with braces in `root`/`cwd`, and no caller in this tree passes `ignore` |

Frontron's own build toolchain had the css-what advisories of 2026-12-10
(GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff) through
unbuild → mkdist → cssnano → svgo. Both package manifests now override
`svgo` → `css-select ^7.0.0` and `css-what ^8.1.0`, so no exception is needed;
svgo 4.1.0 still matched selectors correctly with them.
The semver advisory GHSA-rfgr-cjwv-66j6 also reached both lockfiles through
mkdist and make-dir; those ranges accept 7.8.6, so a lockfile update was enough.

## Evidence

The completed baseline is commit
[`032c0193ec96b1af8a8ca79856f44f5a50c983b0`](https://github.com/andongmin94/frontron/commit/032c0193ec96b1af8a8ca79856f44f5a50c983b0),
verified on 2026-09-06:

| Workflow | Completed jobs | Evidence |
| --- | --- | --- |
| Verify, run 19 | Ubuntu and Windows | [Run](https://github.com/andongmin94/frontron/actions/runs/34016940061) |
| Native consumers, run 10 | Windows distributions and Linux Next.js | [Run](https://github.com/andongmin94/frontron/actions/runs/34016940062) |
| macOS consumers, run 2 | Apple Silicon package and native checks | [Run](https://github.com/andongmin94/frontron/actions/runs/34016940074) |

This is a fixed historical baseline, not a moving badge for a later commit.
The Actions run history for these links was later deleted, so they no longer
open. Scheduled runs and their recorded results now live in
[CI history](CI_HISTORY.md), which keeps job results in this repository even if
the Actions history or artifacts disappear.
For a new release, require all five jobs on the chosen candidate and check the
`main` push results after merging. A skipped job is not a passing native check.
Native artifacts retain command logs, renderer JSON and resolved lockfiles for
seven days; copy release evidence before expiry. Do not archive credentials or
Chromium profile storage.

Detailed test contracts and commands:

- [Recovery and basic validation](RECOVERY_AND_VALIDATION.md)
- [Windows distributions and Linux Next.js](NATIVE_CONSUMERS.md)
- [macOS Apple Silicon](MACOS_CONSUMERS.md)

Recovery refuses unexpected edits and unsafe links; it does not promise repair
of torn writes, power-loss durability, hostile concurrent filesystem replacement
or simultaneous recovery. Application authors still own their app's security,
signing, packaging choices and validation outside this matrix.
