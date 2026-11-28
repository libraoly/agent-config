import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { isSupportedAgentId } from './adapters.ts'
import type {
  AgentConfigMeta,
  AgentId,
  DiscoveredSkill,
  SkillExposure,
  SkillOrigin,
  SkillScanResult,
  SkillsLockFile,
} from './types.ts'

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9._-]*$/
const FRONTMATTER_BLOCK_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

export function readSkillsLock(repoRoot: string): {
  lock: SkillsLockFile
  error?: string
} {
  const lockPath = join(repoRoot, 'skills-lock.json')
  if (!existsSync(lockPath)) {
    return { lock: { version: 2, skills: {} } }
  }

  try {
    const raw = readFileSync(lockPath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<SkillsLockFile>
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.version !== 'number' ||
      !parsed.skills ||
      typeof parsed.skills !== 'object' ||
      Array.isArray(parsed.skills)
    ) {
      return {
        lock: { version: 2, skills: {} },
        error: 'skills-lock.json is invalid: expected { version: number, skills: object }.',
      }
    }
    return { lock: parsed as SkillsLockFile }
  } catch (err) {
    return {
      lock: { version: 2, skills: {} },
      error: `Failed to parse skills-lock.json: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}

export interface ParsedSkillFrontmatter {
  name?: string
  description?: string
  error?: string
}

export function parseSkillMarkdown(content: string): ParsedSkillFrontmatter {
  const normalized = content.replace(/\r\n/g, '\n')
  const match = FRONTMATTER_BLOCK_RE.exec(normalized)
  if (!match) {
    return { error: 'Missing YAML frontmatter block (`--- ... ---`) at top of SKILL.md.' }
  }

  try {
    const data = parseYaml(match[1]) as unknown
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { error: 'YAML frontmatter must be a key-value mapping.' }
    }
    const record = data as Record<string, unknown>
    const name = typeof record.name === 'string' ? record.name.trim() : undefined
    const description =
      typeof record.description === 'string'
        ? record.description.replace(/\s+/g, ' ').trim()
        : undefined
    return { name, description }
  } catch (err) {
    return {
      error: `Invalid YAML frontmatter: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}

function listSkillDirs(baseDir: string): string[] {
  if (!existsSync(baseDir)) return []
  return readdirSync(baseDir, { withFileTypes: true })
    .filter((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

function listLeafDocs(skillDir: string): string[] {
  const refsDir = join(skillDir, 'references')
  if (!existsSync(refsDir)) return []

  const docs: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
      } else if ((entry.isFile() || entry.isSymbolicLink()) && entry.name.endsWith('.md')) {
        docs.push(relative(skillDir, fullPath).replace(/\\/g, '/'))
      }
    }
  }
  walk(refsDir)
  return docs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

function resolveSkillExposure(
  skillName: string,
  meta: AgentConfigMeta,
  errors: string[],
): SkillExposure {
  const override = meta.skills.overrides[skillName]
  if (skillName === meta.router.skillName) {
    if (override?.exposure === 'routed') {
      errors.push(
        `Router skill "${skillName}" cannot use exposure "routed"; it must be linked directly to agent skill directories.`,
      )
    }
    return 'direct'
  }

  if (override?.exposure !== undefined) {
    if (override.exposure !== 'routed' && override.exposure !== 'direct') {
      errors.push(
        `Override for skill "${skillName}" has invalid exposure "${String(override.exposure)}"; expected "routed" or "direct".`,
      )
      return meta.skills.defaultExposure
    }
    return override.exposure
  }

  return meta.skills.defaultExposure
}

function resolveTargetAgents(
  skillName: string,
  meta: AgentConfigMeta,
  errors: string[],
): { enabled: boolean; targetAgents: AgentId[] } {
  const override = meta.skills.overrides[skillName]
  const enabled = override?.enabled !== false
  if (!enabled) {
    return { enabled: false, targetAgents: [] }
  }

  if (!override?.agents) {
    return { enabled: true, targetAgents: [...meta.agents] }
  }

  const validTargets: AgentId[] = []
  for (const agentId of override.agents) {
    if (!isSupportedAgentId(agentId)) {
      errors.push(`Override for skill "${skillName}" references unsupported agent "${String(agentId)}".`)
      continue
    }
    if (!meta.agents.includes(agentId)) {
      continue
    }
    if (!validTargets.includes(agentId)) {
      validTargets.push(agentId)
    }
  }

  return { enabled: true, targetAgents: validTargets }
}

export function scanSkills(repoRoot: string, meta: AgentConfigMeta): SkillScanResult {
  const warnings: string[] = []
  const errors: string[] = []
  const { lock, error: lockError } = readSkillsLock(repoRoot)
  if (lockError) {
    errors.push(lockError)
  }

  const byName = new Map<string, DiscoveredSkill>()

  const scanOrigin = (dirRel: string, origin: SkillOrigin) => {
    const baseDir = join(repoRoot, dirRel)
    for (const folderName of listSkillDirs(baseDir)) {
      const dirPath = join(baseDir, folderName)
      const skillFilePath = join(dirPath, 'SKILL.md')
      if (!existsSync(skillFilePath)) {
        errors.push(`Skill directory "${dirRel}/${folderName}" is missing SKILL.md.`)
        continue
      }

      const raw = readFileSync(skillFilePath, 'utf-8')
      const parsed = parseSkillMarkdown(raw)
      if (parsed.error) {
        errors.push(`${dirRel}/${folderName}/SKILL.md: ${parsed.error}`)
        continue
      }

      const skillName = parsed.name || folderName
      if (!parsed.name) {
        warnings.push(
          `${dirRel}/${folderName}/SKILL.md omits frontmatter "name"; defaulting to folder name "${folderName}".`,
        )
      } else if (parsed.name !== folderName) {
        warnings.push(
          `${dirRel}/${folderName}/SKILL.md frontmatter name "${parsed.name}" differs from folder name "${folderName}".`,
        )
      }

      if (!SKILL_NAME_RE.test(skillName)) {
        errors.push(
          `Skill "${skillName}" (${dirRel}/${folderName}) has invalid name; must match ${SKILL_NAME_RE.source}.`,
        )
        continue
      }

      if (!parsed.description) {
        errors.push(`${dirRel}/${folderName}/SKILL.md is missing a non-empty "description" field.`)
        continue
      }

      const existing = byName.get(skillName)
      if (existing) {
        if (meta.skills.conflictPolicy === 'custom-wins' && existing.origin === 'custom') {
          warnings.push(
            `Skill name collision for "${skillName}": keeping custom skill in ${meta.skills.customDir}/ and ignoring external skill in ${meta.skills.externalDir}/.`,
          )
          continue
        }
        errors.push(
          `Skill name collision for "${skillName}" between ${meta.skills.customDir}/ and ${meta.skills.externalDir}/. Rename the external skill via \`pnpm ext:add <source> --skill ${skillName} --rename <alias>\` or set skills.conflictPolicy = 'custom-wins' in meta.ts.`,
        )
        continue
      }

      const { enabled, targetAgents } = resolveTargetAgents(skillName, meta, errors)
      const exposure = resolveSkillExposure(skillName, meta, errors)
      const lockEntry = origin === 'external' ? lock.skills[skillName] : undefined
      if (origin === 'external' && !lockEntry) {
        warnings.push(
          `External skill "${skillName}" in ${meta.skills.externalDir}/ is not recorded in skills-lock.json.`,
        )
      }

      byName.set(skillName, {
        name: skillName,
        dirPath,
        skillFilePath,
        origin,
        description: parsed.description,
        enabled,
        exposure,
        targetAgents,
        leafDocs: listLeafDocs(dirPath),
        lockEntry,
      })
    }
  }

  scanOrigin(meta.skills.customDir, 'custom')
  scanOrigin(meta.skills.externalDir, 'external')

  const skills = Array.from(byName.values()).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )

  return { skills, warnings, errors, lock }
}
