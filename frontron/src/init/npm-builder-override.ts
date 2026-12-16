// electron-builder 26 하위 트리에는 상위 수정판이 없는 보안 권고가 남아 있어, Frontron이 취약한
// 하위 의존성만 패키지 매니저별로 가장 좁은 문법으로 교체한다. 각 규칙의 근거는 다음과 같다.
//
// minimatch: 9.x·10.x는 GHSA-g3hv-75wg-m249(>=7.0.0 <11.0.1)에 해당한다. 같은 하위 트리의
//   glob·@electron/asar·dir-compare·filelist는 minimatch 3.x·5.x의 기본 export 함수를 호출하므로,
//   버전 범위가 없는 override로 11.x를 강제하면 이 패키지들이 깨진다.
// tar: app-builder-lib 26.18.0까지 tar ^7을 요청하고, tar 7.x 전체가 2026-12 공개된 권고
//   (GHSA-mhqm-9wj8-w7r4 등 high)에 해당한다. 수정판은 8.x뿐이다. app-builder-lib은 tar의
//   create·extract를 file 옵션과 promise로만 쓰므로 8.x API와 호환된다.
// node-gyp: @electron/rebuild 4.2.1이 요청하는 node-gyp 12.x는 tar 7의 스트림 API로 헤더를
//   푼다. tar만 8로 올리면 네이티브 모듈 재빌드가 깨지므로, tar ^8을 쓰는 node-gyp 13으로 함께 올린다.
// semver: app-builder-lib 26.18.0은 semver ~7.7.3으로 고정하는데, 7.x는 7.8.6부터 GHSA-rfgr-cjwv-66j6
//   (moderate, 범위 해석 ReDoS)이 수정됐다. 같은 7.x 안의 교체이며 5.x·6.x 소비자는 그대로 둔다.
//
// 키에 '.'이 들어가면 점 표기법 claim 경로가 깨지므로 범위는 점 없이 적는다.

export type BuilderOverridePackage = 'minimatch' | 'tar' | 'node-gyp' | 'semver'

export type BuilderOverrideRule = {
  packageName: BuilderOverridePackage
  // npm: `overrides.electron-builder` 아래의 키다. 버전 선택자로 취약 메이저만 교체한다.
  npmKey: string
  // pnpm: `a>b`는 직접 의존성에만 적용되므로 취약 버전을 직접 요청하는 부모를 지정한다.
  // 버전 선택자를 붙여 부모가 나중에 다른 메이저를 요청하면 override가 적용되지 않게 한다.
  pnpmKeys: readonly string[]
  // Yarn Berry: `parent/dependency` resolution은 해당 부모의 직접 의존성만 교체한다.
  yarnKeys: readonly string[]
}

export const BUILDER_OVERRIDE_RULES: readonly BuilderOverrideRule[] = [
  {
    packageName: 'minimatch',
    npmKey: 'minimatch@>=9 <12',
    pnpmKeys: ['app-builder-lib>minimatch@>=9 <12', '@electron/universal>minimatch@>=9 <12'],
    yarnKeys: ['app-builder-lib/minimatch', '@electron/universal/minimatch'],
  },
  {
    packageName: 'tar',
    npmKey: 'tar@7',
    pnpmKeys: ['app-builder-lib>tar@7'],
    yarnKeys: ['app-builder-lib/tar'],
  },
  {
    packageName: 'node-gyp',
    npmKey: 'node-gyp@12',
    pnpmKeys: ['@electron/rebuild>node-gyp@12'],
    yarnKeys: ['@electron/rebuild/node-gyp'],
  },
  {
    packageName: 'semver',
    npmKey: 'semver@7',
    pnpmKeys: ['app-builder-lib>semver@7'],
    yarnKeys: ['app-builder-lib/semver'],
  },
]

// 템플릿 package.json에서 읽은 패키지별 교체 버전이다. 템플릿에 없는 규칙은 적용하지 않는다.
export type BuilderOverrideVersions = Partial<Record<BuilderOverridePackage, string>>

export function npmBuilderOverridePath(rule: BuilderOverrideRule) {
  return `overrides.electron-builder.${rule.npmKey}`
}

export const NPM_BUILDER_OVERRIDE_PATHS = BUILDER_OVERRIDE_RULES.map(npmBuilderOverridePath)

export const PNPM_BUILDER_OVERRIDE_KEYS = BUILDER_OVERRIDE_RULES.flatMap((rule) => rule.pnpmKeys)

export const YARN_BUILDER_RESOLUTION_PATHS = BUILDER_OVERRIDE_RULES.flatMap((rule) =>
  rule.yarnKeys.map((key) => `resolutions.${key}`),
)

// isOverrideKeyFor 함수는 사용자가 이미 지정한 특정 패키지의 override 키인지 확인한다.
// npm(`tar`, `tar@범위`), pnpm(`부모>tar`), Yarn(`부모/tar`, `**/tar`) 형식을 모두 본다.
export function isOverrideKeyFor(packageName: BuilderOverridePackage, key: string) {
  // 범위(`>=10`)에도 `>`가 들어가므로 키를 나누지 않고, 시작이나 부모 구분자 바로 뒤에서
  // 패키지 이름이 끝나는(`@` 또는 끝) 경우만 찾는다. 패키지 이름은 정규식 특수문자가 없는 상수다.
  return new RegExp(`(^|[>/])${packageName}(@|$)`, 'u').test(key)
}

// 사용자가 이 패키지를 이미 어떤 형태로든 교체했다면 그 판단을 존중하고 규칙을 건너뛴다.
export function hasUserOverrideFor(packageName: BuilderOverridePackage, keys: readonly string[]) {
  return keys.some((key) => isOverrideKeyFor(packageName, key))
}

// 기존 minimatch 전용 이름은 doctor와 기존 manifest 호환을 위해 유지한다.
const MINIMATCH_RULE = BUILDER_OVERRIDE_RULES[0]!

export const NPM_BUILDER_MINIMATCH_OVERRIDE_KEY = MINIMATCH_RULE.npmKey

export const NPM_BUILDER_MINIMATCH_OVERRIDE_PATH = npmBuilderOverridePath(MINIMATCH_RULE)

export const PNPM_BUILDER_MINIMATCH_OVERRIDE_KEYS = MINIMATCH_RULE.pnpmKeys

export const YARN_BUILDER_MINIMATCH_RESOLUTION_KEYS = MINIMATCH_RULE.yarnKeys

export const YARN_BUILDER_MINIMATCH_RESOLUTION_PATHS = MINIMATCH_RULE.yarnKeys.map(
  (key) => `resolutions.${key}`,
)

// Bun 1.3은 중첩·범위 override를 무시하고 최상위 키만 지원한다. 최상위 minimatch 교체는
// minimatch 3.x·5.x 소비자를 깨뜨리므로 Bun에는 override를 추가하지 않고 이유를 알린다.
export const BUN_MINIMATCH_ADVISORY_WARNING =
  'Bun cannot scope dependency overrides, so electron-builder keeps minimatch 9.x/10.x ' +
  '(GHSA-g3hv-75wg-m249, moderate glob-pattern DoS) and tar 7.x (2026-12 node-tar advisories, ' +
  'high, archive extraction). Frontron adds no override for Bun because a top-level minimatch ' +
  'override breaks glob 7 and @electron/asar. See ' +
  'https://github.com/andongmin94/frontron/blob/main/docs/SUPPORT.md#electron-builder-dependency-advisories'

// electron-builder 하위에서 minimatch를 직접 요청하는 부모와 취약 범위의 상한(미포함)이다.
export const BUILDER_MINIMATCH_PARENTS = ['app-builder-lib', '@electron/universal'] as const
export const MINIMATCH_FIRST_PATCHED_VERSION = [11, 0, 1] as const

export function isMinimatchOverrideKey(key: string) {
  return isOverrideKeyFor('minimatch', key)
}
