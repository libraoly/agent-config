import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyLinks, readSyncState, unlinkManaged } from '../lib/linker.ts'
import { computeTreeHash } from '../lib/runtime-builder.ts'
import type { DesiredDir, DesiredFile, DesiredLink, SkillBundleFile } from '../lib/types.ts'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeBundle(
  dirPath: string,
  name: string,
  entries: Record<string, { text: string; mode?: number }>,
): DesiredDir {
  const files = new Map<string, SkillBundleFile>()
  for (const [rel, spec] of Object.entries(entries)) {
    files.set(rel, {
      content: Buffer.from(spec.text, 'utf-8'),
      mode: spec.mode ?? 0o644,
    })
  }
  return {
    kind: 'skill-bundle',
    name,
    dirPath,
    files,
    sha256: computeTreeHash(files),
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('linker', () => {
  it('creates links idempotently, backs up unmanaged files, and prunes only managed stale links', () => {
    const repo = makeTempDir('ac-link-repo-')
    const home = makeTempDir('ac-link-home-')

    const ruleTarget = join(repo, 'dist/rules/codex/AGENTS.md')
    const skillA = join(repo, 'skills/alpha')
    const skillB = join(repo, 'skills/beta')
    mkdirSync(join(repo, 'dist/rules/codex'), { recursive: true })
    mkdirSync(skillA, { recursive: true })
    mkdirSync(skillB, { recursive: true })
    writeFileSync(ruleTarget, '# Rules')

    const codexRuleLink = join(home, '.codex/AGENTS.md')
    const systemSkillDir = join(home, '.codex/skills/.system')
    mkdirSync(join(home, '.codex'), { recursive: true })
    mkdirSync(systemSkillDir, { recursive: true })
    writeFileSync(codexRuleLink, '# Preexisting manual rule')
    writeFileSync(join(systemSkillDir, 'keep.txt'), 'system')

    const linkA = join(home, '.agents/skills/alpha')
    const linkB = join(home, '.agents/skills/beta')

    const initialLinks: DesiredLink[] = [
      { kind: 'rule', agentId: 'codex', name: 'AGENTS.md', linkPath: codexRuleLink, targetPath: ruleTarget },
      { kind: 'skill', agentId: 'codex', name: 'alpha', linkPath: linkA, targetPath: skillA },
      { kind: 'skill', agentId: 'codex', name: 'beta', linkPath: linkB, targetPath: skillB },
    ]

    const dryRes = applyLinks(repo, initialLinks, { dryRun: true })
    expect(dryRes.actions.find((a) => a.linkPath === codexRuleLink)?.action).toBe(
      'backed-up-and-linked',
    )
    expect(lstatSync(codexRuleLink).isSymbolicLink()).toBe(false)
    expect(existsSync(linkA)).toBe(false)

    const fixedNow = new Date(2026, 10, 26, 22, 10, 0)
    const run1 = applyLinks(repo, initialLinks, { now: fixedNow })
    expect(run1.actions.find((a) => a.linkPath === codexRuleLink)?.action).toBe(
      'backed-up-and-linked',
    )
    const backupFile = join(home, '.codex/AGENTS.md.bak.20261126-221000')
    expect(readFileSync(backupFile, 'utf-8')).toBe('# Preexisting manual rule')
    expect(readlinkSync(codexRuleLink)).toBe(ruleTarget)
    expect(readlinkSync(linkA)).toBe(skillA)

    const run2 = applyLinks(repo, initialLinks)
    expect(run2.actions.every((a) => a.action === 'unchanged')).toBe(true)

    const reducedLinks = initialLinks.filter((l) => l.name !== 'beta')
    const run3 = applyLinks(repo, reducedLinks)
    expect(run3.actions.find((a) => a.linkPath === linkB)?.action).toBe('pruned')
    expect(existsSync(linkB)).toBe(false)
    expect(existsSync(join(systemSkillDir, 'keep.txt'))).toBe(true)

    const unlinked = unlinkManaged(repo)
    expect(unlinked.actions.filter((a) => a.action === 'pruned')).toHaveLength(2)
    expect(existsSync(codexRuleLink)).toBe(false)
    expect(existsSync(linkA)).toBe(false)
    expect(existsSync(backupFile)).toBe(true)
    expect(Object.keys(readSyncState(repo).links)).toHaveLength(0)
    expect(readdirSync(join(home, '.codex/skills'))).toContain('.system')
  })

  it('copies desiredFiles safely, upgrades from managed symlinks without spurious backup, and hash-checks unlink', () => {
    const repo = makeTempDir('ac-file-repo-')
    const home = makeTempDir('ac-file-home-')

    const legacyTarget = join(repo, 'dist/rules/codex/AGENTS.md')
    mkdirSync(join(repo, 'dist/rules/codex'), { recursive: true })
    writeFileSync(legacyTarget, '# Legacy symlinked rule')

    const codexRule = join(home, '.codex/AGENTS.md')
    const claudeRule = join(home, '.claude/CLAUDE.md')
    mkdirSync(join(home, '.codex'), { recursive: true })
    mkdirSync(join(home, '.claude'), { recursive: true })
    symlinkSync(legacyTarget, codexRule)
    writeFileSync(claudeRule, '# Manual user CLAUDE.md')

    mkdirSync(join(repo, 'dist'), { recursive: true })
    writeFileSync(
      join(repo, 'dist/state.json'),
      JSON.stringify({
        version: 1,
        links: {
          [codexRule]: {
            kind: 'rule',
            agentId: 'codex',
            name: 'AGENTS.md',
            targetPath: legacyTarget,
          },
        },
      }),
    )

    const desiredFiles: DesiredFile[] = [
      {
        kind: 'rule',
        agentId: 'claude-code',
        name: 'CLAUDE.md',
        filePath: claudeRule,
        content: '<!-- AUTO-GENERATED BY agent-config for claude-code -->\n# Claude v1\n',
      },
      {
        kind: 'rule',
        agentId: 'codex',
        name: 'AGENTS.md',
        filePath: codexRule,
        content: '<!-- AUTO-GENERATED BY agent-config for codex -->\n# Codex v1\n',
      },
    ]

    const fixedNow = new Date(2026, 10, 28, 11, 30, 0)
    const run1 = applyLinks(repo, [], { desiredFiles, now: fixedNow })
    expect(run1.actions.find((a) => a.linkPath === codexRule)?.action).toBe('updated')
    expect(run1.actions.find((a) => a.linkPath === claudeRule)?.action).toBe(
      'backed-up-and-written',
    )
    expect(lstatSync(codexRule).isSymbolicLink()).toBe(false)
    expect(lstatSync(claudeRule).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(home, '.claude/CLAUDE.md.bak.20261128-113000'), 'utf-8')).toBe(
      '# Manual user CLAUDE.md',
    )
    expect(readFileSync(codexRule, 'utf-8')).toContain('# Codex v1')
    expect(Object.keys(readSyncState(repo).links)).toHaveLength(0)

    const run2 = applyLinks(repo, [], { desiredFiles })
    expect(run2.actions.every((a) => a.action === 'unchanged')).toBe(true)

    writeFileSync(claudeRule, '# Hand-edited by user later')
    const unlinked = unlinkManaged(repo)
    expect(unlinked.actions.find((a) => a.linkPath === codexRule)?.action).toBe('pruned')
    expect(existsSync(codexRule)).toBe(false)
    expect(existsSync(claudeRule)).toBe(true)
    expect(readFileSync(claudeRule, 'utf-8')).toBe('# Hand-edited by user later')
  })

  it('copies desiredDirs safely into ~/.agents/skills, upgrades legacy symlinks, backs up unmanaged dirs, and preserves user sibling/modified dirs', () => {
    const repo = makeTempDir('ac-dir-repo-')
    const home = makeTempDir('ac-dir-home-')
    const skillsPool = join(home, '.agents/skills')

    const legacySkillSrc = join(repo, 'skills/skill-router')
    mkdirSync(legacySkillSrc, { recursive: true })
    writeFileSync(join(legacySkillSrc, 'SKILL.md'), '# legacy src')

    const routerDest = join(skillsPool, 'skill-router')
    const collisionDest = join(skillsPool, 'find-skills')
    const siblingDest = join(skillsPool, 'user-manual-skill')
    mkdirSync(collisionDest, { recursive: true })
    mkdirSync(siblingDest, { recursive: true })
    symlinkSync(legacySkillSrc, routerDest)
    writeFileSync(join(collisionDest, 'SKILL.md'), '# Unmanaged find-skills')
    writeFileSync(join(siblingDest, 'SKILL.md'), '# User manual skill')

    mkdirSync(join(repo, 'dist'), { recursive: true })
    writeFileSync(
      join(repo, 'dist/state.json'),
      JSON.stringify({
        version: 2,
        links: {
          [routerDest]: {
            kind: 'skill',
            agentId: 'codex',
            name: 'skill-router',
            targetPath: legacySkillSrc,
          },
        },
        files: {},
        dirs: {},
      }),
    )

    const desiredDirs: DesiredDir[] = [
      makeBundle(routerDest, 'skill-router', {
        'SKILL.md': { text: '# Router v1\n' },
        'l2/agents-md/GUIDE.md': { text: '# Agents MD L2\n' },
      }),
      makeBundle(collisionDest, 'find-skills', {
        'SKILL.md': { text: '# Find Skills v1\n' },
        'scripts/run.sh': { text: '#!/bin/sh\n', mode: 0o755 },
      }),
    ]
    chmodSync(join(collisionDest, 'SKILL.md'), 0o644)

    const fixedNow = new Date(2026, 10, 28, 11, 35, 0)
    const run1 = applyLinks(repo, [], { desiredDirs, now: fixedNow })
    expect(run1.actions.find((a) => a.linkPath === routerDest)?.action).toBe('updated')
    expect(run1.actions.find((a) => a.linkPath === collisionDest)?.action).toBe(
      'backed-up-and-written',
    )
    expect(lstatSync(routerDest).isSymbolicLink()).toBe(false)
    expect(lstatSync(routerDest).isDirectory()).toBe(true)
    expect(readFileSync(join(routerDest, 'l2/agents-md/GUIDE.md'), 'utf-8')).toBe('# Agents MD L2\n')
    expect(
      readFileSync(join(skillsPool, 'find-skills.bak.20261128-113500/SKILL.md'), 'utf-8'),
    ).toBe('# Unmanaged find-skills')
    expect(readFileSync(join(siblingDest, 'SKILL.md'), 'utf-8')).toBe('# User manual skill')

    const run2 = applyLinks(repo, [], { desiredDirs })
    expect(run2.actions.every((a) => a.action === 'unchanged')).toBe(true)

    writeFileSync(join(collisionDest, 'SKILL.md'), '# Modified by user')
    const unlinked = unlinkManaged(repo)
    expect(unlinked.actions.find((a) => a.linkPath === routerDest)?.action).toBe('pruned')
    expect(existsSync(routerDest)).toBe(false)
    expect(existsSync(collisionDest)).toBe(true)
    expect(readFileSync(join(collisionDest, 'SKILL.md'), 'utf-8')).toBe('# Modified by user')
    expect(existsSync(join(siblingDest, 'SKILL.md'))).toBe(true)
  })
})
