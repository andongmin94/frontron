# Measurement plan: can stored content undo a crash around an edit?

Written before the first run, 2026-12-16. It answers review finding E1 on the 3ca61ef draft. It extends `frontron-recovery-run` (105 runs), whose files are not changed. The user approved these runs.

## What is compared

- **v4**: Frontron commit 549f5a2, as before. Its journal holds the originals and a hash of each intended content.
- **v4-merge**: our prototype, not part of Frontron. It is v4 with one changed file (`v4-merge.patch`). The journal also stores the intended content. If a written file matches neither hash, recovery runs `git merge-file` with the intended content as base, the file on disk as one side and the original as the other. All merges are computed before any file changes; a conflict makes recovery refuse as v4 does. A file that the tool created is still deleted only if it is unchanged. If the file on disk is a strict prefix of the intended content, recovery takes it as the tool's own cut-off write and restores the original.
- **v4-merge without the prefix check**: the same build with that last rule switched off, for the half-write only.

## Method

Same sample project, crash point, fault script and three runs per condition as the earlier set. After a recovery, `init --yes` runs once more, to see whether the installation then finishes and the edit is still there. Each result also records whether `package.json` parses and whether any of the tool's changes are left in it.

## Conditions and what we expect

| Id | Edit after the crash | v4 | v4-merge |
| --- | --- | --- | --- |
| control | no crash | finishes | finishes |
| none | none | recovers | recovers |
| package | dependency added away from the tool's lines | refuses | recovers, edit kept |
| tsconfig | compiler option | recovers, kept | recovers, kept |
| both | both of the above | refuses | recovers, both kept |
| same-line | changes the version of `electron`, a line the tool added | refuses | conflict, refuses |
| next-line | new devDependency directly above a line the tool changed | refuses | conflict, refuses |
| sorted | new devDependency, list sorted as npm does | refuses | conflict, refuses |
| uses-tool | a new script that calls a script the tool added | refuses | recovers, but the script now calls something that is gone |
| generated | one line added to a file the tool created | refuses | refuses |
| torn | half of package.json written, no edit | refuses | recovers |
| torn-no-check | the same, without the prefix check | - | unknown: may conflict or write a broken file |
| live | first run paused, still alive | refuses | refuses |

A result against the v4-merge column is reported as such. Edits are chosen to probe the merge; they are not a sample of real edits, so no success rate is claimed.

## Added after the first full run

The first full run (75 runs, kept in `first-run/`) matched the table. Checking the `sorted` edit against a real npm (12.2.1; the runs use the 11.20.0 that ships with Node.js 26.13.0) showed that a plain `npm install left-pad` also puts `devDependencies` in order, not only the list it adds to. The hand-made `package` edit is therefore not what npm leaves behind. Two conditions were added, with npm making the edit: `npm-install` (a dependency) and `npm-install-dev` (a devDependency). Expected for both: v4 refuses; v4-merge conflicts and refuses, because npm moves lines that the tool added or changed. npm resolves only the lock file (`--package-lock-only`), so nothing is downloaded into the project.

The whole set was then run again from the start; `results.json` and `raw-log.txt` hold that run.
