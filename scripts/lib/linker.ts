import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type {
  AgentAdapter,
  CompiledRule,
  DesiredLink,
  DiscoveredSkill,
  LinkAction,
  LinkResult,
  ManagedLinkRecord,
  SyncState,
} from './types.ts'

const STATE_REL_PATH = 'dist/state.json'

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('')
}

export function getStatePath(repoRoot: string): string {
  return join(repoRoot, STATE_REL_PATH)
}

export function readSyncState(repoRoot: string): SyncState {
  const statePath = getStatePath(repoRoot)
  if (!existsSync(statePath)) {
    return { version: 1, links: {} }
  }
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf-8')) as Partial<SyncState>
    if (!parsed || typeof parsed !== 'object' || !parsed.links || typeof parsed.links !== 'object') {
      return { version: 1, links: {} }
    }
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      links: parsed.links as Record<string, ManagedLinkRecord>,
    }
  } catch {
    return { version: 1, links: {} }
  }
}

export function buildDesiredLinks(
  adapters: readonly AgentAdapter[],
  compiledRules: readonly CompiledRule[],
  skills: readonly DiscoveredSkill[],
): DesiredLink[] {
  const desired: DesiredLink[] = []
  const ruleByAgent = new Map(compiledRules.map((rule) => [rule.agentId, rule]))

  for (const adapter of adapters) {
    if (adapter.rulePath) {
      const rule = ruleByAgent.get(adapter.id)
      if (rule) {
        desired.push({
          kind: 'rule',
          agentId: adapter.id,
          name: rule.ruleFileName,
          linkPath: adapter.rulePath,
          targetPath: rule.outputPath,
        })
      }
    }

    for (const skill of skills) {
      if (!skill.enabled || !skill.targetAgents.includes(adapter.id)) continue
      desired.push({
        kind: 'skill',
        agentId: adapter.id,
        name: skill.name,
        linkPath: join(adapter.skillsDir, skill.name),
        targetPath: skill.dirPath,
      })
    }
  }

  return desired.sort((a, b) =>
    a.linkPath < b.linkPath ? -1 : a.linkPath > b.linkPath ? 1 : 0,
  )
}

export function resolveSymlinkTarget(linkPath: string): string | null {
  try {
    const stat = lstatSync(linkPath)
    if (!stat.isSymbolicLink()) return null
    const rawTarget = readlinkSync(linkPath)
    return resolve(dirname(linkPath), rawTarget)
  } catch {
    return null
  }
}

function pathExistsOrSymlink(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

function nextBackupPath(targetPath: string, timestamp: string): string {
  const base = `${targetPath}.bak.${timestamp}`
  if (!pathExistsOrSymlink(base)) return base
  let counter = 1
  while (pathExistsOrSymlink(`${base}-${counter}`)) {
    counter += 1
  }
  return `${base}-${counter}`
}

/**
 * Safely apply desired symlinks, backing up unmanaged targets and pruning only
 * symlinks previously recorded in `dist/state.json`.
 */
export function applyLinks(
  repoRoot: string,
  desiredLinks: readonly DesiredLink[],
  options: { dryRun?: boolean; now?: Date } = {},
): LinkResult {
  const dryRun = options.dryRun ?? false
  const timestamp = formatTimestamp(options.now ?? new Date())
  const prevState = readSyncState(repoRoot)
  const statePath = getStatePath(repoRoot)

  const actions: LinkAction[] = []
  const nextLinks: Record<string, ManagedLinkRecord> = {}
  const desiredByPath = new Map(desiredLinks.map((d) => [d.linkPath, d]))

  for (const item of desiredLinks) {
    const resolvedDesiredTarget = resolve(item.targetPath)
    const wasManaged = Boolean(prevState.links[item.linkPath])

    if (!pathExistsOrSymlink(item.linkPath)) {
      if (!dryRun) {
        mkdirSync(dirname(item.linkPath), { recursive: true })
        symlinkSync(resolvedDesiredTarget, item.linkPath)
      }
      actions.push({
        action: 'created',
        linkPath: item.linkPath,
        targetPath: resolvedDesiredTarget,
      })
    } else {
      const currentTarget = resolveSymlinkTarget(item.linkPath)
      if (currentTarget === resolvedDesiredTarget) {
        actions.push({
          action: 'unchanged',
          linkPath: item.linkPath,
          targetPath: resolvedDesiredTarget,
        })
      } else if (wasManaged && currentTarget !== null) {
        if (!dryRun) {
          unlinkSync(item.linkPath)
          symlinkSync(resolvedDesiredTarget, item.linkPath)
        }
        actions.push({
          action: 'updated',
          linkPath: item.linkPath,
          targetPath: resolvedDesiredTarget,
        })
      } else {
        const backupPath = nextBackupPath(item.linkPath, timestamp)
        if (!dryRun) {
          mkdirSync(dirname(item.linkPath), { recursive: true })
          renameSync(item.linkPath, backupPath)
          symlinkSync(resolvedDesiredTarget, item.linkPath)
        }
        actions.push({
          action: 'backed-up-and-linked',
          linkPath: item.linkPath,
          targetPath: resolvedDesiredTarget,
          backupPath,
        })
      }
    }

    nextLinks[item.linkPath] = {
      kind: item.kind,
      agentId: item.agentId,
      name: item.name,
      targetPath: resolvedDesiredTarget,
    }
  }

  // Prune stale links only if they are still managed symlinks pointing to their recorded target
  for (const [prevPath, prevRecord] of Object.entries(prevState.links)) {
    if (desiredByPath.has(prevPath)) continue
    const currentTarget = resolveSymlinkTarget(prevPath)
    if (currentTarget === resolve(prevRecord.targetPath)) {
      if (!dryRun) {
        unlinkSync(prevPath)
      }
      actions.push({
        action: 'pruned',
        linkPath: prevPath,
        targetPath: prevRecord.targetPath,
      })
    }
  }

  const nextState: SyncState = { version: 1, links: nextLinks }
  if (!dryRun) {
    mkdirSync(dirname(statePath), { recursive: true })
    writeFileSync(statePath, `${JSON.stringify(nextState, null, 2)}\n`, 'utf-8')
  }

  return { actions, statePath, state: nextState }
}

/**
 * Safely unlink all symlinks currently managed in `dist/state.json`.
 */
export function unlinkManaged(
  repoRoot: string,
  options: { dryRun?: boolean } = {},
): LinkResult {
  return applyLinks(repoRoot, [], options)
}
