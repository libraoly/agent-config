import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { readSkillsLock } from './skill-scanner.ts'
import type { AgentConfigMeta } from './types.ts'

export interface RunSkillsCliOptions {
  cwd?: string
  stdio?: 'inherit' | 'pipe'
}

export function resolveSkillsBinary(repoRoot: string): string {
  const binName = process.platform === 'win32' ? 'skills.cmd' : 'skills'
  const binPath = join(repoRoot, 'node_modules/.bin', binName)
  if (!existsSync(binPath)) {
    throw new Error(
      `Local \`skills\` CLI binary not found at ${binPath}. Run \`pnpm install\` first.`,
    )
  }
  return binPath
}

function hasAgentFlag(args: readonly string[]): boolean {
  return args.some(
    (arg) =>
      arg === '-a' ||
      arg === '--agent' ||
      arg.startsWith('--agent=') ||
      arg.startsWith('-a='),
  )
}

function hasYesFlag(args: readonly string[]): boolean {
  return args.includes('-y') || args.includes('--yes')
}

/**
 * Force `-a codex` when caller does not explicitly pass `-a/--agent` so `skills` CLI
 * only writes into `.agents/skills/` + `skills-lock.json` without creating `.claude/` etc. in this repo.
 */
export function buildProjectSkillsArgs(
  subcommandArgs: readonly string[],
  options: { forceYes?: boolean; forceProject?: boolean } = {},
): string[] {
  const result = [...subcommandArgs]
  if (!hasAgentFlag(result)) {
    result.push('-a', 'codex')
  }
  if (options.forceProject && !result.includes('-p') && !result.includes('--project')) {
    result.push('-p')
  }
  if (options.forceYes && !hasYesFlag(result)) {
    result.push('-y')
  }
  return result
}

export function execSkillsCli(
  repoRoot: string,
  args: readonly string[],
  options: RunSkillsCliOptions = {},
): string {
  const binPath = resolveSkillsBinary(repoRoot)
  const output = execFileSync(binPath, [...args], {
    cwd: options.cwd ?? repoRoot,
    encoding: 'utf-8',
    stdio: options.stdio ?? 'inherit',
  })
  return typeof output === 'string' ? output : ''
}

export function runExtAdd(repoRoot: string, rawArgs: readonly string[]): void {
  const args = ['add', ...buildProjectSkillsArgs(rawArgs, { forceYes: true })]
  execSkillsCli(repoRoot, args)
}

export function runExtRemove(repoRoot: string, rawArgs: readonly string[]): void {
  // Unlike `add`, `remove` must not restrict to `-a codex` when `-a` is omitted:
  // other universal agents share `.agents/skills/`, causing `skills` CLI to treat
  // the skill as still in use and skip removing `.agents/skills/<name>` + `skills-lock.json`.
  const args = ['remove', ...rawArgs]
  if (!hasYesFlag(args)) {
    args.push('-y')
  }
  execSkillsCli(repoRoot, args)
}

export function runExtCheck(repoRoot: string, rawArgs: readonly string[]): void {
  execSkillsCli(repoRoot, ['check', ...rawArgs])
}

export function runExtUpdate(repoRoot: string, rawArgs: readonly string[]): void {
  const hasProject = rawArgs.includes('-p') || rawArgs.includes('--project')
  const hasGlobal = rawArgs.includes('-g') || rawArgs.includes('--global')
  const args = ['update', ...rawArgs]
  if (!hasProject && !hasGlobal) {
    args.push('-p')
  }
  if (!hasYesFlag(args)) {
    args.push('-y')
  }
  execSkillsCli(repoRoot, args)
}

export interface RestoreOptions {
  frozenLockfile?: boolean
  force?: boolean
}

/**
 * Restore all locked external skills from `skills-lock.json` and install any
 * declarative entries from `meta.external` that are not yet locked.
 */
export function runExtRestore(
  repoRoot: string,
  meta: AgentConfigMeta,
  options: RestoreOptions = {},
): { restoredFromLock: number; installedFromMeta: number } {
  const { lock, error } = readSkillsLock(repoRoot)
  if (error) {
    throw new Error(error)
  }

  const lockedCount = Object.keys(lock.skills).length
  if (lockedCount > 0) {
    const installArgs = ['experimental_install', '-a', 'codex']
    if (options.frozenLockfile) {
      installArgs.push('--frozen-lockfile')
    }
    if (options.force) {
      installArgs.push('--force')
    }
    execSkillsCli(repoRoot, installArgs)
  }

  let installedFromMeta = 0
  const postLock = readSkillsLock(repoRoot).lock

  for (const decl of meta.external) {
    if (!decl.skills || decl.skills.length === 0) {
      continue
    }
    for (const skillName of decl.skills) {
      const targetName = decl.rename?.[skillName] ?? skillName
      if (postLock.skills[targetName]) {
        continue
      }
      if (options.frozenLockfile) {
        throw new Error(
          `meta.external declares "${decl.source}#${skillName}" (as "${targetName}"), which is missing from skills-lock.json under --frozen-lockfile.`,
        )
      }
      const addArgs = ['add', decl.source, '--skill', skillName, '-a', 'codex', '-y']
      if (decl.rename?.[skillName]) {
        addArgs.push('--rename', decl.rename[skillName])
      }
      execSkillsCli(repoRoot, addArgs)
      installedFromMeta += 1
    }
  }

  return { restoredFromLock: lockedCount, installedFromMeta }
}
