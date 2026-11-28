import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AdapterResolveOptions, AgentAdapter, AgentId } from './types.ts'

export const CANONICAL_SKILLS_TILDE_DIR = '~/.agents/skills'
export const L2_ENTRY_FILE = 'GUIDE.md'

export function resolveCanonicalSkillsDir(options: AdapterResolveOptions = {}): string {
  const env = options.env ?? process.env
  const home = options.homeDir ?? env.HOME ?? homedir()
  return join(home, '.agents/skills')
}

export const SUPPORTED_AGENT_IDS: readonly AgentId[] = [
  'antigravity',
  'claude-code',
  'codex',
  'opencode',
  'cursor',
  'gemini-cli',
] as const

export function isSupportedAgentId(value: string): value is AgentId {
  return (SUPPORTED_AGENT_IDS as readonly string[]).includes(value)
}

export function resolveAdapter(
  id: AgentId,
  options: AdapterResolveOptions = {},
): AgentAdapter {
  const env = options.env ?? process.env
  const home = options.homeDir ?? env.HOME ?? homedir()

  switch (id) {
    case 'antigravity':
      return {
        id,
        displayName: 'Antigravity',
        rulePath: join(home, '.gemini/config/AGENTS.md'),
        ruleFileName: 'AGENTS.md',
        maxRuleBytes: 24_000,
        skillsDir: join(home, '.gemini/config/skills'),
        shadowRulePaths: [
          join(home, '.gemini/AGENTS.md'),
          join(home, '.gemini/GEMINI.md'),
          join(home, '.gemini/config/GEMINI.md'),
        ],
      }

    case 'claude-code': {
      const claudeHome = env.CLAUDE_CONFIG_DIR || join(home, '.claude')
      return {
        id,
        displayName: 'Claude Code',
        rulePath: join(claudeHome, 'CLAUDE.md'),
        ruleFileName: 'CLAUDE.md',
        skillsDir: join(claudeHome, 'skills'),
        shadowRulePaths: [],
      }
    }

    case 'codex': {
      const codexHome = env.CODEX_HOME || join(home, '.codex')
      return {
        id,
        displayName: 'Codex',
        rulePath: join(codexHome, 'AGENTS.md'),
        ruleFileName: 'AGENTS.md',
        skillsDir: join(home, '.agents/skills'),
        shadowRulePaths: [join(codexHome, 'AGENTS.override.md')],
      }
    }

    case 'opencode': {
      const configHome = env.XDG_CONFIG_HOME || join(home, '.config')
      return {
        id,
        displayName: 'OpenCode',
        rulePath: join(configHome, 'opencode/AGENTS.md'),
        ruleFileName: 'AGENTS.md',
        skillsDir: join(configHome, 'opencode/skills'),
        shadowRulePaths: [],
      }
    }

    case 'cursor':
      return {
        id,
        displayName: 'Cursor',
        rulePath: null,
        ruleFileName: null,
        skillsDir: join(home, '.cursor/skills'),
        shadowRulePaths: [],
      }

    case 'gemini-cli':
      return {
        id,
        displayName: 'Gemini CLI',
        rulePath: join(home, '.gemini/GEMINI.md'),
        ruleFileName: 'GEMINI.md',
        skillsDir: join(home, '.gemini/skills'),
        shadowRulePaths: [join(home, '.gemini/AGENTS.md')],
      }
  }
}

export function resolveAdapters(
  ids: readonly AgentId[],
  options: AdapterResolveOptions = {},
): AgentAdapter[] {
  const seen = new Set<AgentId>()
  const result: AgentAdapter[] = []
  for (const id of ids) {
    if (!isSupportedAgentId(id)) {
      throw new Error(
        `Unsupported agent id "${String(id)}". Supported: ${SUPPORTED_AGENT_IDS.join(', ')}`,
      )
    }
    if (seen.has(id)) continue
    seen.add(id)
    result.push(resolveAdapter(id, options))
  }
  return result
}
