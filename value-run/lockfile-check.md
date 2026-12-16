# The lock file after recovery

Read on 2026-12-16 from the project folders that the recorded runs of v4-value left behind, after the recorded runs. No run was repeated. In each folder npm had edited `package.json` with `npm install --package-lock-only`, recovery had then run, and after it one more `init --yes`.

| Run | Written by npm before recovery | Tool packages that the lock file still requests | Same packages in `package.json` after recovery (from results.json) |
| --- | --- | --- | --- |
| npm-install, run 1 | yes: older than the files the next init wrote | @types/node, electron, electron-builder | none |
| npm-install, run 2 | yes: older than the files the next init wrote | @types/node, electron, electron-builder | none |
| npm-install, run 3 | yes: older than the files the next init wrote | @types/node, electron, electron-builder | none |
| npm-install-dev, run 1 | yes: older than the files the next init wrote | @types/node, electron, electron-builder | none |
| npm-install-dev, run 2 | yes: older than the files the next init wrote | @types/node, electron, electron-builder | none |
| npm-install-dev, run 3 | yes: older than the files the next init wrote | @types/node, electron, electron-builder | none |

Frontron's journal covers the files that the tool plans to create, change or delete, and their parent folders; `package-lock.json` is not among them. So recovery removed the tool's packages from `package.json` and left them in the lock file. npm only resolved the lock file in these runs; it installed nothing, and none of the project folders of the npm runs, here or in `merge-run`, has a `node_modules` folder.
