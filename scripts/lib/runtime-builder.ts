import { createHash } from 'node:crypto'
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { L2_ENTRY_FILE } from './adapters.ts'
import { renderRouterCatalog } from './router-generator.ts'
import type {
  AgentConfigMeta,
  DesiredDir,
  DiscoveredSkill,
  SkillBundleFile,
} from './types.ts'

export interface DiskSnapshot {
  files: Map<string, SkillBundleFile>
  hasSymlinks: boolean
}

function sortFileMap(map: Map<string, SkillBundleFile>): Map<string, SkillBundleFile> {
  const sorted = new Map<string, SkillBundleFile>()
  for (const key of Array.from(map.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    sorted.set(key, map.get(key)!)
  }
  return sorted
}

export function computeTreeHash(files: Map<string, SkillBundleFile>): string {
  const hash = createHash('sha256')
  for (const key of Array.from(files.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const entry = files.get(key)!
    const fileDigest = createHash('sha256').update(entry.content).digest('hex')
    hash.update(`${key}\0${entry.mode.toString(8)}\0${fileDigest}\n`)
  }
  return hash.digest('hex')
}

function collectSourceFiles(baseDir: string): Map<string, SkillBundleFile> {
  const files = new Map<string, SkillBundleFile>()

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const fullPath = join(dir, entry.name)
      const st = statSync(fullPath)
      if (st.isDirectory()) {
        walk(fullPath)
      } else if (st.isFile()) {
        const relPath = relative(baseDir, fullPath).replace(/\\/g, '/')
        files.set(relPath, {
          content: readFileSync(fullPath),
          mode: st.mode & 0o777,
        })
      }
    }
  }

  try {
    if (statSync(baseDir).isDirectory()) {
      walk(baseDir)
    }
  } catch {
    return files
  }

  return sortFileMap(files)
}

export function collectDiskSnapshot(baseDir: string): DiskSnapshot {
  const files = new Map<string, SkillBundleFile>()
  let hasSymlinks = false

  try {
    const rootStat = lstatSync(baseDir)
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { files, hasSymlinks: true }
    }
  } catch {
    return { files, hasSymlinks: false }
  }

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        hasSymlinks = true
        continue
      }
      if (entry.isDirectory()) {
        walk(fullPath)
      } else if (entry.isFile()) {
        const relPath = relative(baseDir, fullPath).replace(/\\/g, '/')
        const st = lstatSync(fullPath)
        files.set(relPath, {
          content: readFileSync(fullPath),
          mode: st.mode & 0o777,
        })
      }
    }
  }

  walk(baseDir)
  return { files: sortFileMap(files), hasSymlinks }
}

export function writeCleanDirectory(
  targetDir: string,
  files: Map<string, SkillBundleFile>,
): void {
  rmSync(targetDir, { recursive: true, force: true })
  mkdirSync(targetDir, { recursive: true })
  for (const [relPath, entry] of files) {
    const fullPath = join(targetDir, relPath)
    mkdirSync(dirname(fullPath), { recursive: true })
    writeFileSync(fullPath, entry.content)
    chmodSync(fullPath, entry.mode)
  }
}

export function buildDesiredSkillBundles(
  repoRoot: string,
  canonicalSkillsDir: string,
  skills: readonly DiscoveredSkill[],
  meta: AgentConfigMeta,
): { dirs: DesiredDir[]; directCount: number; l2Count: number } {
  const dirs: DesiredDir[] = []
  let directCount = 0
  let l2Count = 0

  for (const skill of skills) {
    if (
      !skill.enabled ||
      skill.exposure !== 'direct' ||
      skill.name === meta.router.skillName ||
      skill.targetAgents.length === 0
    ) {
      continue
    }
    directCount += 1
    const files = collectSourceFiles(skill.dirPath)
    dirs.push({
      kind: 'skill-bundle',
      name: skill.name,
      dirPath: join(canonicalSkillsDir, skill.name),
      files,
      sha256: computeTreeHash(files),
    })
  }

  const routerSkill = skills.find(
    (skill) => skill.name === meta.router.skillName && skill.enabled && skill.targetAgents.length > 0,
  )
  if (routerSkill) {
    directCount += 1
    const routerFiles = new Map<string, SkillBundleFile>()
    const catalogRelRaw = relative(
      routerSkill.dirPath,
      join(repoRoot, meta.router.catalogPath),
    ).replace(/\\/g, '/')
    const catalogRel =
      !catalogRelRaw.startsWith('..') && !catalogRelRaw.startsWith('/') && catalogRelRaw.length > 0
        ? catalogRelRaw
        : 'references/catalog.md'

    for (const [relPath, entry] of collectSourceFiles(routerSkill.dirPath)) {
      if (relPath === catalogRel) continue
      routerFiles.set(relPath, entry)
    }
    routerFiles.set(catalogRel, {
      content: Buffer.from(renderRouterCatalog(skills, meta), 'utf-8'),
      mode: 0o644,
    })

    for (const skill of skills) {
      if (
        !skill.enabled ||
        skill.exposure !== 'routed' ||
        skill.name === meta.router.skillName ||
        skill.targetAgents.length === 0
      ) {
        continue
      }
      l2Count += 1
      for (const [relPath, entry] of collectSourceFiles(skill.dirPath)) {
        const destRelPath = relPath === 'SKILL.md' ? L2_ENTRY_FILE : relPath
        routerFiles.set(`l2/${skill.name}/${destRelPath}`, entry)
      }
    }

    const sortedRouterFiles = sortFileMap(routerFiles)
    dirs.push({
      kind: 'skill-bundle',
      name: routerSkill.name,
      dirPath: join(canonicalSkillsDir, routerSkill.name),
      files: sortedRouterFiles,
      sha256: computeTreeHash(sortedRouterFiles),
    })
  }

  dirs.sort((a, b) => (a.dirPath < b.dirPath ? -1 : a.dirPath > b.dirPath ? 1 : 0))
  return { dirs, directCount, l2Count }
}

export function isSkillBundleFresh(bundle: DesiredDir): boolean {
  const snapshot = collectDiskSnapshot(bundle.dirPath)
  if (snapshot.hasSymlinks) return false
  return computeTreeHash(snapshot.files) === bundle.sha256
}

export function findNestedSkillManifests(
  skills: readonly DiscoveredSkill[],
): Array<{ skillName: string; relPath: string }> {
  const findings: Array<{ skillName: string; relPath: string }> = []

  for (const skill of skills) {
    if (!skill.enabled || skill.exposure !== 'routed') continue
    for (const relPath of collectSourceFiles(skill.dirPath).keys()) {
      if (relPath !== 'SKILL.md' && relPath.endsWith('/SKILL.md')) {
        findings.push({ skillName: skill.name, relPath })
      }
    }
  }

  return findings
}
