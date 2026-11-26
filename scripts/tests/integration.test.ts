import { existsSync, mkdtempSync, mkdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meta as baseMeta } from '../../meta.ts'
import { resolveAdapters } from '../lib/adapters.ts'
import { runDoctor } from '../lib/doctor.ts'
import { applyLinks, buildDesiredLinks, unlinkManaged } from '../lib/linker.ts'
import { syncRouterCatalog } from '../lib/router-generator.ts'
import { compileRules } from '../lib/rules-compiler.ts'
import { scanSkills } from '../lib/skill-scanner.ts'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('end-to-end sync and doctor', () => {
  it('runs full sync -> doctor -> shadow warning -> skill removal -> unlink lifecycle', () => {
    const repo = makeTempDir('ac-e2e-repo-')
    const home = makeTempDir('ac-e2e-home-')

    mkdirSync(join(repo, 'rules/common'), { recursive: true })
    mkdirSync(join(repo, 'rules/agents'), { recursive: true })
    mkdirSync(join(repo, 'skills/skill-router'), { recursive: true })
    mkdirSync(join(repo, 'skills/git-helper'), { recursive: true })

    writeFileSync(join(repo, 'rules/common/00-core.md'), '# Core')
    writeFileSync(join(repo, 'rules/agents/antigravity.md'), '# AGY')
    writeFileSync(
      join(repo, 'skills/skill-router/SKILL.md'),
      '---\nname: skill-router\ndescription: Router skill\n---\n',
    )
    writeFileSync(
      join(repo, 'skills/git-helper/SKILL.md'),
      '---\nname: git-helper\ndescription: Git helper skill\n---\n',
    )
    writeFileSync(join(repo, 'skills-lock.json'), JSON.stringify({ version: 2, skills: {} }))

    const adapters = resolveAdapters(baseMeta.agents, { homeDir: home })
    const compiled = compileRules(repo, baseMeta, adapters)
    const scan1 = scanSkills(repo, baseMeta)
    syncRouterCatalog(repo, scan1.skills, baseMeta)
    applyLinks(repo, buildDesiredLinks(adapters, compiled, scan1.skills))

    expect(readlinkSync(join(home, '.gemini/config/AGENTS.md'))).toBe(
      join(repo, 'dist/rules/antigravity/AGENTS.md'),
    )
    expect(readlinkSync(join(home, '.claude/skills/git-helper'))).toBe(
      join(repo, 'skills/git-helper'),
    )
    expect(readlinkSync(join(home, '.agents/skills/git-helper'))).toBe(
      join(repo, 'skills/git-helper'),
    )

    const report1 = runDoctor(repo, baseMeta, { homeDir: home })
    expect(report1.ok).toBe(true)
    expect(report1.warnCount).toBe(0)

    // Add shadow file -> doctor warns
    writeFileSync(join(home, '.gemini/GEMINI.md'), '# Stray shadow rule')
    const report2 = runDoctor(repo, baseMeta, { homeDir: home })
    expect(report2.ok).toBe(true)
    expect(report2.warnCount).toBe(1)

    // Remove git-helper and resync -> stale symlinks pruned and catalog updated
    rmSync(join(repo, 'skills/git-helper'), { recursive: true, force: true })
    const scan2 = scanSkills(repo, baseMeta)
    syncRouterCatalog(repo, scan2.skills, baseMeta)
    applyLinks(repo, buildDesiredLinks(adapters, compiled, scan2.skills))

    expect(existsSync(join(home, '.claude/skills/git-helper'))).toBe(false)
    expect(existsSync(join(home, '.agents/skills/git-helper'))).toBe(false)
    expect(runDoctor(repo, baseMeta, { homeDir: home }).ok).toBe(true)

    // Unlink cleans up managed symlinks
    unlinkManaged(repo)
    expect(existsSync(join(home, '.gemini/config/AGENTS.md'))).toBe(false)
    expect(existsSync(join(home, '.gemini/GEMINI.md'))).toBe(true)
  })
})
