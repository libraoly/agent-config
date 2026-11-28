import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meta as baseMeta } from '../../meta.ts'
import { scanSkills } from '../lib/skill-scanner.ts'
import type { AgentConfigMeta } from '../lib/types.ts'

const tempDirs: string[] = []

function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ac-skills-repo-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('skill-scanner', () => {
  it('scans custom and external skills, resolves exposure and leaf docs, and applies overrides', () => {
    const repo = makeTempRepo()
    mkdirSync(join(repo, 'skills/skill-router'), { recursive: true })
    mkdirSync(join(repo, 'skills/my-workflow/references/nested'), { recursive: true })
    mkdirSync(join(repo, '.agents/skills/vue-best'), { recursive: true })

    writeFileSync(
      join(repo, 'skills/skill-router/SKILL.md'),
      '---\nname: skill-router\ndescription: Router skill\n---\n',
    )
    writeFileSync(
      join(repo, 'skills/my-workflow/SKILL.md'),
      '---\nname: my-workflow\ndescription: Custom workflow skill\n---\n\n# Body\n',
    )
    writeFileSync(join(repo, 'skills/my-workflow/references/guide.md'), '# Guide\n')
    writeFileSync(join(repo, 'skills/my-workflow/references/nested/extra.md'), '# Extra\n')
    writeFileSync(join(repo, 'skills/my-workflow/references/ignore.txt'), 'ignored')
    writeFileSync(
      join(repo, '.agents/skills/vue-best/SKILL.md'),
      '---\nname: vue-best\ndescription: External vue skill\n---\n\n# Vue\n',
    )
    writeFileSync(
      join(repo, 'skills-lock.json'),
      JSON.stringify({
        version: 2,
        skills: {
          'vue-best': {
            source: 'vuejs/skills',
            sourceType: 'github',
            computedHash: 'abc123',
          },
        },
      }),
    )

    const testMeta: AgentConfigMeta = {
      ...baseMeta,
      skills: {
        ...baseMeta.skills,
        overrides: {
          'my-workflow': { agents: ['claude-code'] },
          'vue-best': { exposure: 'direct' },
        },
      },
    }

    const res = scanSkills(repo, testMeta)
    expect(res.errors).toEqual([])
    expect(res.warnings).toEqual([])
    expect(res.skills).toHaveLength(3)

    const router = res.skills.find((s) => s.name === 'skill-router')!
    expect(router.exposure).toBe('direct')

    const custom = res.skills.find((s) => s.name === 'my-workflow')!
    expect(custom.origin).toBe('custom')
    expect(custom.exposure).toBe('routed')
    expect(custom.leafDocs).toEqual(['references/guide.md', 'references/nested/extra.md'])
    expect(custom.targetAgents).toEqual(['claude-code'])

    const ext = res.skills.find((s) => s.name === 'vue-best')!
    expect(ext.origin).toBe('external')
    expect(ext.exposure).toBe('direct')
    expect(ext.leafDocs).toEqual([])
    expect(ext.lockEntry?.source).toBe('vuejs/skills')
    expect(ext.targetAgents).toEqual(['antigravity', 'claude-code', 'codex'])
  })

  it('rejects setting the router skill exposure to routed', () => {
    const repo = makeTempRepo()
    mkdirSync(join(repo, 'skills/skill-router'), { recursive: true })
    writeFileSync(
      join(repo, 'skills/skill-router/SKILL.md'),
      '---\nname: skill-router\ndescription: Router skill\n---\n',
    )

    const testMeta: AgentConfigMeta = {
      ...baseMeta,
      skills: {
        ...baseMeta.skills,
        overrides: {
          'skill-router': { exposure: 'routed' },
        },
      },
    }

    const res = scanSkills(repo, testMeta)
    expect(res.errors).toHaveLength(1)
    expect(res.errors[0]).toContain('cannot use exposure "routed"')
  })

  it('reports invalid SKILL.md frontmatter and missing descriptions', () => {
    const repo = makeTempRepo()
    mkdirSync(join(repo, 'skills/bad-skill'), { recursive: true })
    writeFileSync(join(repo, 'skills/bad-skill/SKILL.md'), '# No frontmatter')

    const res = scanSkills(repo, baseMeta)
    expect(res.errors.length).toBeGreaterThan(0)
    expect(res.errors[0]).toContain('Missing YAML frontmatter')
  })

  it('handles collisions according to conflictPolicy (error vs custom-wins)', () => {
    const repo = makeTempRepo()
    mkdirSync(join(repo, 'skills/dup-skill'), { recursive: true })
    mkdirSync(join(repo, '.agents/skills/dup-skill'), { recursive: true })

    writeFileSync(
      join(repo, 'skills/dup-skill/SKILL.md'),
      '---\nname: dup-skill\ndescription: Custom version\n---\n',
    )
    writeFileSync(
      join(repo, '.agents/skills/dup-skill/SKILL.md'),
      '---\nname: dup-skill\ndescription: External version\n---\n',
    )

    const errRes = scanSkills(repo, baseMeta)
    expect(errRes.errors).toHaveLength(1)
    expect(errRes.errors[0]).toContain('collision')

    const customWinsMeta: AgentConfigMeta = {
      ...baseMeta,
      skills: {
        ...baseMeta.skills,
        conflictPolicy: 'custom-wins',
      },
    }
    const winRes = scanSkills(repo, customWinsMeta)
    expect(winRes.errors).toEqual([])
    expect(winRes.skills).toHaveLength(1)
    expect(winRes.skills[0].origin).toBe('custom')
    expect(winRes.skills[0].description).toBe('Custom version')
  })
})
