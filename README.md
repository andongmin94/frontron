# Crash recovery experiments

Scripts, prototype patches and raw records of three sets of runs. They ask what a tool must record before it changes a project, so that a later run can undo an interrupted one without losing the developer's edits.

This branch shares no history with `main`. **The prototypes here are experiments. They are not part of Frontron and not in any release.**

| Folder | What was run | Runs |
| --- | --- | --- |
| `recovery-run/` | `init` killed after it wrote `package.json`, in four states of Frontron, plus two ways back with Git | 105 |
| `merge-run/` | v4 against a prototype that stores the intended content and merges by line (`v4-merge.patch`) | 87 |
| `value-run/` | A prototype that merges JSON by value (`v4-value.patch`) | 42 |

`recovery-run/first-full-run/` (99 runs) and `merge-run/first-run/` (75 runs) are earlier sets that were replaced.

The four states are commits of this repository: v1 is `8a35043`, v2 `05c968b`, v3 `a5c1841`, v4 `549f5a2`. Both patches apply to `549f5a2`.

## Files in each folder

- `measurement-plan.md`: written before the first run; later additions are marked
- `run.mjs`, `fault.mjs`: the run script, and the script loaded into Node.js that stops `init`
- `results.json`, `raw-log.txt`: the record
- `results.md`: a summary of that record

## Reading the npm runs

- npm ran with `--package-lock-only`: it edited `package.json` and wrote `package-lock.json`, and installed nothing.
- Recovery does not cover `package-lock.json`. After v4-value recovered, that file still listed the packages that Frontron had added (`value-run/lockfile-check.md`). Run npm again after such a recovery.
- In `results.json`, `packageAfterEdit` was read after the second run. Where recovery succeeded it shows the recovered file, not the file that npm left.

## Running it again

Make one clone per state, named as the first line of `run.mjs` says, and check out its commit. For a prototype, apply the patch as well. In each clone run `npm ci --prefix frontron`, then `node scripts/tasks.mjs build` inside `frontron`. Then:

    node run.mjs BUILDS_DIR WORK_DIR

The runs used Windows 11, Node.js 26.13.0, Git 2.56.0 and, for the last two sets, npm 11.20.0. Other systems were not tried. `run.mjs` writes its results next to itself, so use a copy to keep the originals.

## Limits

One tool, one sample project, one machine, and edits chosen to probe recovery. The runs do not show how often such a crash or edit happens.

The scripts, prototypes and summaries were written by Claude Opus 5.5, a generative AI model.
