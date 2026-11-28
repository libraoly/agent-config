import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meta as baseMeta } from '../../meta.ts'
import {
  condenseSummary,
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
  it('renders deterministic categorized catalog for routed L2 skills with relative paths and leaf docs', () => {
    const repo = makeTempRepo()
    const skills: DiscoveredSkill[] = [
      {
        name: 'skill-router',
        dirPath: join(repo, 'skills/skill-router'),
        skillFilePath: join(repo, 'skills/skill-router/SKILL.md'),
        origin: 'custom',
        description: 'Router itself',
        enabled: true,
        exposure: 'direct',
        targetAgents: ['antigravity', 'claude-code', 'codex'],
        leafDocs: [],
      },
      {
        name: 'pinned-direct',
        dirPath: join(repo, '.agents/skills/pinned-direct'),
        skillFilePath: join(repo, '.agents/skills/pinned-direct/SKILL.md'),
        origin: 'external',
        description: 'Direct L1 skill should not appear in router catalog',
        enabled: true,
        exposure: 'direct',
        targetAgents: ['antigravity', 'claude-code', 'codex'],
        leafDocs: [],
      },
      {
        name: 'z-workflow',
        dirPath: join(repo, 'skills/z-workflow'),
        skillFilePath: join(repo, 'skills/z-workflow/SKILL.md'),
        origin: 'custom',
        description: 'Handles A | B',
        enabled: true,
        exposure: 'routed',
        targetAgents: ['codex'],
        leafDocs: ['references/checklist.md'],
      },
      {
        name: 'a-workflow',
        dirPath: join(repo, '.agents/skills/a-workflow'),
        skillFilePath: join(repo, '.agents/skills/a-workflow/SKILL.md'),
        origin: 'external',
        description:
          'First concise sentence about alpha workflow. Second verbose sentence that explains many extra triggering conditions, optional arguments, and edge cases in excessive detail.',
        enabled: true,
        exposure: 'routed',
        targetAgents: ['antigravity', 'claude-code', 'codex'],
        leafDocs: [],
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
          'z-workflow': {
            category: 'workflow',
            priority: 20,
            triggers: ['pr', 'review'],
            summary: 'Custom concise | summary',
          },
          'a-workflow': { category: 'workflow', priority: 10 },
        },
      },
    }

    const md = renderRouterCatalog(skills, testMeta)
    expect(md).not.toContain('| `skill-router` |')
    expect(md).not.toContain('| `pinned-direct` |')
    expect(md).toContain('- **Routable L2 Skills**: 2 (custom: 1, external: 1)')
    expect(md).toContain('`../l2/<name>/GUIDE.md`')
    expect(md).toContain('| Skill | Triggers | Agents | Summary | Entry (`GUIDE.md`) | Leaf Docs |')
    expect(md).toContain('Custom concise \\| summary')
    expect(md).toContain('First concise sentence about alpha workflow.')
    expect(md).not.toContain('Second verbose sentence')
    expect(md).toContain('`../l2/z-workflow/GUIDE.md`')
    expect(md).toContain('`references/checklist.md`')
    expect(md).toContain('`../l2/a-workflow/GUIDE.md`')
    expect(md.indexOf('`z-workflow`')).toBeLessThan(md.indexOf('`a-workflow`'))
    expect(md).not.toContain(repo)

    expect(condenseSummary('Short text.', 50)).toBe('Short text.')
    expect(
      condenseSummary('One very long sentence without punctuation until well past the limit of characters', 35),
    ).toMatch(/\.\.\.$/)

    expect(isRouterCatalogFresh(repo, skills, testMeta)).toBe(false)
    const first = syncRouterCatalog(repo, skills, testMeta)
    expect(first.changed).toBe(true)
    expect(isRouterCatalogFresh(repo, skills, testMeta)).toBe(true)
    const second = syncRouterCatalog(repo, skills, testMeta)
    expect(second.changed).toBe(false)
  })
})
