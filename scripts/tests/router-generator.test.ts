import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meta as baseMeta } from '../../meta.ts'
import {
  isRouterCatalogFresh,
  renderRouterCatalog,
  syncRouterCatalog,
} from '../lib/router-generator.ts'
import type { AgentConfigMeta, DiscoveredSkill } from '../lib/types.ts'

const tempDirs: string[] = []

function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ac-router-repo-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('router-generator', () => {
  it('renders deterministic categorized catalog sorted by priority then name', () => {
    const repo = makeTempRepo()
    const skills: DiscoveredSkill[] = [
      {
        name: 'skill-router',
        dirPath: join(repo, 'skills/skill-router'),
        skillFilePath: join(repo, 'skills/skill-router/SKILL.md'),
        origin: 'custom',
        description: 'Router itself',
        enabled: true,
        targetAgents: ['antigravity', 'claude-code', 'codex'],
      },
      {
        name: 'z-workflow',
        dirPath: join(repo, 'skills/z-workflow'),
        skillFilePath: join(repo, 'skills/z-workflow/SKILL.md'),
        origin: 'custom',
        description: 'Handles A | B',
        enabled: true,
        targetAgents: ['codex'],
      },
      {
        name: 'a-workflow',
        dirPath: join(repo, 'skills/a-workflow'),
        skillFilePath: join(repo, 'skills/a-workflow/SKILL.md'),
        origin: 'external',
        description: 'Alpha workflow',
        enabled: true,
        targetAgents: ['antigravity', 'claude-code', 'codex'],
        lockEntry: {
          source: 'acme/skills',
          sourceType: 'github',
          computedHash: 'hash',
        },
      },
    ]

    const testMeta: AgentConfigMeta = {
      ...baseMeta,
      router: {
        ...baseMeta.router,
        routing: {
          'z-workflow': { category: 'workflow', priority: 20, triggers: ['pr', 'review'] },
          'a-workflow': { category: 'workflow', priority: 10 },
        },
      },
    }

    const md = renderRouterCatalog(skills, testMeta)
    expect(md).not.toContain('`skill-router`')
    expect(md).toContain('Handles A \\| B')
    expect(md).toContain('skills.sh (acme/skills)')
    expect(md.indexOf('`z-workflow`')).toBeLessThan(md.indexOf('`a-workflow`'))
    expect(md).not.toContain(repo)

    expect(isRouterCatalogFresh(repo, skills, testMeta)).toBe(false)
    const first = syncRouterCatalog(repo, skills, testMeta)
    expect(first.changed).toBe(true)
    expect(isRouterCatalogFresh(repo, skills, testMeta)).toBe(true)
    const second = syncRouterCatalog(repo, skills, testMeta)
    expect(second.changed).toBe(false)
  })
})
