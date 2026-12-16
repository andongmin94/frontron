# Results: stored intended content and a three-way merge

Final run 2026-12-16, 87 runs: 14 conditions with v4 and 15 with v4-merge, three runs each. Windows 11 (10.0.26300), Node.js 26.13.0, Git 2.56.0, npm 11.20.0. The three runs of every condition gave the same outcome. v4-merge is our prototype (`v4-merge.patch`, 51 lines added and 8 deleted in one file of Frontron commit 549f5a2); it is not part of Frontron.

"Recovers" means: the tool's changes are gone from package.json, the journal is gone, the command exits with 1 and asks for another run, as v4 does; that next `init --yes` then exits with 0. "Refuses" means: exit 1, no file changed, journal kept.

| Condition | v4 (hash) | v4-merge (content) |
| --- | --- | --- |
| no edit | recovers | recovers |
| dependency added by hand | refuses, edit kept | recovers, edit kept |
| compiler option in tsconfig.json | recovers, edit kept | recovers, edit kept |
| both of these | refuses, both kept | recovers, both kept |
| dependency added by `npm install` | refuses, edit kept | conflict, refuses, edit kept |
| devDependency added by `npm install -D` | refuses, edit kept | conflict, refuses, edit kept |
| list sorted by hand, as npm does | refuses, edit kept | conflict, refuses, edit kept |
| version changed in a line the tool added | refuses, edit kept | conflict, refuses, edit kept |
| line added directly above a line the tool changed | refuses, edit kept | conflict, refuses, edit kept |
| new script that calls a script the tool added | refuses, edit kept | recovers, edit kept; the script it calls is gone |
| line added to a file the tool created | refuses, edit kept | refuses, edit kept |
| package.json half written, no edit | refuses | recovers |
| the same, prefix check off | not run | conflict, refuses |
| first run still alive | refuses | refuses |

"By hand" in this table means a small text replacement made by `run.mjs`, as an editor would leave it; no person made the edits.

No edit was lost in either version. Every outcome matched the plan; the plan had left the half-write without the prefix check open.

- **What npm does.** `npm install left-pad` added one dependency and also sorted `devDependencies`: `@types/node`, which the tool had written last, moved to the front, behind it the tool's two Electron entries, then the project's own `typescript` and `vite` (`packageAfterEdit` in `results.json`).
- **Journal size.** After the same crash the journal held about 11 kB with v4 and about 67 kB with v4-merge (`journalBytes`).
- **Prefix check.** A file on disk that is a strict prefix of the intended content is taken for a write cut short and replaced by the original. A developer who had only cut off the end of the file, or emptied it, would be mistaken for that. Not run.
- **Frontron's own tests.** In our copies the unchanged v4 fails 2 of 149 tests (`doctor.spec.ts`, `yarnrc-yaml.spec.ts`) and so does v4-merge. v4-merge fails one more, which expects a half-written file to be refused; with the prefix check off it passes.

Limits: one tool, one sample project, one Windows machine, `init` only, one crash point. The edits were chosen to probe the merge, so they say nothing about how often it succeeds.
