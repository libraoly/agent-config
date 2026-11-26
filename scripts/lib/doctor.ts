import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { resolveAdapters } from './adapters.ts'
import { buildDesiredLinks, resolveSymlinkTarget } from './linker.ts'
import { isRouterCatalogFresh } from './router-generator.ts'
import { compileRules } from './rules-compiler.ts'
import { scanSkills } from './skill-scanner.ts'
import type {
  AdapterResolveOptions,
  AgentConfigMeta,
  DoctorCheck,
  DoctorReport,
} from './types.ts'

export function runDoctor(
  repoRoot: string,
  meta: AgentConfigMeta,
  options: AdapterResolveOptions = {},
): DoctorReport {
  const checks: DoctorCheck[] = []
  const adapters = resolveAdapters(meta.agents, options)
  const compiledRules = compileRules(repoRoot, meta, adapters, { dryRun: true })
  const scanResult = scanSkills(repoRoot, meta)

  // 1. Rules compilation & size budget checks
  for (const rule of compiledRules) {
    for (const err of rule.errors) {
      checks.push({
        id: `rule-budget:${rule.agentId}`,
        level: 'fail',
        message: err,
        hint: 'Reduce content in rules/common/ or rules/agents/.',
      })
    }
    for (const warn of rule.warnings) {
      checks.push({
        id: `rule-warn:${rule.agentId}`,
        level: 'warn',
        message: warn,
      })
    }
    if (rule.errors.length === 0 && rule.warnings.length === 0) {
      checks.push({
        id: `rule-compile:${rule.agentId}`,
        level: 'pass',
        message: `Compiled rule for ${rule.agentId} (${rule.bytes} bytes, ~${rule.approxTokens} tokens).`,
      })
    }
  }

  // 2. Shadow rule files check
  for (const adapter of adapters) {
    for (const shadowPath of adapter.shadowRulePaths) {
      if (existsSync(shadowPath)) {
        checks.push({
          id: `shadow-rule:${adapter.id}:${shadowPath}`,
          level: 'warn',
          message: `Found potential shadow/cumulative rule file at ${shadowPath} for ${adapter.displayName}.`,
          hint: 'Review or remove it if you do not want it merged with or overriding the managed global rule.',
        })
      }
    }
  }

  // 3. Skill scanning & frontmatter validation
  for (const err of scanResult.errors) {
    checks.push({
      id: 'skill-scan:error',
      level: 'fail',
      message: err,
    })
  }
  for (const warn of scanResult.warnings) {
    checks.push({
      id: 'skill-scan:warn',
      level: 'warn',
      message: warn,
    })
  }
  if (scanResult.errors.length === 0) {
    checks.push({
      id: 'skill-scan:ok',
      level: 'pass',
      message: `Validated ${scanResult.skills.length} skill(s) (custom: ${scanResult.skills.filter((s) => s.origin === 'custom').length}, external: ${scanResult.skills.filter((s) => s.origin === 'external').length}).`,
    })
  }

  // 4. skills-lock.json vs .agents/skills/ consistency
  const extDir = join(repoRoot, meta.skills.externalDir)
  const lockedNames = Object.keys(scanResult.lock.skills)
  for (const name of lockedNames) {
    const dir = join(extDir, name)
    if (!existsSync(dir)) {
      checks.push({
        id: `lock-missing:${name}`,
        level: 'fail',
        message: `Locked external skill "${name}" is missing from ${meta.skills.externalDir}/.`,
        hint: 'Run `pnpm ext:restore` (or `pnpm setup`) to restore locked skills.',
      })
    }
  }
  if (existsSync(extDir)) {
    const onDisk = readdirSync(extDir, { withFileTypes: true })
      .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.'))
      .map((e) => e.name)
    for (const dirName of onDisk) {
      if (!scanResult.lock.skills[dirName]) {
        checks.push({
          id: `lock-untracked:${dirName}`,
          level: 'warn',
          message: `External skill directory "${meta.skills.externalDir}/${dirName}" is not in skills-lock.json.`,
          hint: 'Install via `pnpm ext:add` so it is locked for cross-machine sync.',
        })
      }
    }
  }

  // 5. Router catalog freshness check
  if (scanResult.errors.length === 0) {
    if (isRouterCatalogFresh(repoRoot, scanResult.skills, meta)) {
      checks.push({
        id: 'router-catalog:fresh',
        level: 'pass',
        message: `${meta.router.catalogPath} is up to date.`,
      })
    } else {
      checks.push({
        id: 'router-catalog:stale',
        level: 'fail',
        message: `${meta.router.catalogPath} is missing or out of date.`,
        hint: 'Run `pnpm sync` to regenerate the routing catalog.',
      })
    }
  }

  // 6. Symlink integrity checks
  const desiredLinks = buildDesiredLinks(adapters, compiledRules, scanResult.skills)
  let brokenLinks = 0
  for (const link of desiredLinks) {
    const resolvedTarget = resolveSymlinkTarget(link.linkPath)
    const expectedTarget = resolve(link.targetPath)
    if (resolvedTarget !== expectedTarget) {
      brokenLinks += 1
      checks.push({
        id: `symlink:${link.agentId}:${link.name}`,
        level: 'fail',
        message: `Missing or mismatched symlink at ${link.linkPath} (expected -> ${expectedTarget}, actual -> ${resolvedTarget ?? 'not a symlink'}).`,
        hint: 'Run `pnpm sync` to repair managed symlinks.',
      })
    }
  }
  if (brokenLinks === 0) {
    checks.push({
      id: 'symlinks:all',
      level: 'pass',
      message: `All ${desiredLinks.length} managed symlink(s) are healthy.`,
    })
  }

  const passCount = checks.filter((c) => c.level === 'pass').length
  const warnCount = checks.filter((c) => c.level === 'warn').length
  const failCount = checks.filter((c) => c.level === 'fail').length

  return {
    checks,
    passCount,
    warnCount,
    failCount,
    ok: failCount === 0,
  }
}
