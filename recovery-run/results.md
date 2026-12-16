# Results: what recovery does to edits made after a crash

Measured 2026-12-15 on one machine (Windows 11, build 10.0.26300, x64; Node.js 26.13.0; Git 2.56.0). 35 conditions, 3 runs each, 105 runs; the three runs of every condition gave the same outcome. Each run used a fresh copy of one small Vite project and the unmodified CLI built from the commit shown. Plan and deviations: `measurement-plan.md`. Per-run data: `results.json`. Every command with its output: `raw-log.txt`.

## The article's scenario and its parts

`init --yes` is killed after it wrote package.json and before it wrote tsconfig.json. The developer edits, then runs `init --yes` again.

| Version | Only package.json edited | Only tsconfig.json edited | Both edited | Rerun's exit code (both edited) |
| --- | --- | --- | --- | --- |
| v1 `8a35043` | lost | lost | both lost | 0 |
| v2 `05c968b` | lost | lost | both lost | 0 |
| v3 `a5c1841` | lost | kept | package.json lost, tsconfig.json kept | 0 |
| v4 `549f5a2` | kept, refuses | kept, recovers the rest | both kept, refuses; no file changed, journal kept | 1 |

All twelve outcomes match what the d677bb8 draft derived from the code.

## Other conditions

| Condition | v1 | v2 | v3 | v4 |
| --- | --- | --- | --- | --- |
| Crash, no edit | recovers, then runs init | same | same | recovers and stops; exit 1 |
| Killed after half of package.json was written, no edit | recovers, then runs init | same | same | refuses; nothing changed |
| First run still alive (paused) | refuses | **rolls it back and runs init** | refuses | refuses |

| v4, both files edited | Result |
| --- | --- |
| `update --yes --force`, `clean --yes --force` | refuses with the recovery conflict; nothing changed |
| `init --yes --dry-run`, `init` without `--yes` | reports the pending transaction; nothing changed |

| Git instead of the journal (project committed before the run; v4 used to make the crash) | Result |
| --- | --- |
| `git restore .`, both files edited | exits 0; both edits lost; the ten files that `init` had created and the journal stay |
| `git apply -R` with the whole planned change saved as a patch, both files edited | refuses; nothing changed |
| the same, **no edit at all** | refuses; nothing changed |

## What the draft did not have

1. **The loss is silent.** In v1 to v3 the rerun says it recovered an interrupted transaction, installs the layer and exits 0. Nothing in the output mentions the lost edit.
2. **The saved-patch advice is weaker than the draft says.** The draft prefers a reverse patch to a journal where the tool can use one. After a partial run, the reverse of the whole planned patch fails even when nobody edited anything, because some of its files were never written. It protects edits but does not undo the crash. Per-file patches or `--reject` were not tried.
3. **v4 reports its own torn write as a later change.** The message says package.json "changed after Frontron's write" although nobody had edited it: the fault script cut Frontron's own write in half. Refusing is the documented design; the wording may mislead.
4. **v4 exits 1 both after a successful recovery and after a refusal,** so a script cannot tell them apart.

"Recovers" for v4: in all three runs without an edit, the whole project matched the original file by file afterwards and the journal was gone. With only tsconfig.json edited, every other file matched and that edit stayed.

## Limits

- One machine, one operating system, one sample project, one edit per file, `init` only. This shows the behaviour exists, not how often developers meet it.
- A fault script, preloaded into Node.js, ended the process at an exact file operation. It is a process kill, not a power loss; the moment was chosen, not random.
- "First run still alive" used a paused process. What happens when that run continues was not tested.
- These commits were built from source. The journal is not in npm release 0.13.3.
- Dependencies came from each commit's own lockfile.

## Run it again

Clone the repository four times into `BUILDS/v1` to `BUILDS/v4` at the commits above. In each, run `npm ci --prefix frontron`, then `node scripts/tasks.mjs build` inside `frontron`. Then:

```
node run.mjs BUILDS WORK
```

`WORK` must be a new folder. The run overwrites `results.json` and `raw-log.txt`.

## Corrections

After the a824e93 draft used this file, its check found omissions, no wrong outcome. Added: what `git restore .` leaves behind, who cut the torn write, v4's exit codes, and what "recovers" was checked against. The data files are unchanged.
