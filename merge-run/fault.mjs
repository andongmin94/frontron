// Preloaded with --import. Ends or pauses the process at one file operation; Frontron itself is unchanged.
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { basename, resolve } from 'node:path'

const mode = process.env.FAULT // after | torn | live
const target = resolve(process.env.FAULT_FILE)
const marker = process.env.FAULT_MARKER
const original = fs.readFileSync(target)
const real = { ...fs }
const isTarget = (path) => typeof path === 'string' && resolve(path) === target
const paths = new Map()
let inspecting = false // readFileSync itself calls openSync and closeSync

function stop(where) {
  real.writeFileSync(marker, JSON.stringify({ mode, where, file: basename(target), pid: process.pid }))
  if (mode === 'live') for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
  process.kill(process.pid, 'SIGKILL')
  for (;;);
}
fs.openSync = (path, ...rest) => {
  const fd = real.openSync(path, ...rest)
  paths.set(fd, path)
  return fd
}
fs.writeSync = (fd, data, offset, length, position) => {
  if (mode === 'torn' && isTarget(paths.get(fd))) {
    real.writeSync(fd, data, offset ?? 0, Math.floor((length ?? data.length) / 2), position)
    stop('writeSync, half')
  }
  return real.writeSync(fd, data, offset, length, position)
}
fs.closeSync = (fd) => {
  const path = paths.get(fd)
  paths.delete(fd)
  real.closeSync(fd)
  if (inspecting || mode === 'torn' || !isTarget(path)) return
  inspecting = true
  const changed = !real.readFileSync(target).equals(original)
  inspecting = false
  if (changed) stop('closeSync')
}
fs.writeFileSync = (path, data, options) => {
  if (isTarget(path)) {
    const bytes = Buffer.from(data)
    if (mode === 'torn') {
      real.writeFileSync(path, bytes.subarray(0, Math.floor(bytes.length / 2)), options)
      stop('writeFileSync, half')
    }
    real.writeFileSync(path, data, options)
    stop('writeFileSync')
  }
  return real.writeFileSync(path, data, options)
}
syncBuiltinESMExports()
