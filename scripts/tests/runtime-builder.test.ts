import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meta as baseMeta } from '../../meta.ts'
import { resolveCanonicalSkillsDir } from '../lib/adapters.ts'
import {
  buildDesiredSkillBundles,
  findNestedSkillManifests,
  isSkillBundleFresh,
  writeCleanDirectory,
} from '../lib/runtime-builder.ts'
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

describe('runtime-builder', () => {
  it('builds per-skill bundles for ~/.agents/skills with custom + external L2 skills in skill-router/l2/GUIDE.md', () => {
    const repo = makeTempDir('ac-rb-repo-')
    const home = makeTempDir('ac-rb-home-')
    const canonicalSkillsDir = resolveCanonicalSkillsDir({ homeDir: home })

    mkdirSync(join(repo, 'skills/skill-router/references'), { recursive: true })
    mkdirSync(join(repo, 'skills/custom-l2/references'), { recursive: true })
    mkdirSync(join(repo, '.agents/skills/direct-tool/scripts'), { recursive: true })
    mkdirSync(join(repo, '.agents/skills/ext-l2/references'), { recursive: true })

    writeFileSync(
      join(repo, 'skills/skill-router/SKILL.md'),
      '---\nname: skill-router\ndescription: Router\n---\n',
    )
    writeFileSync(join(repo, 'skills/skill-router/references/catalog.md'), '# stale placeholder')
    writeFileSync(
      join(repo, 'skills/custom-l2/SKILL.md'),
      '---\nname: custom-l2\ndescription: Custom L2 skill\n---\n# Custom L2\n',
    )
    writeFileSync(join(repo, 'skills/custom-l2/references/guide.md'), '# Custom Ref\n')
    writeFileSync(
      join(repo, '.agents/skills/direct-tool/SKILL.md'),
      '---\nname: direct-tool\ndescription: Direct L1 tool\n---\n',
    )
    const scriptPath = join(repo, '.agents/skills/direct-tool/scripts/run.sh')
    writeFileSync(scriptPath, '#!/bin/sh\necho ok\n')
    chmodSync(scriptPath, 0o755)
    writeFileSync(
      join(repo, '.agents/skills/ext-l2/SKILL.md'),
      '---\nname: ext-l2\ndescription: External L2 skill\n---\n# Ext L2\n',
    )
    writeFileSync(join(repo, '.agents/skills/ext-l2/references/api.md'), '# Ext Ref\n')
    writeFileSync(
      join(repo, 'skills-lock.json'),
      JSON.stringify({
        version: 2,
        skills: {
          'ext-l2': { source: 'acme/l2', sourceType: 'github', computedHash: 'h1' },
          'direct-tool': { source: 'acme/direct', sourceType: 'github', computedHash: 'h2' },
        },
      }),
    )

    const testMeta: AgentConfigMeta = {
      ...baseMeta,
      skills: {
        ...baseMeta.skills,
        enabled: true,
        overrides: {
          'direct-tool': { exposure: 'direct' },
        },
      },
    }

    const scan = scanSkills(repo, testMeta)
    expect(scan.errors).toEqual([])

    const built = buildDesiredSkillBundles(repo, canonicalSkillsDir, scan.skills, testMeta)
    expect(built.directCount).toBe(2)
    expect(built.l2Count).toBe(2)
    expect(built.dirs.map((d) => d.name)).toEqual(['direct-tool', 'skill-router'])

    const directBundle = built.dirs.find((d) => d.name === 'direct-tool')!
    const routerBundle = built.dirs.find((d) => d.name === 'skill-router')!

    expect(directBundle.files.get('scripts/run.sh')?.mode).toBe(0o755)
    expect(routerBundle.files.has('SKILL.md')).toBe(true)
    expect(routerBundle.files.has('l2/custom-l2/SKILL.md')).toBe(false)
    expect(routerBundle.files.has('l2/ext-l2/SKILL.md')).toBe(false)
    expect(routerBundle.files.get('l2/custom-l2/GUIDE.md')?.content.toString('utf-8')).toContain(
      '# Custom L2',
    )
    expect(routerBundle.files.get('l2/ext-l2/GUIDE.md')?.content.toString('utf-8')).toContain(
      '# Ext L2',
    )
    const builtCatalog = routerBundle.files.get('references/catalog.md')!.content.toString('utf-8')
    expect(builtCatalog).toContain('`../l2/custom-l2/GUIDE.md`')
    expect(builtCatalog).toContain('`../l2/ext-l2/GUIDE.md`')
    expect(builtCatalog).not.toContain('| `direct-tool` |')

    expect(isSkillBundleFresh(directBundle)).toBe(false)
    expect(isSkillBundleFresh(routerBundle)).toBe(false)

    mkdirSync(join(canonicalSkillsDir, 'unmanaged-sibling'), { recursive: true })
    writeFileSync(join(canonicalSkillsDir, 'unmanaged-sibling/SKILL.md'), '# Unmanaged')

    writeCleanDirectory(directBundle.dirPath, directBundle.files)
    writeCleanDirectory(routerBundle.dirPath, routerBundle.files)
    expect(isSkillBundleFresh(directBundle)).toBe(true)
    expect(isSkillBundleFresh(routerBundle)).toBe(true)
    expect(existsSync(join(canonicalSkillsDir, 'unmanaged-sibling/SKILL.md'))).toBe(true)
  })

  it('detects nested SKILL.md manifests inside routed L2 skills', () => {
    const repo = makeTempDir('ac-rb-nested-repo-')
    mkdirSync(join(repo, 'skills/nested-l2/sub'), { recursive: true })
    writeFileSync(
      join(repo, 'skills/nested-l2/SKILL.md'),
      '---\nname: nested-l2\ndescription: Has nested manifest\n---\n',
    )
    writeFileSync(join(repo, 'skills/nested-l2/sub/SKILL.md'), '# Nested')
    writeFileSync(join(repo, 'skills-lock.json'), JSON.stringify({ version: 2, skills: {} }))

    const scan = scanSkills(repo, {
      ...baseMeta,
      skills: { ...baseMeta.skills, enabled: true },
    })
    expect(findNestedSkillManifests(scan.skills)).toEqual([
      { skillName: 'nested-l2', relPath: 'sub/SKILL.md' },
    ])
  })
})
