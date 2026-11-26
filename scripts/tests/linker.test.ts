import {
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyLinks, readSyncState, unlinkManaged } from '../lib/linker.ts'
import type { DesiredLink } from '../lib/types.ts'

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

    // Pre-existing unmanaged file & unmanaged sibling directory (.system)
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

    // Dry-run must leave filesystem untouched
    const dryRes = applyLinks(repo, initialLinks, { dryRun: true })
    expect(dryRes.actions.find((a) => a.linkPath === codexRuleLink)?.action).toBe(
      'backed-up-and-linked',
    )
    expect(lstatSync(codexRuleLink).isSymbolicLink()).toBe(false)
    expect(existsSync(linkA)).toBe(false)

    // Real run
    const fixedNow = new Date(2026, 10, 26, 22, 10, 0)
    const run1 = applyLinks(repo, initialLinks, { now: fixedNow })
    expect(run1.actions.find((a) => a.linkPath === codexRuleLink)?.action).toBe(
      'backed-up-and-linked',
    )
    const backupFile = join(home, '.codex/AGENTS.md.bak.20261126-221000')
    expect(readFileSync(backupFile, 'utf-8')).toBe('# Preexisting manual rule')
    expect(readlinkSync(codexRuleLink)).toBe(ruleTarget)
    expect(readlinkSync(linkA)).toBe(skillA)

    // Idempotent second run
    const run2 = applyLinks(repo, initialLinks)
    expect(run2.actions.every((a) => a.action === 'unchanged')).toBe(true)

    // Remove beta from desired links -> only beta symlink is pruned
    const reducedLinks = initialLinks.filter((l) => l.name !== 'beta')
    const run3 = applyLinks(repo, reducedLinks)
    expect(run3.actions.find((a) => a.linkPath === linkB)?.action).toBe('pruned')
    expect(existsSync(linkB)).toBe(false)
    expect(existsSync(join(systemSkillDir, 'keep.txt'))).toBe(true)

    // Unlink all managed symlinks
    const unlinked = unlinkManaged(repo)
    expect(unlinked.actions.filter((a) => a.action === 'pruned')).toHaveLength(2)
    expect(existsSync(codexRuleLink)).toBe(false)
    expect(existsSync(linkA)).toBe(false)
    expect(existsSync(backupFile)).toBe(true)
    expect(Object.keys(readSyncState(repo).links)).toHaveLength(0)
    expect(readdirSync(join(home, '.codex/skills'))).toContain('.system')
  })
})
