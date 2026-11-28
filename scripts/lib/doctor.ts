import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { resolveAdapters, resolveCanonicalSkillsDir } from './adapters.ts'
import {
  buildDesiredFiles,
  buildDesiredLinks,
  readSyncState,
  resolveSymlinkTarget,
} from './linker.ts'
import { isRouterCatalogFresh } from './router-generator.ts'
import { compileRules } from './rules-compiler.ts'
import {
  buildDesiredSkillBundles,
  findNestedSkillManifests,
  isSkillBundleFresh,
} from './runtime-builder.ts'
import { scanSkills } from './skill-scanner.ts'
import type {
  AdapterResolveOptions,
  AgentConfigMeta,
  DiscoveredSkill,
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
  const canonicalSkillsDir = resolveCanonicalSkillsDir(options)
  const skillsEnabled = meta.skills.enabled !== false
  const compiledRules = compileRules(repoRoot, meta, adapters)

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

  const desiredFiles = buildDesiredFiles(compiledRules)
  let badRuleFiles = 0
  for (const file of desiredFiles) {
    let status: 'ok' | 'missing' | 'symlink' | 'stale' = 'ok'
    try {
      const stat = lstatSync(file.filePath)
      if (stat.isSymbolicLink()) {
        status = 'symlink'
      } else if (!stat.isFile()) {
        status = 'stale'
      } else if (readFileSync(file.filePath, 'utf-8') !== file.content) {
        status = 'stale'
      }
    } catch {
      status = 'missing'
    }

    if (status !== 'ok') {
      badRuleFiles += 1
      const detail =
        status === 'missing'
          ? 'file is missing'
          : status === 'symlink'
            ? 'expected a regular copied file, found a symlink'
            : 'file content differs from compiled rules'
      checks.push({
        id: `rule-file:${file.agentId}:${file.name}`,
        level: 'fail',
        message: `Managed rule file ${file.filePath} is out of sync (${detail}).`,
        hint: 'Run `pnpm sync` to write compiled rules.',
      })
    }
  }
  if (badRuleFiles === 0) {
    checks.push({
      id: 'rule-files:all',
      level: 'pass',
      message: `All ${desiredFiles.length} managed rule file(s) are up to date.`,
    })
  }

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

  let skillsForLinks: DiscoveredSkill[] = []

  if (skillsEnabled) {
    const scanResult = scanSkills(repoRoot, meta)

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
      const customCount = scanResult.skills.filter((s) => s.origin === 'custom').length
      const externalCount = scanResult.skills.filter((s) => s.origin === 'external').length
      const directCount = scanResult.skills.filter((s) => s.enabled && s.exposure === 'direct').length
      const routedCount = scanResult.skills.filter((s) => s.enabled && s.exposure === 'routed').length
      checks.push({
        id: 'skill-scan:ok',
        level: 'pass',
        message: `Validated ${scanResult.skills.length} skill(s) (custom: ${customCount}, external: ${externalCount}, direct: ${directCount}, routed: ${routedCount}).`,
      })
    }

    for (const skill of scanResult.skills) {
      if (skill.exposure === 'direct' && meta.router.routing[skill.name]) {
        checks.push({
          id: `router-unused:${skill.name}`,
          level: 'warn',
          message: `Skill "${skill.name}" uses exposure "direct" and is excluded from skill-router; remove its unused entry from meta.router.routing.`,
        })
      }
      if (
        meta.agents.includes('codex') &&
        skill.enabled &&
        skill.exposure === 'direct' &&
        skill.targetAgents.length > 0 &&
        !skill.targetAgents.includes('codex')
      ) {
        checks.push({
          id: `codex-shared-pool:${skill.name}`,
          level: 'warn',
          message: `Direct skill "${skill.name}" omits "codex" in overrides, but ~/.agents/skills/ is shared with Codex.`,
        })
      }
    }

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

      const { dirs: desiredDirs } = buildDesiredSkillBundles(
        repoRoot,
        canonicalSkillsDir,
        scanResult.skills,
        meta,
      )
      let staleBundles = 0
      for (const dir of desiredDirs) {
        if (!isSkillBundleFresh(dir)) {
          staleBundles += 1
          checks.push({
            id: `skill-bundle:${dir.name}`,
            level: 'fail',
            message: `Managed skill bundle ${dir.dirPath} is missing or out of date.`,
            hint: 'Run `pnpm sync` to copy L1/L2 skill bundles into ~/.agents/skills/.',
          })
        }
      }
      if (staleBundles === 0) {
        checks.push({
          id: 'skill-bundles:all',
          level: 'pass',
          message: `All ${desiredDirs.length} managed skill bundle(s) in ${canonicalSkillsDir} are up to date.`,
        })
      }

      for (const nested of findNestedSkillManifests(scanResult.skills)) {
        checks.push({
          id: `l2-nested-skill-md:${nested.skillName}:${nested.relPath}`,
          level: 'warn',
          message: `Routed L2 skill "${nested.skillName}" contains nested "${nested.relPath}"; Codex recursive discovery may scan it into L1.`,
          hint: 'Review or trim nested SKILL.md manifests inside routed L2 skills.',
        })
      }
    }

    skillsForLinks = scanResult.skills
  } else {
    checks.push({
      id: 'skills:disabled',
      level: 'pass',
      message: 'Skills sync is disabled (skills.enabled = false in meta.ts); managing rules only.',
    })

    const prevDirs = readSyncState(repoRoot).dirs
    let leftoverCount = 0
    for (const dirPath of Object.keys(prevDirs)) {
      try {
        lstatSync(dirPath)
        leftoverCount += 1
      } catch {
        // already removed
      }
    }
    if (leftoverCount > 0) {
      checks.push({
        id: 'skill-bundles:leftover',
        level: 'warn',
        message: `Found ${leftoverCount} leftover managed skill bundle(s) in ${canonicalSkillsDir} while skills.enabled = false.`,
        hint: 'Run `pnpm sync` to prune managed skill bundles from ~/.agents/skills/.',
      })
    }
  }

  const desiredLinks = buildDesiredLinks(adapters, skillsForLinks, {
    canonicalSkillsDir,
  })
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
  if (brokenLinks === 0 && (skillsEnabled || desiredLinks.length > 0)) {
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
