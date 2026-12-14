#!/usr/bin/env node
// npm audit 결과를 Frontron의 보안 권고 정책으로 판정한다.
//
// moderate 이상 권고는 모두 실패다. 다만 상위 패키지에 수정판이 없고 Frontron 사용 경로에서
// 닿지 않는다고 분석한 권고만 security/audit-exceptions.json에 근거·범위·만료일과 함께 적어
// 통과시킨다. 만료된 예외는 실패로 바뀌어 다시 검토하게 하고, 더 이상 나오지 않는 예외는
// 경고로 알려 목록에서 지우게 한다.
//
// 사용법: node scripts/audit-policy.mjs --scope <package|generated-app> [--cwd <dir>]
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const AUDIT_EXCEPTIONS_PATH = join(repoRoot, 'security', 'audit-exceptions.json')
export const AUDIT_SCOPES = ['package', 'generated-app']

const SEVERITY_RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 }
const BLOCKING_RANK = SEVERITY_RANK.moderate
const ADVISORY_ID = /GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}/u

export function loadAuditExceptions(path = AUDIT_EXCEPTIONS_PATH) {
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  const exceptions = parsed.exceptions
  if (!Array.isArray(exceptions)) throw new Error(`${path}: "exceptions" must be an array.`)

  for (const [index, entry] of exceptions.entries()) {
    const label = `${path}: exceptions[${index}]`
    if (!ADVISORY_ID.test(entry?.id ?? '')) throw new Error(`${label}.id must be a GHSA id.`)
    if (typeof entry.package !== 'string' || !entry.package) {
      throw new Error(`${label}.package is required.`)
    }
    if (!Array.isArray(entry.scopes) || entry.scopes.some((scope) => !AUDIT_SCOPES.includes(scope))) {
      throw new Error(`${label}.scopes must list ${AUDIT_SCOPES.join(' or ')}.`)
    }
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(entry.expires ?? '')) {
      throw new Error(`${label}.expires must be YYYY-MM-DD.`)
    }
    for (const field of ['reason', 'reachability']) {
      if (typeof entry[field] !== 'string' || entry[field].trim().length < 20) {
        throw new Error(`${label}.${field} must explain the decision.`)
      }
    }
  }

  return exceptions
}

// collectAdvisories 함수는 npm audit --json 보고서에서 실제 권고(via 객체)만 중복 없이 모은다.
// via가 문자열인 항목은 다른 패키지의 권고를 전달하는 경로이므로 따로 세지 않는다.
export function collectAdvisories(report) {
  const advisories = new Map()

  for (const vulnerability of Object.values(report?.vulnerabilities ?? {})) {
    for (const via of vulnerability.via ?? []) {
      if (typeof via !== 'object' || via === null) continue
      const id = String(via.url ?? '').match(ADVISORY_ID)?.[0] ?? String(via.source ?? via.title)
      const key = `${via.name}:${id}`
      if (advisories.has(key)) continue
      advisories.set(key, {
        id,
        package: via.name,
        severity: via.severity,
        range: via.range,
        title: via.title,
      })
    }
  }

  return [...advisories.values()]
}

// evaluateAudit 함수는 권고를 예외 목록과 대조해 막을 것·허용한 것·만료·미사용으로 나눈다.
export function evaluateAudit(report, { scope, exceptions, today = new Date() }) {
  if (!AUDIT_SCOPES.includes(scope)) throw new Error(`Unknown audit scope: ${scope}`)
  const day = today.toISOString().slice(0, 10)
  const scoped = exceptions.filter((entry) => entry.scopes.includes(scope))
  const used = new Set()
  const result = { blocking: [], accepted: [], expired: [], unused: [] }

  for (const advisory of collectAdvisories(report)) {
    if ((SEVERITY_RANK[advisory.severity] ?? SEVERITY_RANK.critical) < BLOCKING_RANK) continue
    const exception = scoped.find(
      (entry) => entry.id === advisory.id && entry.package === advisory.package,
    )

    if (!exception) {
      result.blocking.push(advisory)
      continue
    }
    used.add(exception)
    if (exception.expires < day) result.expired.push({ advisory, exception })
    else result.accepted.push({ advisory, exception })
  }

  result.unused = scoped.filter((entry) => !used.has(entry))
  return result
}

export function formatAuditResult(result, scope) {
  const lines = []
  const describe = (advisory) =>
    `${advisory.severity} ${advisory.package}@${advisory.range} ${advisory.id}: ${advisory.title}`

  for (const advisory of result.blocking) lines.push(`BLOCK   ${describe(advisory)}`)
  for (const { advisory, exception } of result.expired) {
    lines.push(`EXPIRED ${describe(advisory)} (exception expired ${exception.expires})`)
  }
  for (const { advisory, exception } of result.accepted) {
    lines.push(`ACCEPT  ${describe(advisory)} (until ${exception.expires})`)
  }
  for (const exception of result.unused) {
    lines.push(`UNUSED  ${exception.package} ${exception.id}: no longer reported; remove the exception`)
  }
  if (lines.length === 0) lines.push('no advisories at moderate or above')

  return lines.map((line) => `[audit-policy:${scope}] ${line}`).join('\n')
}

function npmInvocation(args) {
  if (process.platform !== 'win32') return { command: 'npm', args }
  // setup-node의 Windows 설치는 node.exe 옆에 npm을 둔다. 공백 경로가 cmd.exe를 거치지 않게 한다.
  const cli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  if (existsSync(cli)) return { command: process.execPath, args: [cli, ...args] }
  return { command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...args] }
}

export function runNpmAudit(cwd) {
  const invocation = npmInvocation(['audit', '--json'])
  const result = spawnSync(invocation.command, invocation.args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    shell: false,
    timeout: 240_000,
  })
  if (result.error) throw result.error

  // npm audit은 권고가 있으면 0이 아닌 코드로 끝나므로, 판정은 JSON 내용으로만 한다.
  let report
  try {
    report = JSON.parse(result.stdout)
  } catch {
    throw new Error(`npm audit did not return JSON (exit ${result.status}):\n${result.stderr}`)
  }
  if (report.error) throw new Error(`npm audit failed: ${JSON.stringify(report.error)}`)
  return report
}

function parseArguments(argv) {
  const options = { cwd: process.cwd(), scope: undefined }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1]
    if (argv[index] === '--scope') options.scope = value
    else if (argv[index] === '--cwd') options.cwd = resolve(value)
    else throw new Error(`Unknown argument: ${argv[index]}`)
    index += 1
  }
  if (!AUDIT_SCOPES.includes(options.scope)) {
    throw new Error(`--scope must be one of: ${AUDIT_SCOPES.join(', ')}`)
  }
  return options
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { cwd, scope } = parseArguments(process.argv.slice(2))
    const result = evaluateAudit(runNpmAudit(cwd), { scope, exceptions: loadAuditExceptions() })
    console.log(formatAuditResult(result, scope))
    process.exitCode = result.blocking.length + result.expired.length > 0 ? 1 : 0
  } catch (error) {
    console.error(`[audit-policy] ${error.message}`)
    process.exitCode = 1
  }
}
