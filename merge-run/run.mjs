// node run.mjs BUILDS_DIR WORK_DIR  (BUILDS_DIR holds v4 and v4-merge, each a built clone; v4-merge has v4-merge.patch applied)
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const builds = resolve(process.argv[2]), work = resolve(process.argv[3])
const COMMITS = { v4: '549f5a2', 'v4-merge': '549f5a2+patch' }
const RUNS = 3, JOURNAL = '.frontron-transaction-journal.json'
const sha = (d) => createHash('sha256').update(d).digest('hex').slice(0, 12)
const log = [], rows = []
fs.mkdirSync(work, { recursive: true })

function project(name) {
  const dir = join(work, name)
  fs.mkdirSync(join(dir, 'src'), { recursive: true })
  const put = (f, t) => fs.writeFileSync(join(dir, f), t)
  put('package.json', JSON.stringify({ name: 'sample-app', private: true, version: '1.0.0', type: 'module',
    scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^19.0.0' },
    devDependencies: { typescript: '^5.9.0', vite: '^7.0.0' } }, null, 2) + '\n')
  put('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext',
    moduleResolution: 'bundler', strict: false }, include: ['src'] }, null, 2) + '\n')
  put('vite.config.ts', "import { defineConfig } from 'vite'\n\nexport default defineConfig({})\n")
  put('index.html', '<!doctype html><div id="root"></div><script type="module" src="/src/main.ts"></script>\n')
  put('src/main.ts', "document.title = 'sample'\n")
  return dir
}
// Every file with its hash, so "nothing changed" is checked on the whole project.
function tree(dir, at = '') {
  return Object.assign({}, ...fs.readdirSync(join(dir, at), { withFileTypes: true }).filter((e) => e.name !== '.git')
    .map((e) => e.isDirectory() ? tree(dir, join(at, e.name)) : { [join(at, e.name)]: sha(fs.readFileSync(join(dir, at, e.name))) }))
}
const env = (dir, fault, marker) => ({ ...process.env, FAULT: fault, FAULT_FILE: join(dir, 'package.json'), FAULT_MARKER: marker })
const cliArgs = (v, args) => [join(builds, v, 'frontron', 'index.js'), ...args]
const faultArgs = ['--import', pathToFileURL(join(here, 'fault.mjs')).href]
function note(id, command, r) {
  log.push(`### ${id}\n$ ${command}\nexit=${r.status} signal=${r.signal}\n${(r.stdout ?? '') + (r.stderr ?? '')}`)
}
function cli(id, v, dir, args, fault, marker) {
  const r = spawnSync(process.execPath, [...(fault ? faultArgs : []), ...cliArgs(v, args)],
    { cwd: dir, encoding: 'utf8', timeout: 60000, input: '', env: fault ? env(dir, fault, marker) : process.env })
  note(id, `frontron(${v} ${COMMITS[v]}) ${args.join(' ')}${fault ? `  [fault: ${fault}]` : ''}`, r)
  return r
}
const read = (dir, f) => fs.readFileSync(join(dir, f), 'utf8')
const GENERATED = 'tsconfig.electron.json'
// Each edit: the file, the change, and how to see that it is still there.
const EDITS = {
  package: ['package.json', (t) => t.replace('"react": "^19.0.0"', '"left-pad": "1.3.0",\n    "react": "^19.0.0"'), /"left-pad"/],
  tsconfig: ['tsconfig.json', (t) => t.replace('"strict": false', '"strict": true'), /"strict": true/],
  'same-line': ['package.json', (t) => t.replace(/"electron": "[^"]+"/, '"electron": "42.0.0"'), /"electron": "42\.0\.0"/],
  'next-line': ['package.json', (t) => t.replace('    "vite": "^7.0.0"', '    "left-pad": "1.3.0",\n    "vite": "^7.0.0"'), /"left-pad"/],
  // What `npm install -D` leaves behind: the new entry, and the whole list in order.
  sorted: ['package.json', (t) => { const p = JSON.parse(t); p.devDependencies['left-pad'] = '1.3.0'
    p.devDependencies = Object.fromEntries(Object.entries(p.devDependencies).sort(([x], [y]) => x.localeCompare(y, 'en')))
    return JSON.stringify(p, null, 2) + '\n' }, /"left-pad"/],
  'uses-tool': ['package.json', (t) => t.replace('    "dev": "vite",', '    "release": "npm run frontron:build",\n    "dev": "vite",'), /"release"/],
  generated: [GENERATED, (t) => t + '// mine\n', /\/\/ mine/],
}
// The same edit made by npm itself, which rewrites the file. Only the lock file is resolved; nothing is installed.
const NPM = { 'npm-install': [], 'npm-install-dev': ['-D'] }
for (const name of Object.keys(NPM)) EDITS[name] = ['package.json', null, /"left-pad"/]
const npmCli = join(resolve(process.execPath, '..'), 'node_modules/npm/bin/npm-cli.js')
function npmInstall(dir, flags) {
  const args = ['install', ...flags, 'left-pad@1.3.0', '--save-exact', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund']
  const r = spawnSync(process.execPath, [npmCli, ...args], { cwd: dir, encoding: 'utf8' })
  note(dir.slice(work.length + 1) + ' edit', `npm ${args.join(' ')}`, r)
  if (r.status !== 0) throw new Error('npm failed: ' + r.stderr)
}
const editsOf = (which) => which === 'both' ? ['package', 'tsconfig'] : EDITS[which] ? [which] : []
const kept = (dir, name) => fs.existsSync(join(dir, EDITS[name][0])) && EDITS[name][2].test(read(dir, EDITS[name][0]))
function edit(dir, which) {
  for (const name of editsOf(which)) {
    const [file, change] = EDITS[name]
    if (NPM[name]) npmInstall(dir, NPM[name])
    else fs.writeFileSync(join(dir, file), change(read(dir, file)))
    if (!kept(dir, name)) throw new Error(`${name} edit failed`)
  }
}
function packageState(dir) {
  const text = read(dir, 'package.json')
  try { JSON.parse(text) } catch { return 'broken JSON' }
  return /electron|"build": \{/.test(text.replace('npm run frontron:build', '')) ? "has the tool's changes" : "no tool changes"
}
function crash(id, v, dir, fault, marker) {
  const before = tree(dir)
  const r = cli(`${id} first`, v, dir, ['init', '--yes'], fault, marker)
  if (!fs.existsSync(marker)) throw new Error(`${id}: the fault did not fire: ${r.stdout}${r.stderr}`)
  const now = tree(dir)
  return { journal: fs.existsSync(join(dir, JOURNAL)), packageWritten: now['package.json'] !== before['package.json'],
    tsconfigUntouched: now['tsconfig.json'] === before['tsconfig.json'], original: before }
}
function outcome(dir, which, r, before) {
  const after = tree(dir)
  return { exit: r.status, edits: Object.fromEntries(editsOf(which).map((n) => [n, kept(dir, n) ? 'kept' : 'LOST'])),
    journal: fs.existsSync(join(dir, JOURNAL)), packageJson: packageState(dir),
    filesChanged: Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]).length,
    message: ((r.stdout ?? '') + (r.stderr ?? '')).split('\n').filter((l) => /Recover|active|conflict|pending|error|failed/i.test(l)).slice(0, 2).join(' / ').replaceAll(work, 'WORK').slice(0, 330) }
}
function record(scenario, v, run, dir, which, r, before, journalBytes, again) {
  const row = { scenario, version: v, commit: COMMITS[v], run, journalBytes, rerun: outcome(dir, which, r, before) }
  if (NPM[scenario]) row.packageAfterEdit = read(dir, 'package.json')
  if (row.rerun.exit !== 0 && !row.rerun.journal) row.packageAfterRecovery = read(dir, 'package.json')
  if (again && !row.rerun.journal && row.rerun.exit !== 0) {
    const now = tree(dir)
    row.nextRun = outcome(dir, which, again(), now)
  }
  rows.push(row)
  console.log(scenario, v, run, JSON.stringify({ ...row, packageAfterRecovery: undefined, packageAfterEdit: undefined, message: undefined }))
}
const size = (dir) => fs.statSync(join(dir, JOURNAL)).size
for (let run = 1; run <= RUNS; run++) {
  for (const v of Object.keys(COMMITS)) {
    {
      const id = `control-${v}-${run}`, dir = project(id), before = tree(dir)
      record('control', v, run, dir, '', cli(id, v, dir, ['init', '--yes']), before, null)
    }
    for (const which of ['none', 'both', ...Object.keys(EDITS)]) {
      const id = `${which}-${v}-${run}`, dir = project(id), state = crash(id, v, dir, 'after', join(work, id + '.marker'))
      if (!state.journal || !state.packageWritten || !state.tsconfigUntouched) throw new Error(id + ': unexpected crash state')
      const bytes = size(dir)
      edit(dir, which)
      const before = tree(dir)
      record(which, v, run, dir, which, cli(`${id} rerun`, v, dir, ['init', '--yes']), before, bytes,
        () => cli(`${id} next run`, v, dir, ['init', '--yes']))
    }
    for (const name of v === 'v4' ? ['torn'] : ['torn', 'torn-no-check']) {
      const id = `${name}-${v}-${run}`, dir = project(id)
      crash(id, v, dir, 'torn', join(work, id + '.marker'))
      const bytes = size(dir), before = tree(dir)
      if (name === 'torn-no-check') process.env.PREFIX_CHECK = 'off'
      record(name, v, run, dir, '', cli(`${id} rerun`, v, dir, ['init', '--yes']), before, bytes,
        () => cli(`${id} next run`, v, dir, ['init', '--yes']))
      delete process.env.PREFIX_CHECK
    }
    {
      const id = `live-${v}-${run}`, dir = project(id), marker = join(work, id + '.marker')
      const child = spawn(process.execPath, [...faultArgs, ...cliArgs(v, ['init', '--yes'])], { cwd: dir, stdio: 'ignore', env: env(dir, 'live', marker) })
      for (let i = 0; i < 300 && !fs.existsSync(marker); i++) await new Promise((f) => setTimeout(f, 50))
      if (!fs.existsSync(marker)) throw new Error(id + ': first run did not pause')
      const before = tree(dir)
      const r = cli(`${id} second run`, v, dir, ['init', '--yes'])
      if (child.exitCode !== null) throw new Error(id + ': first run ended early')
      record('live', v, run, dir, '', r, before, size(dir))
      child.kill('SIGKILL')
      await new Promise((f) => child.on('exit', f))
    }
  }
}
const version = (c, a) => spawnSync(c, a, { encoding: 'utf8' }).stdout.trim()
fs.writeFileSync(join(here, 'results.json'), JSON.stringify({ date: new Date().toISOString(), os: `${os.type()} ${os.release()} ${os.arch()}`,
  node: process.version, git: version('git', ['--version']), npm: version(process.execPath, [npmCli, '--version']),
  commits: Object.fromEntries(Object.keys(COMMITS).map((v) => [v, version('git', ['-C', join(builds, v), 'rev-parse', 'HEAD'])])),
  runsPerCondition: RUNS, rows }, null, 2) + '\n')
fs.writeFileSync(join(here, 'raw-log.txt'), log.join('\n').replaceAll(work, 'WORK').replaceAll(builds, 'BUILDS'))
