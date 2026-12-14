import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { type InitConfig, type PackageJson, ESBUILD_VERSION } from './shared'
import { loadCreateFrontronTemplate } from './runtime/create-frontron-template'
import { inspectToolDependencyDeclarations } from './dependency-compatibility'
import type { PackageJsonOwnershipClaim } from './manifest'
import {
  BUILDER_OVERRIDE_RULES,
  BUN_MINIMATCH_ADVISORY_WARNING,
  hasUserOverrideFor,
  NPM_BUILDER_OVERRIDE_PATHS,
  YARN_BUILDER_RESOLUTION_PATHS,
} from './npm-builder-override'
import {
  cloneJsonValue,
  deletePackageJsonPath,
  readPackageJsonPath,
  valuesEqual,
  writePackageJsonPath,
} from './package-json-path'

// 패키지 매니저별로 Frontron이 package.json에 추가할 수 있는 electron-builder 하위 교체 경로다.
const BUILDER_OVERRIDE_PATHS = [...NPM_BUILDER_OVERRIDE_PATHS, ...YARN_BUILDER_RESOLUTION_PATHS]

const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/

const ROOT_RUNTIME_DEPENDENCY_ADAPTERS = new Set(['generic-node-server', 'sveltekit-node'])
const BUN_TRUSTED_DEPENDENCIES = ['electron', 'electron-winstaller']

export function isValidAppVersion(value: unknown): value is string {
  return typeof value === 'string' && SEMVER_PATTERN.test(value)
}

function usesRootRuntimeDependencies(config: InitConfig) {
  return ROOT_RUNTIME_DEPENDENCY_ADAPTERS.has(config.adapter)
}

function ensureArray(value: unknown, label: string) {
  if (typeof value === 'undefined') return []

  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new Error(`${label} must be an array of strings to preserve existing packaging rules.`)
  }

  return [...value]
}

function ensureObject<T extends object>(value: unknown, label: string, fallback: T) {
  if (typeof value === 'undefined') return fallback

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as T
  }

  throw new Error(`${label} must be an object to preserve existing packaging rules.`)
}

function shouldUseFrontronTypescriptVersion(packageJson: PackageJson) {
  const declaredVersion =
    packageJson.dependencies?.typescript ?? packageJson.devDependencies?.typescript
  return typeof declaredVersion === 'undefined'
}

function inspectToolVersionCompatibility(config: InitConfig) {
  const template = config.templateDependencies ?? loadCreateFrontronTemplate().dependencies
  const warnings: string[] = []
  const blockers: string[] = []

  for (const inspection of inspectToolDependencyDeclarations(config.packageJson, template)) {
    const {
      packageName,
      declaration: declaredVersion,
      templateDeclaration: templateVersion,
      declaredMajor,
      templateMajor,
    } = inspection
    if (!declaredVersion || !templateVersion) continue

    if (declaredMajor === null || templateMajor === null) {
      warnings.push(
        `Could not verify ${packageName} version compatibility for "${declaredVersion}"; the existing declaration was preserved.`,
      )
      continue
    }

    if (packageName === 'typescript' && declaredMajor < 5) {
      blockers.push(
        `Existing typescript ${declaredVersion} is too old for the generated NodeNext Electron sources. Upgrade to TypeScript 5 or newer.`,
      )
      continue
    }

    if (declaredMajor < templateMajor) {
      warnings.push(
        `Existing ${packageName} ${declaredVersion} is older than the create-frontron template baseline ${templateVersion}; it was preserved.`,
      )
    }
  }

  return { warnings, blockers }
}

export type PackageJsonPatchChangeAction = 'add' | 'update'

export type PackageJsonPatchChange = {
  action: PackageJsonPatchChangeAction
  path: string
  value?: string
}

export type PackageJsonPatchPlan = {
  packageJson: PackageJson
  changes: PackageJsonPatchChange[]
  ownershipClaims: PackageJsonOwnershipClaim[]
  warnings: string[]
  blockers: string[]
}

function addRecordChanges(
  changes: PackageJsonPatchChange[],
  before: Record<string, string> | undefined,
  after: Record<string, string> | undefined,
  prefix: string,
) {
  for (const [name, value] of Object.entries(after ?? {})) {
    if (before?.[name] === value) continue

    changes.push({
      action: typeof before?.[name] === 'undefined' ? 'add' : 'update',
      path: `${prefix}.${name}`,
    })
  }
}

function addScalarChange(
  changes: PackageJsonPatchChange[],
  before: unknown,
  after: unknown,
  path: string,
) {
  if (typeof after === 'undefined' || before === after) return

  changes.push({
    action: typeof before === 'undefined' ? 'add' : 'update',
    path,
  })
}

function addArrayValueChanges(
  changes: PackageJsonPatchChange[],
  before: unknown,
  after: unknown,
  path: string,
) {
  const beforeValues = Array.isArray(before) ? before : []
  const afterValues = Array.isArray(after) ? after : []

  for (const value of afterValues) {
    if (typeof value === 'string' && !beforeValues.includes(value)) {
      changes.push({ action: 'add', path, value })
    }
  }
}

// build 하위 변경은 중첩 객체를 한 번 정규화한 뒤 기존 보고 순서대로 추가한다.
function addBuildPatchChanges(
  changes: PackageJsonPatchChange[],
  beforeValue: PackageJson['build'],
  afterValue: PackageJson['build'],
) {
  const before: NonNullable<PackageJson['build']> = beforeValue ?? {}
  const after: NonNullable<PackageJson['build']> = afterValue ?? {}
  const beforeDirectories = before.directories ?? {}
  const afterDirectories = after.directories ?? {}
  const beforeExtraMetadata = before.extraMetadata ?? {}
  const afterExtraMetadata = after.extraMetadata ?? {}

  addScalarChange(changes, before.icon, after.icon, 'build.icon')
  addScalarChange(changes, before.win?.icon, after.win?.icon, 'build.win.icon')
  addScalarChange(changes, before.appId, after.appId, 'build.appId')
  addScalarChange(changes, before.productName, after.productName, 'build.productName')
  addScalarChange(changes, before.npmRebuild, after.npmRebuild, 'build.npmRebuild')
  addArrayValueChanges(changes, before.files, after.files, 'build.files')
  addArrayValueChanges(changes, before.asarUnpack, after.asarUnpack, 'build.asarUnpack')
  addScalarChange(
    changes,
    beforeDirectories.output,
    afterDirectories.output,
    'build.directories.output',
  )
  addScalarChange(
    changes,
    beforeExtraMetadata.main,
    afterExtraMetadata.main,
    'build.extraMetadata.main',
  )
}

function createPackageJsonPatchChanges(before: PackageJson, after: PackageJson) {
  const changes: PackageJsonPatchChange[] = []

  addRecordChanges(changes, before.scripts, after.scripts, 'scripts')
  addRecordChanges(changes, before.dependencies, after.dependencies, 'dependencies')
  addRecordChanges(changes, before.devDependencies, after.devDependencies, 'devDependencies')
  addArrayValueChanges(
    changes,
    before.trustedDependencies,
    after.trustedDependencies,
    'trustedDependencies',
  )
  addScalarChange(changes, before.version, after.version, 'version')
  for (const path of BUILDER_OVERRIDE_PATHS) {
    addScalarChange(
      changes,
      readPackageJsonPath(before, path).value,
      readPackageJsonPath(after, path).value,
      path,
    )
  }
  addBuildPatchChanges(changes, before.build, after.build)

  return changes
}

function addOwnershipClaim(
  claims: PackageJsonOwnershipClaim[],
  before: PackageJson,
  after: PackageJson,
  path: string,
) {
  const beforeValue = readPackageJsonPath(before, path)
  const afterValue = readPackageJsonPath(after, path)

  if (!afterValue.exists || valuesEqual(beforeValue.value, afterValue.value)) return

  claims.push({
    path,
    action: 'set',
    value: cloneJsonValue(afterValue.value),
    previous: beforeValue.exists
      ? {
          state: 'value',
          value: cloneJsonValue(beforeValue.value),
        }
      : {
          state: 'missing',
        },
  })
}

function addArrayValueOwnershipClaims(
  claims: PackageJsonOwnershipClaim[],
  before: PackageJson,
  after: PackageJson,
  path: string,
) {
  const beforeValue = readPackageJsonPath(before, path)
  const afterValue = readPackageJsonPath(after, path)
  const beforeValues = Array.isArray(beforeValue.value) ? beforeValue.value : []
  const afterValues = Array.isArray(afterValue.value) ? afterValue.value : []

  for (const value of afterValues) {
    if (typeof value !== 'string' || beforeValues.includes(value)) continue

    claims.push({
      path,
      action: 'array-value',
      value,
      previous: beforeValue.exists
        ? {
            state: 'value',
            value: cloneJsonValue(beforeValue.value),
          }
        : {
            state: 'missing',
          },
    })
  }
}

function createPackageJsonOwnershipClaims(before: PackageJson, after: PackageJson) {
  const claims: PackageJsonOwnershipClaim[] = []

  for (const dependencyName of Object.keys(after.dependencies ?? {})) {
    addOwnershipClaim(claims, before, after, `dependencies.${dependencyName}`)
  }

  for (const dependencyName of Object.keys(after.devDependencies ?? {})) {
    addOwnershipClaim(claims, before, after, `devDependencies.${dependencyName}`)
  }

  for (const path of [
    'version',
    ...BUILDER_OVERRIDE_PATHS,
    'build.icon',
    'build.win.icon',
    'build.appId',
    'build.productName',
    'build.npmRebuild',
    'build.directories.output',
    'build.extraMetadata.main',
  ]) {
    addOwnershipClaim(claims, before, after, path)
  }

  addArrayValueOwnershipClaims(claims, before, after, 'trustedDependencies')
  addArrayValueOwnershipClaims(claims, before, after, 'build.files')
  addArrayValueOwnershipClaims(claims, before, after, 'build.asarUnpack')

  return claims
}

export function formatPackageJsonPatchChange(change: PackageJsonPatchChange) {
  const marker = change.action === 'add' ? '+' : '~'
  const value = change.value ? `: ${change.value}` : ''

  return `  ${marker} ${change.path}${value}`
}

function removeOwnedPackageJsonValues(
  packageJson: PackageJson,
  claims: PackageJsonOwnershipClaim[],
) {
  for (const claim of claims) {
    if (claim.action !== 'array-value') {
      deletePackageJsonPath(packageJson, claim.path)
      continue
    }

    const current = readPackageJsonPath(packageJson, claim.path)
    if (!Array.isArray(current.value)) continue
    const remaining = current.value.filter((value) => !valuesEqual(value, claim.value))

    if (remaining.length === 0 && claim.previous.state === 'missing') {
      deletePackageJsonPath(packageJson, claim.path)
    } else {
      writePackageJsonPath(packageJson, claim.path, remaining)
    }
  }
}

export function previewPackageJsonPatch(
  config: InitConfig,
  ownedClaims: PackageJsonOwnershipClaim[] = [],
): PackageJsonPatchPlan {
  const preview = cloneJsonValue(config.packageJson)
  removeOwnedPackageJsonValues(preview, ownedClaims)
  const ownershipBaseline = cloneJsonValue(preview)
  const previewConfig = { ...config, packageJson: preview }
  const compatibility = inspectToolVersionCompatibility(previewConfig)
  const blockers: string[] = [...compatibility.blockers]

  try {
    patchPackageJson(previewConfig)
  } catch (error) {
    blockers.push((error as Error).message)
  }

  const packageJson = blockers.length > 0 ? cloneJsonValue(config.packageJson) : preview

  return {
    packageJson,
    changes: createPackageJsonPatchChanges(config.packageJson, packageJson),
    ownershipClaims:
      blockers.length > 0 ? [] : createPackageJsonOwnershipClaims(ownershipBaseline, packageJson),
    warnings:
      config.packageManager === 'bun'
        ? [...compatibility.warnings, BUN_MINIMATCH_ADVISORY_WARNING]
        : compatibility.warnings,
    blockers,
  }
}

export function createDesktopScriptCommands(config: InitConfig) {
  const prepareRuntimePackageCommand = `node -e "const fs=require('node:fs');fs.mkdirSync('dist-electron',{recursive:true});fs.writeFileSync('dist-electron/package.json', JSON.stringify({type:'module'}, null, 2) + '\\n')"`

  return {
    [config.appScript]:
      `tsc -p tsconfig.electron.json && ${prepareRuntimePackageCommand} && ` +
      'node --no-deprecation dist-electron/serve.js --dev-app',
    [config.buildScript]:
      `${config.webBuildCommand} && tsc -p tsconfig.electron.json && ` +
      `${prepareRuntimePackageCommand} && ` +
      'node --no-deprecation dist-electron/serve.js --prepare-build && ' +
      'electron-builder --publish never',
  }
}

// Keep icon discovery separate from dependency and packaging changes.
function applyDefaultAppIcon(
  config: InitConfig,
  build: NonNullable<PackageJson['build']>,
  resourceDirectory: unknown,
) {
  if (typeof build.icon !== 'undefined') return

  const buildResources = resourceDirectory ?? 'build'
  if (typeof buildResources !== 'string') {
    throw new Error('build.directories.buildResources must be a string.')
  }

  // Preserve electron-builder's resource discovery and leave image conversion
  // to the installed builder rather than introducing an icon dependency.
  const iconNames = ['icon.ico', 'icon.icns', 'icon.png', 'icon.svg', 'icons', 'icon']
  const hasExistingIcon = [buildResources, '.'].some((directory) =>
    iconNames.some((name) => existsSync(join(config.cwd, directory, name))),
  )
  if (hasExistingIcon) return

  build.icon = `${config.desktopDir}/icon.png`
  const win = ensureObject<Record<string, unknown>>(build.win, 'build.win', {})
  if (typeof win.icon === 'undefined') win.icon = `${config.desktopDir}/icon.ico`
  build.win = win
}

// 패키지 버전은 electron-builder가 읽을 수 있는 SemVer로 정규화한다.
function normalizePackageVersion(packageJson: PackageJson) {
  if (typeof packageJson.version === 'undefined') {
    packageJson.version = '0.0.0'
    return
  }

  if (!isValidAppVersion(packageJson.version)) {
    throw new Error(
      `package.json version must be a valid SemVer value for Electron packaging: ${String(packageJson.version)}`,
    )
  }
}

// 기존 프로젝트의 의존성은 우선 보존하고, 빠진 Electron 도구만 개발 의존성으로 채운다.
function applyToolDependencies(
  packageJson: PackageJson,
  devDependencies: Record<string, string>,
  templateDependencies: InitConfig['templateDependencies'],
) {
  const template = templateDependencies ?? loadCreateFrontronTemplate().dependencies

  if (!packageJson.dependencies?.electron) {
    devDependencies.electron ??= template.electron
  }
  if (!packageJson.dependencies?.['electron-builder']) {
    devDependencies['electron-builder'] ??= template.electronBuilder
  }
  if (!packageJson.dependencies?.['@types/node']) {
    devDependencies['@types/node'] ??= template.nodeTypes
  }
  if (!packageJson.dependencies?.typescript && shouldUseFrontronTypescriptVersion(packageJson)) {
    devDependencies.typescript = template.typescript
  }
}

// npm 패키징 도구의 취약한 하위 의존성만 교체하고 사용자 override는 보존한다.
// 사용자가 어떤 패키지를 이미 어떤 형태로든 override했다면 그 패키지의 규칙만 건너뛴다.
function applyNpmBuilderOverride(config: InitConfig) {
  if (config.packageManager !== 'npm') return
  const template = config.templateDependencies ?? loadCreateFrontronTemplate().dependencies
  const versions = template.electronBuilderOverrides ?? {}

  const overrides = ensureObject<Record<string, unknown>>(
    config.packageJson.overrides,
    'overrides',
    {},
  )
  const builderOverride = overrides['electron-builder']
  if (
    typeof builderOverride !== 'undefined' &&
    (typeof builderOverride !== 'object' ||
      builderOverride === null ||
      Array.isArray(builderOverride))
  )
    return
  const builder = { ...(builderOverride as Record<string, unknown> | undefined) }
  const userKeys = [...Object.keys(overrides), ...Object.keys(builder)]
  let changed = false

  for (const rule of BUILDER_OVERRIDE_RULES) {
    const version = versions[rule.packageName]
    if (!version || hasUserOverrideFor(rule.packageName, userKeys)) continue
    builder[rule.npmKey] = version
    changed = true
  }
  if (!changed) return

  overrides['electron-builder'] = builder
  config.packageJson.overrides = overrides
}

// Yarn Berry는 package.json resolutions로 취약 버전을 요청하는 부모의 직접 의존성만 교체한다.
// 사용자가 어떤 패키지의 resolution을 이미 지정했다면 그 패키지의 규칙만 건너뛴다.
function applyYarnBuilderResolutions(config: InitConfig) {
  if (config.packageManager !== 'yarn') return
  const template = config.templateDependencies ?? loadCreateFrontronTemplate().dependencies
  const versions = template.electronBuilderOverrides ?? {}

  const resolutions = ensureObject<Record<string, unknown>>(
    config.packageJson.resolutions,
    'resolutions',
    {},
  )
  const userKeys = Object.keys(resolutions)
  let changed = false

  for (const rule of BUILDER_OVERRIDE_RULES) {
    const version = versions[rule.packageName]
    if (!version || hasUserOverrideFor(rule.packageName, userKeys)) continue
    for (const key of rule.yarnKeys) resolutions[key] = version
    changed = true
  }
  if (!changed) return

  config.packageJson.resolutions = resolutions
}
// Bun은 네이티브 설치 스크립트를 실행할 패키지를 명시적으로 신뢰 목록에 넣어야 한다.
function applyBunTrustedDependencies(packageJson: PackageJson) {
  const trustedDependencies = ensureArray(packageJson.trustedDependencies, 'trustedDependencies')

  for (const dependencyName of BUN_TRUSTED_DEPENDENCIES) {
    if (!trustedDependencies.includes(dependencyName)) trustedDependencies.push(dependencyName)
  }

  packageJson.trustedDependencies = trustedDependencies
}

// Remix 런타임에만 필요한 도구는 중복 선언 없이 보충한다.
function applyRemixDependencies(
  packageJson: PackageJson,
  dependencies: Record<string, string>,
  devDependencies: Record<string, string>,
) {
  if (!dependencies['@remix-run/serve'] && !devDependencies['@remix-run/serve']) {
    devDependencies['@remix-run/serve'] =
      packageJson.devDependencies?.['@remix-run/serve'] ??
      packageJson.dependencies?.['@remix-run/node'] ??
      packageJson.devDependencies?.['@remix-run/dev'] ??
      '^2.0.0'
  }

  // dependencies에 이미 esbuild가 있으면 devDependencies에 다시 만들지 않는다.
  if (!dependencies.esbuild && !devDependencies.esbuild) {
    devDependencies.esbuild = ESBUILD_VERSION
  }
}

// electron-builder가 가져갈 파일·asar·출력 경로를 한곳에서 구성한다.
function applyBuildPackaging(
  config: InitConfig,
  build: NonNullable<PackageJson['build']>,
  directories: { output?: string; buildResources?: string },
  extraMetadata: Record<string, unknown>,
  files: string[],
) {
  applyDefaultAppIcon(config, build, directories.buildResources)
  build.appId ??= config.appId
  build.productName ??= config.productName

  const packageRootRuntimeDependencies = usesRootRuntimeDependencies(config)
  if (!packageRootRuntimeDependencies) build.npmRebuild ??= false

  const filePatterns = ['dist-electron{,/**/*}', `${config.outDir}{,/**/*}`, 'package.json']
  if (!packageRootRuntimeDependencies) filePatterns.push('!node_modules{,/**/*}')
  filePatterns.push('public{,/**/*}')

  for (const pattern of filePatterns) {
    if (!files.includes(pattern)) files.push(pattern)
  }
  build.files = files

  if (config.runtimeStrategy === 'node-server') {
    const asarUnpack = ensureArray(build.asarUnpack, 'build.asarUnpack')
    const unpackPattern = `${config.outDir}{,/**/*}`
    if (!asarUnpack.includes(unpackPattern)) asarUnpack.push(unpackPattern)
    build.asarUnpack = asarUnpack
  }

  directories.output ??= 'release'
  build.directories = directories
  if (typeof extraMetadata.main === 'undefined' || config.allowExtraMetadataMainOverride) {
    extraMetadata.main = 'dist-electron/main.js'
  }
  build.extraMetadata = extraMetadata
}

// patchPackageJson 함수는 세부 정책을 조합만 하고, 각 정책의 분기는 전용 helper가 담당한다.
export function patchPackageJson(config: InitConfig) {
  const packageJson = config.packageJson
  const scripts = { ...(packageJson.scripts ?? {}) }
  const dependencies = { ...(packageJson.dependencies ?? {}) }
  const devDependencies = { ...(packageJson.devDependencies ?? {}) }
  const build = ensureObject<NonNullable<PackageJson['build']>>(packageJson.build, 'build', {})
  const directories = ensureObject<{ output?: string; buildResources?: string }>(
    build.directories,
    'build.directories',
    {},
  )
  const extraMetadata = ensureObject<Record<string, unknown>>(
    build.extraMetadata,
    'build.extraMetadata',
    {},
  )
  const files = ensureArray(build.files, 'build.files')

  normalizePackageVersion(packageJson)
  Object.assign(scripts, createDesktopScriptCommands(config))
  applyToolDependencies(packageJson, devDependencies, config.templateDependencies)
  applyNpmBuilderOverride(config)
  applyYarnBuilderResolutions(config)

  if (config.packageManager === 'bun') applyBunTrustedDependencies(packageJson)
  if (config.adapter === 'remix-node-server') {
    applyRemixDependencies(packageJson, dependencies, devDependencies)
  }

  applyBuildPackaging(config, build, directories, extraMetadata, files)

  packageJson.scripts = scripts
  if (Object.keys(dependencies).length > 0 || packageJson.dependencies) {
    packageJson.dependencies = dependencies
  }
  packageJson.devDependencies = devDependencies
  packageJson.build = build
}
