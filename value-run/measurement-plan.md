# Measurement plan: does merging by value survive npm?

Written before the first run, 2026-12-16. It extends `frontron-merge-run` (87 runs), whose files are not changed. There, a line-based merge (`git merge-file`) conflicted after `npm install`. The question is whether the stored content or the way of merging was the limit. The author approved these runs.

**v4-value** is a second prototype: the v4-merge patch with two changes (`v4-value.patch` is the full difference from Frontron commit 549f5a2).

1. A `.json` file is parsed and merged key by key, in nested objects too. Lists and single values count as one value. A key that the developer and the undo change in different ways is a conflict. A file that does not parse is merged by line as before. The result is written with the indentation of the file on disk.
2. Intended content is stored only for files that existed before `init`; the others get a hash, as in v4, because recovery never merges them.

Same sample project, fault script, edits, harness and three runs per condition as `frontron-merge-run`.

| Id | Expected with v4-value | v4-merge had |
| --- | --- | --- |
| control, none, tsconfig, package, both | as v4-merge | finishes or recovers, edits kept |
| npm-install, npm-install-dev, sorted, next-line | recovers, edit kept | conflict, refuses |
| same-line | conflict, refuses | conflict, refuses |
| uses-tool | recovers, but the called script is gone | the same |
| generated | refuses | refuses |
| torn | recovers | recovers |
| live | refuses | refuses |

An offline calculation on recorded files suggested these outcomes for five of the edits (package, npm-install, npm-install-dev, next-line, same-line) before this plan was written, so for them the runs confirm a known expectation.
