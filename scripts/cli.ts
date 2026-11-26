import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { meta } from '../meta.ts'
import { resolveAdapters } from './lib/adapters.ts'
import { runDoctor } from './lib/doctor.ts'
import {
  runExtAdd,
  runExtCheck,
  runExtRemove,
  runExtRestore,
  runExtUpdate,
} from './lib/external-skills.ts'
import {
  applyLinks,
  buildDesiredLinks,
  readSyncState,
  resolveSymlinkTarget,
  unlinkManaged,
} from './lib/linker.ts'
import { syncRouterCatalog } from './lib/router-generator.ts'
import { compileRules } from './lib/rules-compiler.ts'
import { scanSkills } from './lib/skill-scanner.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '..')
const SKILL_NAME_RE = /^[a-z0-9][a-z0-9._-]*$/

function printHelp(): void {
  console.log(`agent-config CLI

Usage:
  pnpm setup [--dry-run] [--force] [--frozen-lockfile]   Restore external skills, sync rules/skills, and run doctor
  pnpm sync [--dry-run]                                  Compile rules, regenerate router catalog, and sync symlinks
  pnpm status                                            Show enabled agents, rules budget, skills, and link state
  pnpm check (or pnpm run doctor)                        Validate symlinks, rule budgets, lockfile, and router freshness
  pnpm new-skill <name>                                  Scaffold a new custom skill under skills/<name>/SKILL.md
  pnpm unlink [--dry-run]                                Safely remove all symlinks managed by this repository
  pnpm ext:find [query]                                  Search community skills via skills.sh
  pnpm ext:add <source> [skills options...]              Install external skill(s) into .agents/skills + sync
  pnpm ext:remove <names...> [skills options...]         Remove external skill(s) + sync
  pnpm ext:restore [--frozen-lockfile] [--force]         Restore external skills from skills-lock.json & meta.ts
  pnpm ext:check                                         Check external skill updates
  pnpm ext:update [skills...]                            Update external skills + sync
`)
}

function runSync(options: { dryRun: boolean }): number {
  const adapters = resolveAdapters(meta.agents)
  const compiledRules = compileRules(REPO_ROOT, meta, adapters, options)

  const ruleErrors: string[] = []
  for (const rule of compiledRules) {
    for (const warn of rule.warnings) console.warn(`[warn] ${warn}`)
    for (const err of rule.errors) {
      console.error(`[error] ${err}`)
      ruleErrors.push(err)
    }
  }
  if (ruleErrors.length > 0) {
    return 1
  }

  const scan = scanSkills(REPO_ROOT, meta)
  for (const warn of scan.warnings) console.warn(`[warn] ${warn}`)
  for (const err of scan.errors) console.error(`[error] ${err}`)
  if (scan.errors.length > 0) {
    return 1
  }

  const catalogResult = syncRouterCatalog(REPO_ROOT, scan.skills, meta, options)
  if (catalogResult.changed) {
    console.log(
      `${options.dryRun ? '[dry-run] Would update' : '[ok] Updated'} ${meta.router.catalogPath}`,
    )
  }

  const desiredLinks = buildDesiredLinks(adapters, compiledRules, scan.skills)
  const linkResult = applyLinks(REPO_ROOT, desiredLinks, options)

  const counts = {
    created: 0,
    updated: 0,
    unchanged: 0,
    'backed-up-and-linked': 0,
    pruned: 0,
  }
  for (const action of linkResult.actions) {
    counts[action.action] += 1
    if (action.action === 'backed-up-and-linked') {
      console.log(
        `${options.dryRun ? '[dry-run] Would backup' : '[backup]'} ${action.linkPath} -> ${action.backupPath}`,
      )
    } else if (action.action !== 'unchanged') {
      console.log(
        `${options.dryRun ? `[dry-run] ${action.action}` : `[${action.action}]`} ${action.linkPath} -> ${action.targetPath}`,
      )
    }
  }

  console.log(
    `${options.dryRun ? '[dry-run] Summary:' : '[sync] Done:'} created=${counts.created}, updated=${counts.updated}, backed_up=${counts['backed-up-and-linked']}, pruned=${counts.pruned}, unchanged=${counts.unchanged}`,
  )
  return 0
}

function runStatus(): number {
  const adapters = resolveAdapters(meta.agents)
  const compiledRules = compileRules(REPO_ROOT, meta, adapters, { dryRun: true })
  const scan = scanSkills(REPO_ROOT, meta)
  const state = readSyncState(REPO_ROOT)

  console.log('=== Enabled Agents ===')
  for (const adapter of adapters) {
    const rule = compiledRules.find((r) => r.agentId === adapter.id)
    const ruleStatus = adapter.rulePath
      ? `${adapter.rulePath} (${rule?.bytes ?? 0} bytes${adapter.maxRuleBytes ? ` / ${adapter.maxRuleBytes}` : ''})`
      : '(no global rule file)'
    console.log(`- ${adapter.displayName} (${adapter.id})`)
    console.log(`    rule:   ${ruleStatus}`)
    console.log(`    skills: ${adapter.skillsDir}`)
  }

  console.log('\n=== Skills ===')
  for (const skill of scan.skills) {
    const src =
      skill.origin === 'custom'
        ? 'custom'
        : `external (${skill.lockEntry?.source ?? 'untracked'})`
    const status = skill.enabled ? `-> ${skill.targetAgents.join(', ')}` : 'disabled'
    console.log(`- ${skill.name} [${src}] ${status}`)
  }

  const desiredLinks = buildDesiredLinks(adapters, compiledRules, scan.skills)
  let linkedCount = 0
  for (const link of desiredLinks) {
    if (resolveSymlinkTarget(link.linkPath) === resolve(link.targetPath)) {
      linkedCount += 1
    }
  }
  console.log(
    `\n=== Symlinks ===\nActive desired links: ${linkedCount}/${desiredLinks.length} (managed in state: ${Object.keys(state.links).length})`,
  )
  return 0
}

function runDoctorCmd(): number {
  const report = runDoctor(REPO_ROOT, meta)
  for (const check of report.checks) {
    const tag =
      check.level === 'pass' ? '[PASS]' : check.level === 'warn' ? '[WARN]' : '[FAIL]'
    console.log(`${tag} ${check.message}`)
    if (check.hint) {
      console.log(`       hint: ${check.hint}`)
    }
  }
  console.log(
    `\nDoctor summary: ${report.passCount} pass, ${report.warnCount} warn, ${report.failCount} fail`,
  )
  return report.ok ? 0 : 1
}

function runNewSkill(name: string | undefined): number {
  if (!name || name.startsWith('-')) {
    console.error('Usage: pnpm new-skill <skill-name>')
    return 1
  }
  if (!SKILL_NAME_RE.test(name)) {
    console.error(
      `Invalid skill name "${name}". Must match ${SKILL_NAME_RE.source} (lowercase letters, digits, ., _, -).`,
    )
    return 1
  }

  const skillDir = join(REPO_ROOT, meta.skills.customDir, name)
  const skillFile = join(skillDir, 'SKILL.md')
  if (existsSync(skillDir)) {
    console.error(`Skill "${name}" already exists at ${skillDir}.`)
    return 1
  }

  mkdirSync(skillDir, { recursive: true })
  const title = name
    .split(/[-_.]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ')

  const template = `---
name: ${name}
description: >-
  Describe what ${name} does and exactly when an agent should activate it.
---

# ${title}

## When to Use

- ...

## Workflow

1. ...
2. ...

## Verification

- ...
`
  writeFileSync(skillFile, template, 'utf-8')
  console.log(`[ok] Created ${skillFile}`)
  console.log('Next steps:')
  console.log(`  1. Edit skills/${name}/SKILL.md`)
  console.log(`  2. (Optional) Add category/triggers in meta.ts under router.routing['${name}']`)
  console.log('  3. Run `pnpm sync` to update skill-router catalog and global symlinks')
  return 0
}

function runUnlinkCmd(dryRun: boolean): number {
  const result = unlinkManaged(REPO_ROOT, { dryRun })
  const pruned = result.actions.filter((a) => a.action === 'pruned')
  for (const action of pruned) {
    console.log(
      `${dryRun ? '[dry-run] Would unlink' : '[unlinked]'} ${action.linkPath}`,
    )
  }
  console.log(
    `${dryRun ? '[dry-run] Would remove' : '[unlink] Removed'} ${pruned.length} managed symlink(s).`,
  )
  return 0
}

function main(): number {
  const args = process.argv.slice(2)
  const cmd = args[0]

  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp()
    return 0
  }

  const rest = args.slice(1)
  const dryRun = rest.includes('--dry-run')
  const force = rest.includes('--force')
  const frozenLockfile = rest.includes('--frozen-lockfile')

  switch (cmd) {
    case 'sync':
      return runSync({ dryRun })

    case 'setup': {
      if (!dryRun) {
        const res = runExtRestore(REPO_ROOT, meta, { frozenLockfile, force })
        console.log(
          `[restore] Locked: ${res.restoredFromLock}, added from meta.ts: ${res.installedFromMeta}`,
        )
      } else {
        console.log('[dry-run] Skipping network external restore; previewing sync...')
      }
      const syncCode = runSync({ dryRun })
      if (syncCode !== 0) return syncCode
      if (dryRun) return 0
      return runDoctorCmd()
    }

    case 'status':
      return runStatus()

    case 'doctor':
      return runDoctorCmd()

    case 'new-skill':
      return runNewSkill(rest[0])

    case 'unlink':
      return runUnlinkCmd(dryRun)

    case 'ext': {
      const sub = rest[0]
      const subArgs = rest.slice(1)
      switch (sub) {
        case 'add':
          runExtAdd(REPO_ROOT, subArgs)
          return runSync({ dryRun: false })
        case 'remove':
          runExtRemove(REPO_ROOT, subArgs)
          return runSync({ dryRun: false })
        case 'restore': {
          const res = runExtRestore(REPO_ROOT, meta, {
            frozenLockfile: subArgs.includes('--frozen-lockfile'),
            force: subArgs.includes('--force'),
          })
          console.log(
            `[restore] Locked: ${res.restoredFromLock}, added from meta.ts: ${res.installedFromMeta}`,
          )
          return runSync({ dryRun: false })
        }
        case 'check':
          runExtCheck(REPO_ROOT, subArgs)
          return 0
        case 'update':
          runExtUpdate(REPO_ROOT, subArgs)
          return runSync({ dryRun: false })
        default:
          console.error(`Unknown ext subcommand "${sub ?? ''}". Expected add|remove|restore|check|update.`)
          return 1
      }
    }

    default:
      console.error(`Unknown command "${cmd}".`)
      printHelp()
      return 1
  }
}

try {
  process.exitCode = main()
} catch (err) {
  console.error(`[fatal] ${err instanceof Error ? err.message : String(err)}`)
  process.exitCode = 1
}
