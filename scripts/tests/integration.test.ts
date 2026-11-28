import {
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meta as baseMeta } from '../../meta.ts'
import { resolveAdapters, resolveCanonicalSkillsDir } from '../lib/adapters.ts'
import { runDoctor } from '../lib/doctor.ts'
import { applyLinks, buildDesiredFiles, buildDesiredLinks, unlinkManaged } from '../lib/linker.ts'
import { syncRouterCatalog } from '../lib/router-generator.ts'
import { compileRules } from '../lib/rules-compiler.ts'
import { buildDesiredSkillBundles } from '../lib/runtime-builder.ts'
import { scanSkills } from '../lib/skill-scanner.ts'
import type { AgentConfigMeta } from '../lib/types.ts'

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
  it('copies rules and canonical ~/.agents/skills/ bundles, skips codex self-symlinks, preserves unmanaged siblings, and handles exposure switch -> unlink', () => {
    const repo = makeTempDir('ac-e2e-repo-')
    const home = makeTempDir('ac-e2e-home-')

    mkdirSync(join(repo, 'rules/common'), { recursive: true })
    mkdirSync(join(repo, 'rules/agents'), { recursive: true })
    mkdirSync(join(repo, 'skills/skill-router'), { recursive: true })
    mkdirSync(join(repo, 'skills/meta-tool'), { recursive: true })
    mkdirSync(join(repo, 'skills/git-helper/references'), { recursive: true })
    mkdirSync(join(repo, '.agents/skills/ext-domain/references'), { recursive: true })

    writeFileSync(join(repo, 'rules/common/00-core.md'), '# Core')
    writeFileSync(join(repo, 'rules/agents/antigravity.md'), '# AGY')
    writeFileSync(
      join(repo, 'skills/skill-router/SKILL.md'),
      '---\nname: skill-router\ndescription: Router skill\n---\n',
    )
    writeFileSync(
      join(repo, 'skills/meta-tool/SKILL.md'),
      '---\nname: meta-tool\ndescription: Direct meta skill\n---\n',
    )
    writeFileSync(
      join(repo, 'skills/git-helper/SKILL.md'),
      '---\nname: git-helper\ndescription: Git helper skill\n---\n',
    )
    writeFileSync(join(repo, 'skills/git-helper/references/tips.md'), '# Git Tips\n')
    writeFileSync(
      join(repo, '.agents/skills/ext-domain/SKILL.md'),
      '---\nname: ext-domain\ndescription: External domain skill\n---\n',
    )
    writeFileSync(join(repo, '.agents/skills/ext-domain/references/patterns.md'), '# Patterns\n')
    writeFileSync(
      join(repo, 'skills-lock.json'),
      JSON.stringify({
        version: 2,
        skills: {
          'ext-domain': {
            source: 'acme/domain',
            sourceType: 'github',
            computedHash: 'hash123',
          },
        },
      }),
    )

    const canonicalSkillsDir = resolveCanonicalSkillsDir({ homeDir: home })
    const userSiblingDir = join(canonicalSkillsDir, 'user-manual-skill')
    mkdirSync(userSiblingDir, { recursive: true })
    writeFileSync(join(userSiblingDir, 'SKILL.md'), '# Unmanaged user skill')

    const testMeta: AgentConfigMeta = {
      ...baseMeta,
      skills: {
        ...baseMeta.skills,
        enabled: true,
        overrides: {
          'meta-tool': { exposure: 'direct' },
        },
      },
      router: {
        ...baseMeta.router,
        routing: {
          'git-helper': {
            category: 'workflow',
            triggers: ['git', 'rebase'],
            priority: 10,
            summary: 'Git workflow helper.',
          },
          'ext-domain': {
            category: 'backend',
            triggers: ['domain'],
            priority: 5,
          },
        },
      },
    }

    const adapters = resolveAdapters(testMeta.agents, { homeDir: home })
    const compiled = compileRules(repo, testMeta, adapters)
    const scan1 = scanSkills(repo, testMeta)
    syncRouterCatalog(repo, scan1.skills, testMeta)
    const bundle1 = buildDesiredSkillBundles(repo, canonicalSkillsDir, scan1.skills, testMeta)
    const desiredLinks1 = buildDesiredLinks(adapters, scan1.skills, { canonicalSkillsDir })
    applyLinks(repo, desiredLinks1, {
      desiredFiles: buildDesiredFiles(compiled),
      desiredDirs: bundle1.dirs,
    })

    const agyRule = join(home, '.gemini/config/AGENTS.md')
    expect(lstatSync(agyRule).isSymbolicLink()).toBe(false)
    expect(lstatSync(agyRule).isFile()).toBe(true)
    expect(readFileSync(agyRule, 'utf-8')).toContain('# AGY')

    const canonicalRouter = join(canonicalSkillsDir, 'skill-router')
    const canonicalMetaTool = join(canonicalSkillsDir, 'meta-tool')
    expect(lstatSync(canonicalRouter).isSymbolicLink()).toBe(false)
    expect(lstatSync(canonicalRouter).isDirectory()).toBe(true)
    expect(lstatSync(canonicalMetaTool).isSymbolicLink()).toBe(false)
    expect(lstatSync(canonicalMetaTool).isDirectory()).toBe(true)

    expect(desiredLinks1.some((l) => l.agentId === 'codex')).toBe(false)
    expect(readlinkSync(join(home, '.claude/skills/skill-router'))).toBe(canonicalRouter)
    expect(readlinkSync(join(home, '.gemini/config/skills/skill-router'))).toBe(canonicalRouter)
    expect(readlinkSync(join(home, '.claude/skills/meta-tool'))).toBe(canonicalMetaTool)
    expect(readlinkSync(join(home, '.gemini/config/skills/meta-tool'))).toBe(canonicalMetaTool)

    expect(existsSync(join(home, '.claude/skills/git-helper'))).toBe(false)
    expect(existsSync(join(canonicalSkillsDir, 'git-helper'))).toBe(false)
    expect(existsSync(join(canonicalSkillsDir, 'ext-domain'))).toBe(false)
    expect(existsSync(join(canonicalRouter, 'l2/git-helper/SKILL.md'))).toBe(false)
    expect(existsSync(join(canonicalRouter, 'l2/ext-domain/SKILL.md'))).toBe(false)
    expect(existsSync(join(canonicalRouter, 'l2/git-helper/GUIDE.md'))).toBe(true)
    expect(existsSync(join(canonicalRouter, 'l2/git-helper/references/tips.md'))).toBe(true)
    expect(existsSync(join(canonicalRouter, 'l2/ext-domain/GUIDE.md'))).toBe(true)
    expect(existsSync(join(canonicalRouter, 'l2/ext-domain/references/patterns.md'))).toBe(true)
    expect(readFileSync(join(userSiblingDir, 'SKILL.md'), 'utf-8')).toBe('# Unmanaged user skill')

    const committedCatalog = readFileSync(join(repo, testMeta.router.catalogPath), 'utf-8')
    expect(committedCatalog).toContain('`../l2/git-helper/GUIDE.md`')
    expect(committedCatalog).toContain('`../l2/ext-domain/GUIDE.md`')
    expect(committedCatalog).toContain('`references/tips.md`')
    expect(committedCatalog).not.toContain('| `meta-tool` |')
    expect(committedCatalog).not.toContain(repo)
    expect(readFileSync(join(canonicalRouter, 'references/catalog.md'), 'utf-8')).toBe(
      committedCatalog,
    )

    const report1 = runDoctor(repo, testMeta, { homeDir: home })
    expect(report1.ok).toBe(true)
    expect(report1.warnCount).toBe(0)

    writeFileSync(join(canonicalRouter, 'l2/git-helper/GUIDE.md'), '# Tampered')
    const staleSkillsReport = runDoctor(repo, testMeta, { homeDir: home })
    expect(staleSkillsReport.ok).toBe(false)
    expect(
      staleSkillsReport.checks.some((c) => c.id === 'skill-bundle:skill-router' && c.level === 'fail'),
    ).toBe(true)
    applyLinks(repo, desiredLinks1, {
      desiredFiles: buildDesiredFiles(compiled),
      desiredDirs: bundle1.dirs,
    })

    writeFileSync(join(home, '.codex/AGENTS.md'), '# Tampered rule')
    const staleRulesReport = runDoctor(repo, testMeta, { homeDir: home })
    expect(staleRulesReport.ok).toBe(false)
    expect(
      staleRulesReport.checks.some((c) => c.id === 'rule-file:codex:AGENTS.md' && c.level === 'fail'),
    ).toBe(true)
    applyLinks(repo, desiredLinks1, {
      desiredFiles: buildDesiredFiles(compiled),
      desiredDirs: bundle1.dirs,
    })

    writeFileSync(join(home, '.gemini/GEMINI.md'), '# Stray shadow rule')
    const report2 = runDoctor(repo, testMeta, { homeDir: home })
    expect(report2.ok).toBe(true)
    expect(report2.warnCount).toBe(1)

    const routedMeta: AgentConfigMeta = {
      ...testMeta,
      skills: {
        ...testMeta.skills,
        overrides: {},
      },
    }
    const scan2 = scanSkills(repo, routedMeta)
    syncRouterCatalog(repo, scan2.skills, routedMeta)
    const bundle2 = buildDesiredSkillBundles(repo, canonicalSkillsDir, scan2.skills, routedMeta)
    applyLinks(repo, buildDesiredLinks(adapters, scan2.skills, { canonicalSkillsDir }), {
      desiredFiles: buildDesiredFiles(compiled),
      desiredDirs: bundle2.dirs,
    })

    expect(existsSync(join(home, '.claude/skills/meta-tool'))).toBe(false)
    expect(existsSync(canonicalMetaTool)).toBe(false)
    expect(existsSync(join(canonicalRouter, 'l2/meta-tool/GUIDE.md'))).toBe(true)
    expect(readFileSync(join(repo, routedMeta.router.catalogPath), 'utf-8')).toContain('`meta-tool`')
    expect(runDoctor(repo, routedMeta, { homeDir: home }).ok).toBe(true)

    unlinkManaged(repo)
    expect(existsSync(join(home, '.gemini/config/AGENTS.md'))).toBe(false)
    expect(existsSync(join(home, '.claude/skills/skill-router'))).toBe(false)
    expect(existsSync(canonicalRouter)).toBe(false)
    expect(existsSync(join(userSiblingDir, 'SKILL.md'))).toBe(true)
    expect(existsSync(join(home, '.gemini/GEMINI.md'))).toBe(true)
  })

  it('prunes only managed skill bundles from ~/.agents/skills/ and keeps rules + unmanaged siblings when skills.enabled is false', () => {
    const repo = makeTempDir('ac-rules-only-repo-')
    const home = makeTempDir('ac-rules-only-home-')

    mkdirSync(join(repo, 'rules/common'), { recursive: true })
    mkdirSync(join(repo, 'rules/agents'), { recursive: true })
    mkdirSync(join(repo, 'skills/skill-router'), { recursive: true })

    writeFileSync(join(repo, 'rules/common/00-core.md'), '# Core')
    writeFileSync(join(repo, 'rules/common/10-skill-routing.md'), '# Skill Routing')
    writeFileSync(join(repo, 'rules/agents/codex.md'), '# Codex')
    writeFileSync(
      join(repo, 'skills/skill-router/SKILL.md'),
      '---\nname: skill-router\ndescription: Router skill\n---\n',
    )
    writeFileSync(join(repo, 'skills-lock.json'), JSON.stringify({ version: 2, skills: {} }))

    const canonicalSkillsDir = resolveCanonicalSkillsDir({ homeDir: home })
    const userSiblingDir = join(canonicalSkillsDir, 'user-manual-skill')
    mkdirSync(userSiblingDir, { recursive: true })
    writeFileSync(join(userSiblingDir, 'SKILL.md'), '# Keep me')

    const enabledMeta: AgentConfigMeta = {
      ...baseMeta,
      agents: ['antigravity', 'codex'],
      skills: { ...baseMeta.skills, enabled: true },
    }
    const adapters = resolveAdapters(enabledMeta.agents, { homeDir: home })

    const compiled1 = compileRules(repo, enabledMeta, adapters)
    const scan1 = scanSkills(repo, enabledMeta)
    syncRouterCatalog(repo, scan1.skills, enabledMeta)
    const bundle1 = buildDesiredSkillBundles(repo, canonicalSkillsDir, scan1.skills, enabledMeta)
    applyLinks(repo, buildDesiredLinks(adapters, scan1.skills, { canonicalSkillsDir }), {
      desiredFiles: buildDesiredFiles(compiled1),
      desiredDirs: bundle1.dirs,
    })
    expect(existsSync(join(canonicalSkillsDir, 'skill-router/SKILL.md'))).toBe(true)
    expect(existsSync(join(home, '.gemini/config/skills/skill-router'))).toBe(true)
    expect(readFileSync(join(home, '.codex/AGENTS.md'), 'utf-8')).toContain('# Skill Routing')

    const disabledMeta: AgentConfigMeta = {
      ...enabledMeta,
      skills: { ...enabledMeta.skills, enabled: false },
    }
    const compiled2 = compileRules(repo, disabledMeta, adapters)
    applyLinks(repo, buildDesiredLinks(adapters, [], { canonicalSkillsDir }), {
      desiredFiles: buildDesiredFiles(compiled2),
      desiredDirs: [],
    })

    expect(existsSync(join(canonicalSkillsDir, 'skill-router'))).toBe(false)
    expect(existsSync(join(home, '.gemini/config/skills/skill-router'))).toBe(false)
    expect(readFileSync(join(userSiblingDir, 'SKILL.md'), 'utf-8')).toBe('# Keep me')

    const codexRule = join(home, '.codex/AGENTS.md')
    expect(lstatSync(codexRule).isSymbolicLink()).toBe(false)
    expect(lstatSync(codexRule).isFile()).toBe(true)
    expect(readFileSync(codexRule, 'utf-8')).not.toContain('# Skill Routing')

    const report = runDoctor(repo, disabledMeta, { homeDir: home })
    expect(report.ok).toBe(true)
    expect(report.warnCount).toBe(0)
    expect(report.checks.some((c) => c.id === 'skills:disabled' && c.level === 'pass')).toBe(true)
  })
})
