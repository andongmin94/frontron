# Measurement plan: what recovery does to edits made after a crash

Written before the first run. Subject: https://github.com/andongmin94/frontron, built from fresh clones; the user authorized running it.

| Name | Commit | Draft's statement (from reading the code) |
| --- | --- | --- |
| v1 | 8a35043 | loses both edits |
| v2 | 05c968b | loses both edits |
| v3 | a5c1841 | loses the package.json edit, keeps the tsconfig.json edit |
| v4 | 549f5a2 | refuses, keeps both edits and the journal |

## Method

The real CLI (`node index.js init --yes`) runs on a small Vite project. A preload script (`fault.mjs`) ends the process with SIGKILL at a chosen file operation; Frontron's source and build are not edited. The developer's edit is then applied to the files as the crash left them, and `init --yes` runs again in a new process. Every run starts from a fresh project. Each condition runs three times.

Edits: a new dependency in package.json; `strict: false` changed to `true` in tsconfig.json.

| Id | Crash | Edit | Contradicts the draft if |
| --- | --- | --- | --- |
| control | none | none | init does not finish (the set-up is wrong) |
| none | after the package.json write | none | recovery fails |
| package | same | package.json | v1-v3 keep it, or v4 loses it |
| tsconfig | same | tsconfig.json | v1-v2 keep it, or v3-v4 lose it |
| both | same | both (the article's scenario) | differs from the table above |
| torn | after half of the package.json bytes | none | v4 does not refuse |
| live | first run paused, still alive, after the package.json write | none | v2 refuses, or v1, v3 or v4 roll back |
| force, dry-run, no-yes | v4 only, as both; rerun with `--yes --force`, `--yes --dry-run`, or no flag | both | any file changes |
| git-restore | alternative: clean commit first, then as both; `git restore .` | both | an edit survives |
| git-reverse | alternative: planned change saved as a patch first, then as both; `git apply -R` | both | it changes a file |

The article discusses only init; `update` and `clean` crashes are out of scope. One machine, one sample project.

## Deviations, recorded after the first attempts

1. The first attempt stopped at once: the fault script called itself through `readFileSync`. Fixed in `fault.mjs`; Frontron was not touched, no result from that attempt is used.
2. The first full run (kept in `first-full-run/`) tested `init --yes --force`, but `init` has no `--force`, so it tested nothing. Replaced by `update --yes --force` and `clean --yes --force`.
3. `git apply -R` failed in that run, but the crash had also left tsconfig.json unwritten, so the edit was not shown to be the cause. Added `git-reverse-no-edit`, the same steps without an edit.

The whole set was then run again from the start; `results.json` and `raw-log.txt` hold that run.
