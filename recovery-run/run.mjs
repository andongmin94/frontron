// node run.mjs BUILDS_DIR WORK_DIR  (BUILDS_DIR holds v1..v4, each a built clone)
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const builds = resolve(process.argv[2]), work = resolve(process.argv[3])
const COMMITS = { v1: '8a35043', v2: '05c968b', v3: 'a5c1841', v4: '549f5a2' }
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
const hasDependency = (dir) => /"left-pad"/.test(fs.readFileSync(join(dir, 'package.json'), 'utf8'))
const hasStrict = (dir) => /"strict": true/.test(fs.readFileSync(join(dir, 'tsconfig.json'), 'utf8'))
function edit(dir, which) {
  if (which === 'package' || which === 'both') {
    const f = join(dir, 'package.json'), t = fs.readFileSync(f, 'utf8')
    fs.writeFileSync(f, t.replace('"react": "^19.0.0"', '"left-pad": "1.3.0",\n    "react": "^19.0.0"'))
    if (!hasDependency(dir)) throw new Error('package edit failed')
  }
  if (which === 'tsconfig' || which === 'both') {
    const f = join(dir, 'tsconfig.json')
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('"strict": false', '"strict": true'))
    if (!hasStrict(dir)) throw new Error('tsconfig edit failed')
  }
}
function crash(id, v, dir, fault, marker) {
  const before = tree(dir)
  const r = cli(`${id} first`, v, dir, ['init', '--yes'], fault, marker)
  if (!fs.existsSync(marker)) throw new Error(`${id}: the fault did not fire: ${r.stdout}${r.stderr}`)
  const now = tree(dir)
  return { journal: fs.existsSync(join(dir, JOURNAL)), packageWritten: now['package.json'] !== before['package.json'],
    tsconfigUntouched: now['tsconfig.json'] === before['tsconfig.json'], original: before }
}
function record(scenario, v, run, dir, which, state, r, before) {
  const after = tree(dir)
  const row = { scenario, version: v, commit: COMMITS[v] ?? '', run, exit: r.status,
    packageEdit: ['package', 'both'].includes(which) ? (hasDependency(dir) ? 'kept' : 'LOST') : '-',
    tsconfigEdit: ['tsconfig', 'both'].includes(which) ? (hasStrict(dir) ? 'kept' : 'LOST') : '-',
    journalAfter: fs.existsSync(join(dir, JOURNAL)), filesChangedByRerun: Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]).length,
    packageIsOriginal: after['package.json'] === state.original['package.json'],
    crash: state.journal === undefined ? null : { journal: state.journal, packageWritten: state.packageWritten, tsconfigUntouched: state.tsconfigUntouched },
    message: ((r.stdout ?? '') + (r.stderr ?? '')).split('\n').filter((l) => /Recover|active|conflict|pending|error|failed/i.test(l)).slice(0, 2).join(' / ').replaceAll(work, 'WORK').slice(0, 330) }
  rows.push(row)
  console.log([scenario, v, run, 'exit', row.exit, 'pkg', row.packageEdit, 'ts', row.tsconfigEdit, 'journal', row.journalAfter, 'changed', row.filesChangedByRerun, 'orig', row.packageIsOriginal, '|', row.message].join(' '))
}
const git = (id, dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' })
  note(id, `git ${args.join(' ')}`, r)
  return r
}

for (let run = 1; run <= RUNS; run++) {
  for (const v of Object.keys(COMMITS)) {
    {
      const id = `control-${v}-${run}`, dir = project(id), original = tree(dir)
      const r = cli(id, v, dir, ['init', '--yes'])
      record('control', v, run, dir, '', { original }, r, original)
    }
    for (const which of ['none', 'package', 'tsconfig', 'both']) {
      const id = `${which}-${v}-${run}`, dir = project(id), state = crash(id, v, dir, 'after', join(work, id + '.marker'))
      edit(dir, which)
      const before = tree(dir)
      record(which, v, run, dir, which, state, cli(`${id} rerun`, v, dir, ['init', '--yes']), before)
    }
    {
      const id = `torn-${v}-${run}`, dir = project(id), state = crash(id, v, dir, 'torn', join(work, id + '.marker'))
      const before = tree(dir)
      record('torn', v, run, dir, '', state, cli(`${id} rerun`, v, dir, ['init', '--yes']), before)
    }
    {
      const id = `live-${v}-${run}`, dir = project(id), marker = join(work, id + '.marker'), original = tree(dir)
      const child = spawn(process.execPath, [...faultArgs, ...cliArgs(v, ['init', '--yes'])], { cwd: dir, stdio: 'ignore', env: env(dir, 'live', marker) })
      for (let i = 0; i < 300 && !fs.existsSync(marker); i++) await new Promise((f) => setTimeout(f, 50))
      if (!fs.existsSync(marker)) throw new Error(id + ': first run did not pause')
      const before = tree(dir)
      const r = cli(`${id} second run`, v, dir, ['init', '--yes'])
      if (child.exitCode !== null) throw new Error(id + ': first run ended early')
      record('live', v, run, dir, '', { original }, r, before)
      child.kill('SIGKILL')
      await new Promise((f) => child.on('exit', f))
    }
  }
  for (const [name, args] of [['force-update', ['update', '--yes', '--force']], ['force-clean', ['clean', '--yes', '--force']], ['dry-run', ['init', '--yes', '--dry-run']], ['no-yes', ['init']]]) {
    const id = `${name}-v4-${run}`, dir = project(id), state = crash(id, 'v4', dir, 'after', join(work, id + '.marker'))
    edit(dir, 'both')
    const before = tree(dir)
    record(name, 'v4', run, dir, 'both', state, cli(`${id} rerun`, 'v4', dir, args), before)
  }
  for (const [name, which] of [['git-restore', 'both'], ['git-reverse', 'both'], ['git-reverse-no-edit', 'none']]) {
    const id = `${name}-${run}`, dir = project(id)
    git(id, dir, 'init', '-q'); git(id, dir, 'add', '.'); git(id, dir, 'commit', '-qm', 'base')
    const patch = join(work, id + '.patch')
    if (name !== 'git-restore') {
      const full = project(id + '-planned')
      git(id, full, 'init', '-q'); git(id, full, 'add', '.'); git(id, full, 'commit', '-qm', 'base')
      cli(`${id} planned change`, 'v4', full, ['init', '--yes'])
      git(id, full, 'add', '-A')
      fs.writeFileSync(patch, git(id, full, 'diff', '--cached', '--binary').stdout)
    }
    const state = crash(id, 'v4', dir, 'after', join(work, id + '.marker'))
    edit(dir, which)
    const before = tree(dir)
    const r = name === 'git-restore' ? git(`${id} undo`, dir, 'restore', '.') : git(`${id} undo`, dir, 'apply', '-R', patch)
    record(name, 'git', run, dir, which, state, r, before)
  }
}
const version = (c, a) => spawnSync(c, a, { encoding: 'utf8' }).stdout.trim()
fs.writeFileSync(join(here, 'results.json'), JSON.stringify({ date: new Date().toISOString(), os: `${os.type()} ${os.release()} ${os.arch()}`,
  node: process.version, git: version('git', ['--version']),
  commits: Object.fromEntries(Object.keys(COMMITS).map((v) => [v, version('git', ['-C', join(builds, v), 'rev-parse', 'HEAD'])])),
  runsPerCondition: RUNS, rows }, null, 2) + '\n')
fs.writeFileSync(join(here, 'raw-log.txt'), log.join('\n').replaceAll(work, 'WORK').replaceAll(builds, 'BUILDS'))
