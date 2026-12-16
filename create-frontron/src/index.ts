import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveTargetRoot, scaffoldProject } from './scaffold'

type CliArguments = {
  help: boolean
  targetDir?: string
}

type TemplatePackage = {
  name: string
  productName?: string
  trustedDependencies?: string[]
  overrides?: Record<string, unknown>
  resolutions?: Record<string, string>
  build?: {
    appId?: string
    productName?: string
  }
}

const defaultTargetDir = 'desktop-app'
const templateDirectoryName = 'template'

function parseArguments(args: string[]): CliArguments {
  let help = false
  let targetDir: string | undefined

  for (const argument of args) {
    if (argument === '--help' || argument === '-h') {
      help = true
      continue
    }

    if (argument.startsWith('-')) {
      throw new Error(`Unknown option: ${argument}`)
    }

    if (targetDir !== undefined) {
      throw new Error(`Unexpected positional argument: "${argument}"`)
    }

    targetDir = argument
  }

  return { help, targetDir }
}

function printHelp() {
  console.log(`Usage: create-frontron [project-name]

Scaffold the default Electron + React + Vite starter in a new directory.

Arguments:
  project-name  Target directory. Defaults to "${defaultTargetDir}".

Options:
  --help, -h    Print this help message.

Examples:
  npm create frontron@latest my-app
  npx create-frontron@latest my-app
`)
}

function templateDirRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
}

function formatTargetDir(targetDir: string | undefined) {
  if (targetDir === undefined) return undefined

  const trimmed = targetDir.trim()

  if (path.parse(trimmed).root === trimmed) {
    return trimmed
  }

  const withoutTrailingSeparators = trimmed.replace(/[\\/]+$/g, '')
  return withoutTrailingSeparators || trimmed
}

function isValidPackageName(projectName: string) {
  return /^(?:@[a-z\d\-*~][a-z\d\-*._~]*\/)?[a-z\d\-~][a-z\d\-._~]*$/.test(projectName)
}

function toValidPackageName(projectName: string) {
  return projectName
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/^[._]/, '')
    .replace(/[^a-z\d\-~]+/g, '-')
}

function toDefaultAppId(projectName: string) {
  const slug = toValidPackageName(projectName).replace(/^@/, '').replace(/\//g, '-')
  return `com.example.${slug || defaultTargetDir}`
}

type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'

function packageManagerFromUserAgent(userAgent: string | undefined): PackageManager {
  const name = userAgent?.split(' ')[0]?.split('/')[0]
  return name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : 'npm'
}

// 템플릿 package.json의 npm override가 electron-builder 하위의 취약한 minimatch·tar·semver와,
// tar 8과 맞물리는 node-gyp를 교체한다. pnpm·Yarn은 같은 범위를 각자의 문법으로 표현하고,
// 중첩·범위 override를 지원하지 않는 Bun에는 다른 소비자를 깨뜨리지 않도록 아무 override도 넣지 않는다.
// frontron/src/init/npm-builder-override.ts의 BUILDER_OVERRIDE_RULES와 같은 값을 유지해야 한다.
const BUILDER_OVERRIDE_RULES = [
  {
    npmKey: 'minimatch@>=9 <12',
    pnpmKeys: ['app-builder-lib>minimatch@>=9 <12', '@electron/universal>minimatch@>=9 <12'],
    yarnKeys: ['app-builder-lib/minimatch', '@electron/universal/minimatch'],
  },
  {
    npmKey: 'tar@7',
    pnpmKeys: ['app-builder-lib>tar@7'],
    yarnKeys: ['app-builder-lib/tar'],
  },
  {
    npmKey: 'node-gyp@12',
    pnpmKeys: ['@electron/rebuild>node-gyp@12'],
    yarnKeys: ['@electron/rebuild/node-gyp'],
  },
  {
    npmKey: 'semver@7',
    pnpmKeys: ['app-builder-lib>semver@7'],
    yarnKeys: ['app-builder-lib/semver'],
  },
] as const

type BuilderOverride = { version: string; pnpmKeys: readonly string[]; yarnKeys: readonly string[] }

function readTemplateBuilderOverrides(packageJson: TemplatePackage): BuilderOverride[] {
  const builder = packageJson.overrides?.['electron-builder']
  if (!builder || typeof builder !== 'object') return []

  return BUILDER_OVERRIDE_RULES.flatMap((rule) => {
    const version = (builder as Record<string, unknown>)[rule.npmKey]
    return typeof version === 'string' ? [{ ...rule, version }] : []
  })
}

// applyPackageManagerOverrides 함수는 npm 전용 overrides를 패키지 매니저별 형식으로 바꾼다.
function applyPackageManagerOverrides(
  packageJson: TemplatePackage,
  packageManager: PackageManager,
) {
  const builderOverrides = readTemplateBuilderOverrides(packageJson)
  if (packageManager === 'npm') return builderOverrides

  delete packageJson.overrides
  if (packageManager === 'yarn' && builderOverrides.length > 0) {
    packageJson.resolutions = Object.fromEntries(
      builderOverrides.flatMap(({ yarnKeys, version }) => yarnKeys.map((key) => [key, version])),
    )
  }
  return builderOverrides
}

function createPackageManagerFiles(
  packageManager: PackageManager,
  builderOverrides: readonly BuilderOverride[],
) {
  if (packageManager === 'pnpm') {
    const entries = builderOverrides.flatMap(({ pnpmKeys, version }) =>
      pnpmKeys.map((key) => `  "${key}": "${version}"\n`),
    )
    const overrides = entries.length > 0 ? `overrides:\n${entries.join('')}` : ''
    return new Map([
      [
        'pnpm-workspace.yaml',
        `allowBuilds:\n  electron: true\n  electron-winstaller: true\n${overrides}`,
      ],
    ])
  }
  if (packageManager === 'yarn') {
    return new Map([['.yarnrc.yml', 'nodeLinker: node-modules\n']])
  }

  return new Map<string, string>()
}

function printNextSteps(cwd: string, root: string, packageManager: string) {
  const relativeRoot = path.relative(cwd, root)

  console.log('\nDone. Now run:\n')
  console.log(`  cd ${relativeRoot.includes(' ') ? `"${relativeRoot}"` : relativeRoot}`)

  if (packageManager === 'yarn') {
    console.log('  yarn')
    console.log('  yarn app')
  } else {
    console.log(`  ${packageManager} install`)
    console.log(`  ${packageManager} run app`)
  }

  console.log()
}

// runCreateFrontron 함수는 입력 검증, 템플릿 메타데이터 치환, 실제 scaffold 순서만 조율한다.
export async function runCreateFrontron(args = process.argv.slice(2)) {
  const argv = parseArguments(args)

  if (argv.help) {
    printHelp()
    return
  }

  const cwd = process.cwd()
  const targetDir = formatTargetDir(argv.targetDir) || defaultTargetDir
  const root = resolveTargetRoot(cwd, targetDir)
  const templateDir = path.join(templateDirRoot(), templateDirectoryName)
  const templatePackagePath = path.join(templateDir, 'package.json')

  if (!fs.existsSync(templatePackagePath)) {
    throw new Error(`Template package was not found: ${templatePackagePath}`)
  }

  const packageJson = JSON.parse(fs.readFileSync(templatePackagePath, 'utf8')) as TemplatePackage
  const projectDisplayName = path.basename(root)
  const normalizedPackageName = toValidPackageName(projectDisplayName) || defaultTargetDir
  const projectPackageName = isValidPackageName(projectDisplayName)
    ? projectDisplayName
    : normalizedPackageName
  const packageManager = packageManagerFromUserAgent(process.env.npm_config_user_agent)

  // 표시 이름과 npm 패키지명은 규칙이 달라 각각 계산해 템플릿 placeholder에 넣는다.
  packageJson.name = projectPackageName

  if (packageJson.productName === '__CREATE_APP_NAME__') {
    packageJson.productName = projectDisplayName
  }

  if (packageJson.build?.productName === '__CREATE_APP_NAME__') {
    packageJson.build.productName = projectDisplayName
  }

  if (packageJson.build?.appId === '__CREATE_APP_ID__') {
    packageJson.build.appId = toDefaultAppId(projectPackageName)
  }

  if (packageManager === 'bun') {
    packageJson.trustedDependencies = ['electron', 'electron-winstaller']
  } else {
    delete packageJson.trustedDependencies
  }

  const builderOverrides = applyPackageManagerOverrides(packageJson, packageManager)

  console.log(`\nScaffolding project in ${root}...`)
  scaffoldProject(
    templateDir,
    root,
    packageJson,
    createPackageManagerFiles(packageManager, builderOverrides),
  )
  printNextSteps(cwd, root, packageManager)

  if (packageManager === 'bun' && builderOverrides.length > 0) {
    console.log(
      'Note: Bun cannot scope dependency overrides, so electron-builder keeps minimatch\n' +
        '(GHSA-g3hv-75wg-m249, moderate) and tar 7.x (node-tar advisories, high) versions.\n' +
        'npm, pnpm and Yarn starters replace them automatically. See docs/SUPPORT.md in\n' +
        'the Frontron repository.\n',
    )
  }
}
