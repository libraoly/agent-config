import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { meta as baseMeta } from '../../meta.ts'
import { resolveAdapters } from '../lib/adapters.ts'
import { compileRules, stripYamlFrontmatter } from '../lib/rules-compiler.ts'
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

describe('rules-compiler', () => {
  it('strips accidental YAML frontmatter cleanly', () => {
    const input = '---\ntrigger: always_on\n---\n\n# Rule Body\nHello'
    const res = stripYamlFrontmatter(input)
    expect(res.stripped).toBe(true)
    expect(res.body).toBe('# Rule Body\nHello')
  })

  it('compiles common -> agent -> local/common -> local/agent in deterministic order without absolute paths', () => {
    const repo = makeTempDir('ac-rules-repo-')
    const home = makeTempDir('ac-rules-home-')

    mkdirSync(join(repo, 'rules/common'), { recursive: true })
    mkdirSync(join(repo, 'rules/agents'), { recursive: true })
    mkdirSync(join(repo, 'rules/local'), { recursive: true })

    writeFileSync(join(repo, 'rules/common/01-first.md'), '# Common First')
    writeFileSync(join(repo, 'rules/common/02-second.md'), '---\nfoo: bar\n---\n# Common Second')
    writeFileSync(join(repo, 'rules/agents/codex.md'), '# Codex Specific')
    writeFileSync(join(repo, 'rules/local/common.md'), '# Local Common')
    writeFileSync(join(repo, 'rules/local/codex.md'), '# Local Codex')

    const adapters = resolveAdapters(['antigravity', 'codex'], { homeDir: home })
    const compiled = compileRules(repo, baseMeta, adapters)

    const codex = compiled.find((c) => c.agentId === 'codex')!
    expect(codex.errors).toEqual([])
    expect(codex.warnings).toHaveLength(1)
    expect(codex.warnings[0]).toContain('02-second.md')

    const idx1 = codex.content.indexOf('# Common First')
    const idx2 = codex.content.indexOf('# Common Second')
    const idx3 = codex.content.indexOf('# Codex Specific')
    const idx4 = codex.content.indexOf('# Local Common')
    const idx5 = codex.content.indexOf('# Local Codex')

    expect(idx1).toBeGreaterThan(-1)
    expect(idx1).toBeLessThan(idx2)
    expect(idx2).toBeLessThan(idx3)
    expect(idx3).toBeLessThan(idx4)
    expect(idx4).toBeLessThan(idx5)
    expect(codex.content).not.toContain(repo)
    expect(codex.content).not.toContain(home)

    const diskContent = readFileSync(codex.outputPath, 'utf-8')
    expect(diskContent).toBe(codex.content)
  })

  it('warns at 80% budget and errors over 24,000 bytes for Antigravity', () => {
    const repo = makeTempDir('ac-budget-repo-')
    const home = makeTempDir('ac-budget-home-')
    mkdirSync(join(repo, 'rules/common'), { recursive: true })

    const testMeta: AgentConfigMeta = {
      ...baseMeta,
      agents: ['antigravity'],
    }
    const adapters = resolveAdapters(testMeta.agents, { homeDir: home })

    // ~20KB -> warn (> 80% of 24000)
    writeFileSync(join(repo, 'rules/common/00-core.md'), 'a'.repeat(20_000))
    const warnResult = compileRules(repo, testMeta, adapters)[0]
    expect(warnResult.errors).toEqual([])
    expect(warnResult.warnings).toHaveLength(1)

    // ~25KB -> error (> 24000)
    writeFileSync(join(repo, 'rules/common/00-core.md'), 'a'.repeat(25_000))
    const errResult = compileRules(repo, testMeta, adapters)[0]
    expect(errResult.errors).toHaveLength(1)
    expect(errResult.errors[0]).toContain('24000-byte limit')
  })
})
