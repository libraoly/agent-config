import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { AgentAdapter, AgentConfigMeta, CompiledRule } from './types.ts'

const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/

export function stripYamlFrontmatter(raw: string): { body: string; stripped: boolean } {
  const normalized = raw.replace(/\r\n/g, '\n')
  if (!FRONTMATTER_RE.test(normalized)) {
    return { body: normalized, stripped: false }
  }
  return {
    body: normalized.replace(FRONTMATTER_RE, '').replace(/^\n+/, ''),
    stripped: true,
  }
}

function listMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.md') &&
        entry.name.toLowerCase() !== 'readme.md',
    )
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => join(dir, name))
}

function collectRuleSources(
  repoRoot: string,
  meta: AgentConfigMeta,
  agentId: string,
): string[] {
  const candidates: string[] = []
  const commonDir = join(repoRoot, meta.rules.commonDir)
  candidates.push(...listMarkdownFiles(commonDir))

  const agentFile = join(repoRoot, meta.rules.agentsDir, `${agentId}.md`)
  if (existsSync(agentFile)) {
    candidates.push(agentFile)
  }

  const localCommon = join(repoRoot, meta.rules.localDir, 'common.md')
  if (existsSync(localCommon)) {
    candidates.push(localCommon)
  }

  const localAgent = join(repoRoot, meta.rules.localDir, `${agentId}.md`)
  if (existsSync(localAgent)) {
    candidates.push(localAgent)
  }

  return candidates
}

function joinSections(sections: readonly string[]): string {
  if (sections.length === 0) return ''
  let output = sections[0]
  for (let i = 1; i < sections.length; i += 1) {
    const prevLastLine = output.slice(output.lastIndexOf('\n') + 1)
    const nextFirstLine = sections[i].split('\n', 1)[0]
    const separator =
      prevLastLine.startsWith('- ') && nextFirstLine.startsWith('- ') ? '\n' : '\n\n'
    output += `${separator}${sections[i]}`
  }
  return `${output}\n`
}

export function compileRules(
  repoRoot: string,
  meta: AgentConfigMeta,
  adapters: readonly AgentAdapter[],
): CompiledRule[] {
  const results: CompiledRule[] = []

  for (const adapter of adapters) {
    if (!adapter.rulePath || !adapter.ruleFileName) continue

    const sourceFiles = collectRuleSources(repoRoot, meta, adapter.id)
    const warnings: string[] = []
    const errors: string[] = []
    const sections: string[] = []
    const usedRelSources: string[] = []

    for (const filePath of sourceFiles) {
      const relPath = relative(repoRoot, filePath).replace(/\\/g, '/')
      const raw = readFileSync(filePath, 'utf-8')
      const { body, stripped } = stripYamlFrontmatter(raw)
      if (stripped) {
        warnings.push(
          `[${adapter.id}] Stripped unexpected YAML frontmatter from ${relPath} (standalone AGENTS.md/CLAUDE.md do not support frontmatter).`,
        )
      }
      const trimmed = body.trim()
      if (!trimmed) continue

      usedRelSources.push(relPath)
      sections.push(trimmed)
    }

    const content = joinSections(sections)

    const bytes = Buffer.byteLength(content, 'utf-8')
    const approxTokens = Math.ceil(bytes / 4)

    if (adapter.maxRuleBytes !== undefined) {
      const warnThreshold = Math.floor(adapter.maxRuleBytes * meta.rules.warnBudgetRatio)
      if (bytes > adapter.maxRuleBytes) {
        errors.push(
          `[${adapter.id}] Compiled rule is ${bytes} bytes, exceeding the ${adapter.maxRuleBytes}-byte limit (${adapter.displayName} truncates files over this cap). Trim rules/common or rules/agents/${adapter.id}.md.`,
        )
      } else if (bytes >= warnThreshold) {
        warnings.push(
          `[${adapter.id}] Compiled rule is ${bytes} bytes (${Math.round((bytes / adapter.maxRuleBytes) * 100)}% of ${adapter.maxRuleBytes}-byte limit).`,
        )
      }
    }

    results.push({
      agentId: adapter.id,
      ruleFileName: adapter.ruleFileName,
      outputPath: adapter.rulePath,
      content,
      bytes,
      approxTokens,
      sources: usedRelSources,
      warnings,
      errors,
    })
  }

  return results
}
