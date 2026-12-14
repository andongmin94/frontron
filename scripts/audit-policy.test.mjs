import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { evaluateAudit, loadAuditExceptions } from './audit-policy.mjs'

const GLOB_ID = 'GHSA-c6wh-w8c3-cv3g'
const TAR_ID = 'GHSA-mhqm-9wj8-w7r4'

const exception = {
  id: GLOB_ID,
  package: 'glob',
  scopes: ['generated-app'],
  expires: '2027-01-31',
  reason: 'No upstream fix that the old callers can load.',
  reachability: 'No caller passes the ignore option that the advisory needs.',
}

function via(name, id, severity) {
  return { name, severity, range: '<9', title: `${name} advisory`, url: `https://github.com/advisories/${id}` }
}

// npm audit --json의 vulnerabilities 형태를 흉내 낸다. 전이 경로는 via에 문자열로 들어간다.
function report(...advisories) {
  const vulnerabilities = { '@electron/asar': { severity: 'moderate', via: ['glob'] } }
  for (const advisory of advisories) {
    vulnerabilities[advisory.name] = { severity: advisory.severity, via: [advisory, advisory] }
  }
  return { vulnerabilities }
}

const today = new Date('2026-12-14T00:00:00Z')

test('accepts a listed advisory in its scope and blocks unlisted ones', () => {
  const result = evaluateAudit(report(via('glob', GLOB_ID, 'moderate'), via('tar', TAR_ID, 'high')), {
    scope: 'generated-app',
    exceptions: [exception],
    today,
  })

  assert.deepEqual(result.accepted.map(({ advisory }) => advisory.id), [GLOB_ID])
  assert.deepEqual(result.blocking.map((advisory) => advisory.id), [TAR_ID])
  assert.deepEqual(result.unused, [])
})

test('does not apply an exception outside its scope or to another package', () => {
  const otherScope = evaluateAudit(report(via('glob', GLOB_ID, 'moderate')), {
    scope: 'package',
    exceptions: [exception],
    today,
  })
  assert.equal(otherScope.blocking.length, 1)

  const otherPackage = evaluateAudit(report(via('minimatch', GLOB_ID, 'moderate')), {
    scope: 'generated-app',
    exceptions: [exception],
    today,
  })
  assert.equal(otherPackage.blocking.length, 1)
  assert.deepEqual(otherPackage.unused, [exception])
})

test('fails an expired exception and ignores advisories below moderate', () => {
  const result = evaluateAudit(report(via('glob', GLOB_ID, 'moderate'), via('tar', TAR_ID, 'low')), {
    scope: 'generated-app',
    exceptions: [exception],
    today: new Date('2027-02-01T00:00:00Z'),
  })

  assert.equal(result.expired.length, 1)
  assert.equal(result.accepted.length, 0)
  assert.equal(result.blocking.length, 0)
})

test('rejects exceptions without an id, scope, expiry or rationale', () => {
  const directory = mkdtempSync(join(tmpdir(), 'audit-policy-'))
  try {
    const file = join(directory, 'exceptions.json')
    for (const broken of [
      { ...exception, id: 'CVE-2026-0001' },
      { ...exception, scopes: ['everywhere'] },
      { ...exception, expires: 'soon' },
      { ...exception, reachability: 'n/a' },
    ]) {
      writeFileSync(file, JSON.stringify({ exceptions: [broken] }))
      assert.throws(() => loadAuditExceptions(file))
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the repository exception list is valid', () => {
  assert.ok(loadAuditExceptions().length >= 0)
})
