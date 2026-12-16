# Results: merging stored content by value

2026-12-16, 42 runs: 14 conditions with v4-value, three runs each. Same machine, Node.js 26.13.0, Git 2.56.0 and npm 11.20.0 as `frontron-merge-run`. The three runs of every condition gave the same outcome, and every outcome matched the plan. v4-value is our prototype (99 lines added and 8 deleted in one file of Frontron commit 549f5a2); it is not part of Frontron. The edits were made by the run script or by npm.

| Condition | v4-merge (by line, earlier set) | v4-value (by value) |
| --- | --- | --- |
| no edit; compiler option; dependency added as one line; both edits | recovers, edits kept | recovers, edits kept |
| dependency added by `npm install` | conflict, refuses | recovers, edit kept |
| devDependency added by `npm install -D` | conflict, refuses | recovers, edit kept |
| list sorted as npm does, entry added | conflict, refuses | recovers, edit kept |
| line added directly above a line the tool changed | conflict, refuses | recovers, edit kept |
| version changed in a line the tool added | conflict, refuses | conflict, refuses |
| new script that calls a script the tool added | recovers; the called script is gone | recovers; the called script is gone |
| line added to a file the tool created | refuses | refuses |
| package.json half written, no edit | recovers | recovers |
| first run still alive | refuses | refuses |

After each recovery the next `init --yes` exited with 0 and the edits were still there. No edit was lost. After the same crash the journal held about 14 kB, against 11 kB with v4 and 67 kB with v4-merge, which also stores the content of the files it can never merge.

In our copy v4-value fails the same three of Frontron's 149 tests as v4-merge: two that the unchanged v4 fails too, and one that expects a half-written file to be refused.

Limits: as in `frontron-merge-run`. Merging by value needs a parser for each format; only JSON was tried. It rewrites the file with uniform indentation and cannot keep comments or duplicate keys.

In rows where recovery succeeded, `packageAfterEdit` was read after the second run, so it shows the recovered file and not the file as the edit or npm left it.
