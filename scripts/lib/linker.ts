import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  collectDiskSnapshot,
  computeTreeHash,
  writeCleanDirectory,
} from './runtime-builder.ts'
import type {
  AgentAdapter,
  CompiledRule,
  DesiredDir,
  DesiredFile,
  DesiredLink,
  DiscoveredSkill,
  LinkAction,
  LinkResult,
  ManagedDirRecord,
  ManagedFileRecord,
  ManagedLinkRecord,
  SyncState,
} from './types.ts'

const STATE_REL_PATH = 'dist/state.json'

function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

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
    return { version: 2, links: {}, files: {}, dirs: {} }
  }
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf-8')) as Partial<SyncState>
    if (!parsed || typeof parsed !== 'object') {
      return { version: 2, links: {}, files: {}, dirs: {} }
    }
    const links =
      parsed.links && typeof parsed.links === 'object'
        ? (parsed.links as Record<string, ManagedLinkRecord>)
        : {}
    const files =
      parsed.files && typeof parsed.files === 'object'
        ? (parsed.files as Record<string, ManagedFileRecord>)
        : {}
    const dirs =
      parsed.dirs && typeof parsed.dirs === 'object'
        ? (parsed.dirs as Record<string, ManagedDirRecord>)
        : {}
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 2,
      links,
      files,
      dirs,
    }
  } catch {
    return { version: 2, links: {}, files: {}, dirs: {} }
  }
}

export interface BuildDesiredLinksOptions {
  canonicalSkillsDir: string
}

export function buildDesiredFiles(compiledRules: readonly CompiledRule[]): DesiredFile[] {
  return compiledRules
    .map((rule) => ({
      kind: 'rule' as const,
      agentId: rule.agentId,
      name: rule.ruleFileName,
      filePath: rule.outputPath,
      content: rule.content,
    }))
    .sort((a, b) => (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0))
}

export function buildDesiredLinks(
  adapters: readonly AgentAdapter[],
  skills: readonly DiscoveredSkill[],
  options: BuildDesiredLinksOptions,
): DesiredLink[] {
  const desired: DesiredLink[] = []

  for (const adapter of adapters) {
    for (const skill of skills) {
      if (
        !skill.enabled ||
        skill.exposure !== 'direct' ||
        !skill.targetAgents.includes(adapter.id)
      ) {
        continue
      }
      const linkPath = join(adapter.skillsDir, skill.name)
      const targetPath = join(options.canonicalSkillsDir, skill.name)
      if (resolve(linkPath) === resolve(targetPath)) {
        continue
      }
      desired.push({
        kind: 'skill',
        agentId: adapter.id,
        name: skill.name,
        linkPath,
        targetPath,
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

export interface ApplyLinksOptions {
  dryRun?: boolean
  now?: Date
  desiredFiles?: readonly DesiredFile[]
  desiredDirs?: readonly DesiredDir[]
}

export function applyLinks(
  repoRoot: string,
  desiredLinks: readonly DesiredLink[],
  options: ApplyLinksOptions = {},
): LinkResult {
  const dryRun = options.dryRun ?? false
  const timestamp = formatTimestamp(options.now ?? new Date())
  const desiredFiles = options.desiredFiles ?? []
  const desiredDirs = options.desiredDirs ?? []
  const prevState = readSyncState(repoRoot)
  const statePath = getStatePath(repoRoot)

  const actions: LinkAction[] = []
  const nextLinks: Record<string, ManagedLinkRecord> = {}
  const nextFiles: Record<string, ManagedFileRecord> = {}
  const nextDirs: Record<string, ManagedDirRecord> = {}
  const desiredByPath = new Map(desiredLinks.map((d) => [d.linkPath, d]))
  const desiredFilesByPath = new Map(desiredFiles.map((f) => [f.filePath, f]))
  const desiredDirsByPath = new Map(desiredDirs.map((d) => [d.dirPath, d]))

  for (const dir of desiredDirs) {
    const targetLabel = `skill bundle (${dir.files.size} files)`
    const prevDir = prevState.dirs[dir.dirPath]
    const prevLink = prevState.links[dir.dirPath]

    if (!pathExistsOrSymlink(dir.dirPath)) {
      if (!dryRun) {
        writeCleanDirectory(dir.dirPath, dir.files)
      }
      actions.push({
        action: 'created',
        linkPath: dir.dirPath,
        targetPath: targetLabel,
      })
    } else {
      const stat = lstatSync(dir.dirPath)
      if (stat.isSymbolicLink()) {
        const currentTarget = resolveSymlinkTarget(dir.dirPath)
        if (prevLink && currentTarget === resolve(prevLink.targetPath)) {
          if (!dryRun) {
            unlinkSync(dir.dirPath)
            writeCleanDirectory(dir.dirPath, dir.files)
          }
          actions.push({
            action: 'updated',
            linkPath: dir.dirPath,
            targetPath: targetLabel,
          })
        } else {
          const backupPath = nextBackupPath(dir.dirPath, timestamp)
          if (!dryRun) {
            mkdirSync(dirname(dir.dirPath), { recursive: true })
            renameSync(dir.dirPath, backupPath)
            writeCleanDirectory(dir.dirPath, dir.files)
          }
          actions.push({
            action: 'backed-up-and-written',
            linkPath: dir.dirPath,
            targetPath: targetLabel,
            backupPath,
          })
        }
      } else if (stat.isDirectory()) {
        const snapshot = collectDiskSnapshot(dir.dirPath)
        if (!snapshot.hasSymlinks && computeTreeHash(snapshot.files) === dir.sha256) {
          actions.push({
            action: 'unchanged',
            linkPath: dir.dirPath,
            targetPath: targetLabel,
          })
        } else if (prevDir) {
          if (!dryRun) {
            writeCleanDirectory(dir.dirPath, dir.files)
          }
          actions.push({
            action: 'updated',
            linkPath: dir.dirPath,
            targetPath: targetLabel,
          })
        } else {
          const backupPath = nextBackupPath(dir.dirPath, timestamp)
          if (!dryRun) {
            mkdirSync(dirname(dir.dirPath), { recursive: true })
            renameSync(dir.dirPath, backupPath)
            writeCleanDirectory(dir.dirPath, dir.files)
          }
          actions.push({
            action: 'backed-up-and-written',
            linkPath: dir.dirPath,
            targetPath: targetLabel,
            backupPath,
          })
        }
      } else {
        const backupPath = nextBackupPath(dir.dirPath, timestamp)
        if (!dryRun) {
          mkdirSync(dirname(dir.dirPath), { recursive: true })
          renameSync(dir.dirPath, backupPath)
          writeCleanDirectory(dir.dirPath, dir.files)
        }
        actions.push({
          action: 'backed-up-and-written',
          linkPath: dir.dirPath,
          targetPath: targetLabel,
          backupPath,
        })
      }
    }

    nextDirs[dir.dirPath] = {
      kind: dir.kind,
      name: dir.name,
      sha256: dir.sha256,
    }
  }

  for (const [prevPath, prevRecord] of Object.entries(prevState.dirs)) {
    if (
      desiredDirsByPath.has(prevPath) ||
      desiredByPath.has(prevPath) ||
      desiredFilesByPath.has(prevPath)
    ) {
      continue
    }
    try {
      const stat = lstatSync(prevPath)
      if (stat.isDirectory() && !stat.isSymbolicLink()) {
        const snapshot = collectDiskSnapshot(prevPath)
        if (!snapshot.hasSymlinks && computeTreeHash(snapshot.files) === prevRecord.sha256) {
          if (!dryRun) {
            rmSync(prevPath, { recursive: true, force: true })
          }
          actions.push({
            action: 'pruned',
            linkPath: prevPath,
            targetPath: prevRecord.name,
          })
        }
      }
    } catch {
      // ignore missing directory
    }
  }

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

  for (const [prevPath, prevRecord] of Object.entries(prevState.links)) {
    if (
      desiredByPath.has(prevPath) ||
      desiredFilesByPath.has(prevPath) ||
      desiredDirsByPath.has(prevPath)
    ) {
      continue
    }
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

  for (const file of desiredFiles) {
    const desiredHash = sha256Hex(file.content)
    const targetLabel = `compiled rule (${Buffer.byteLength(file.content, 'utf-8')} bytes)`
    const prevFile = prevState.files[file.filePath]
    const prevLink = prevState.links[file.filePath]

    if (!pathExistsOrSymlink(file.filePath)) {
      if (!dryRun) {
        mkdirSync(dirname(file.filePath), { recursive: true })
        writeFileSync(file.filePath, file.content, 'utf-8')
      }
      actions.push({
        action: 'created',
        linkPath: file.filePath,
        targetPath: targetLabel,
      })
    } else {
      const stat = lstatSync(file.filePath)
      if (stat.isSymbolicLink()) {
        const currentTarget = resolveSymlinkTarget(file.filePath)
        if (prevLink && currentTarget === resolve(prevLink.targetPath)) {
          if (!dryRun) {
            unlinkSync(file.filePath)
            writeFileSync(file.filePath, file.content, 'utf-8')
          }
          actions.push({
            action: 'updated',
            linkPath: file.filePath,
            targetPath: targetLabel,
          })
        } else {
          const backupPath = nextBackupPath(file.filePath, timestamp)
          if (!dryRun) {
            mkdirSync(dirname(file.filePath), { recursive: true })
            renameSync(file.filePath, backupPath)
            writeFileSync(file.filePath, file.content, 'utf-8')
          }
          actions.push({
            action: 'backed-up-and-written',
            linkPath: file.filePath,
            targetPath: targetLabel,
            backupPath,
          })
        }
      } else if (stat.isFile()) {
        const currentContent = readFileSync(file.filePath, 'utf-8')
        const currentHash = sha256Hex(currentContent)
        if (currentHash === desiredHash) {
          actions.push({
            action: 'unchanged',
            linkPath: file.filePath,
            targetPath: targetLabel,
          })
        } else if (prevFile && currentHash === prevFile.sha256) {
          if (!dryRun) {
            writeFileSync(file.filePath, file.content, 'utf-8')
          }
          actions.push({
            action: 'updated',
            linkPath: file.filePath,
            targetPath: targetLabel,
          })
        } else {
          const backupPath = nextBackupPath(file.filePath, timestamp)
          if (!dryRun) {
            mkdirSync(dirname(file.filePath), { recursive: true })
            renameSync(file.filePath, backupPath)
            writeFileSync(file.filePath, file.content, 'utf-8')
          }
          actions.push({
            action: 'backed-up-and-written',
            linkPath: file.filePath,
            targetPath: targetLabel,
            backupPath,
          })
        }
      } else {
        const backupPath = nextBackupPath(file.filePath, timestamp)
        if (!dryRun) {
          mkdirSync(dirname(file.filePath), { recursive: true })
          renameSync(file.filePath, backupPath)
          writeFileSync(file.filePath, file.content, 'utf-8')
        }
        actions.push({
          action: 'backed-up-and-written',
          linkPath: file.filePath,
          targetPath: targetLabel,
          backupPath,
        })
      }
    }

    nextFiles[file.filePath] = {
      kind: file.kind,
      agentId: file.agentId,
      name: file.name,
      sha256: desiredHash,
    }
  }

  for (const [prevPath, prevRecord] of Object.entries(prevState.files)) {
    if (
      desiredFilesByPath.has(prevPath) ||
      desiredByPath.has(prevPath) ||
      desiredDirsByPath.has(prevPath)
    ) {
      continue
    }
    try {
      const stat = lstatSync(prevPath)
      if (
        stat.isFile() &&
        !stat.isSymbolicLink() &&
        sha256Hex(readFileSync(prevPath)) === prevRecord.sha256
      ) {
        if (!dryRun) {
          unlinkSync(prevPath)
        }
        actions.push({
          action: 'pruned',
          linkPath: prevPath,
          targetPath: prevRecord.name,
        })
      }
    } catch {
      // ignore missing file
    }
  }

  const nextState: SyncState = {
    version: 2,
    links: nextLinks,
    files: nextFiles,
    dirs: nextDirs,
  }
  if (!dryRun) {
    mkdirSync(dirname(statePath), { recursive: true })
    writeFileSync(statePath, `${JSON.stringify(nextState, null, 2)}\n`, 'utf-8')
  }

  return { actions, statePath, state: nextState }
}

export function unlinkManaged(
  repoRoot: string,
  options: { dryRun?: boolean } = {},
): LinkResult {
  return applyLinks(repoRoot, [], { ...options, desiredFiles: [], desiredDirs: [] })
}
