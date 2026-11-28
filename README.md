# agent-config

**One Git repository for your personal AI coding agent baseline** — layered global rules (`AGENTS.md` / `CLAUDE.md`) copied directly to each Agent's native config path, plus an optional L1/L2 [`skill-router`](skills/skill-router) bundle deployed into `~/.agents/skills/` and backed by [`skills.sh`](https://skills.sh/).

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node >=22.20](https://img.shields.io/badge/Node-%3E%3D22.20-brightgreen.svg)](https://nodejs.org/)
[![Agent Skills](https://img.shields.io/badge/Agent%20Skills-Open%20Standard-orange.svg)](https://agentskills.io/home)

> [!IMPORTANT]
> Global rules and skills are decoupled via `skills.enabled` in [meta.ts](meta.ts). Rules contain zero skill-routing boilerplate and are copied as regular files to each Agent's native global path. When `skills.enabled` is turned on, L1 `direct` skills and `skill-router` (bundling all custom and external `routed` L2 skills under `l2/<name>/GUIDE.md`) are copied per-skill into `~/.agents/skills/`—keeping team repositories clean and user-installed skills untouched.

## Why `agent-config`?

- **Single source of truth across Agents**: Maintain one layered rule set and skill manifest instead of letting `~/.gemini`, `~/.claude`, and `~/.codex` drift out of sync.
- **Zero project repo noise**: Personal preferences and community skills apply at user level without adding `.agents/`, `.claude/`, or `skills-lock.json` to team repositories; project-local rules and skills always keep higher precedence.
- **No L1 Skill Rot or rule bloat**: Global rules stay lean; when skills are enabled, `skill-router` exposes only a tiny L1 footprint and loads at most 1 L2 `GUIDE.md` + 1–2 `references/*.md` leaf docs on demand.

## Architecture & Data Flow

```mermaid
flowchart LR
  subgraph Rules["Rules (Direct Copy)"]
    R_SRC["rules/common + rules/agents + rules/local"] --> R_COMP["rules-compiler.ts"]
    R_COMP --> R_OUT["~/.gemini/config/AGENTS.md, ~/.claude/CLAUDE.md, ~/.codex/AGENTS.md"]
  end

  subgraph Skills["Skills (Optional via meta.skills.enabled)"]
    S_SRC["skills/ (custom) + .agents/skills/ (skills.sh)"] --> S_SCAN["skill-scanner.ts"]
    S_SCAN --> S_CAT["catalog.md (../l2/name/GUIDE.md)"]
    S_SCAN --> S_POOL["~/.agents/skills/: direct L1 + skill-router/l2/name/GUIDE.md"]
    S_POOL -- "native" --> CDX["Codex"]
    S_POOL -- "1-hop symlink" --> OTHER["Antigravity / Claude Code / ..."]
  end
```

## Quick Start

> Prerequisites: Node `>= 22.20.0`, Git, `pnpm`.

```bash
git clone https://github.com/libraoly/agent-config.git
cd agent-config
pnpm install
pnpm setup
```

`pnpm setup` runs three steps in order:
1. `ext:restore`: Restores third-party skills into `.agents/skills/` from [skills-lock.json](skills-lock.json) and `external` in [meta.ts](meta.ts) (skipped when `skills.enabled = false`).
2. `sync`: Compiles three-layer rules and copies them directly to each Agent's global rule path; when `skills.enabled !== false`, regenerates [catalog.md](skills/skill-router/references/catalog.md), copies L1/L2 bundles into `~/.agents/skills/`, and creates 1-hop symlinks for non-Codex Agents.
3. `doctor`: Verifies copied rule files, byte budgets, shadow rule conflicts, and (when skills are enabled) lockfile parity, catalog freshness, `~/.agents/skills/` tree hashes, and symlinks.

### Preview & Rollback

```bash
pnpm sync --dry-run   # Preview rule writes, bundle changes, and symlink updates
pnpm unlink           # Safely remove SHA-256-tracked rule files, bundles, and symlinks
```

### Make It Yours

1. Fork or clone this repository and install dependencies with `pnpm install`.
2. Edit [meta.ts](meta.ts) to choose enabled `agents`, toggle `skills.enabled`, or declare default `skills.sh` packages under `external`.
3. Customize `rules/common/` and `rules/agents/` for your engineering baseline and per-tool preferences.
4. Scaffold custom skills with `pnpm new-skill <name>`, or install community skills with `pnpm ext:add <owner/repo> --skill <name>`.
5. Run `pnpm sync && pnpm check` to deploy and verify.

## Global Rules

Three-layer compilation pipeline: `rules/common/*.md` -> `rules/agents/<agent>.md` -> `rules/local/*.md` for optional machine-local overrides. Compiled rules are copied directly as regular files to each enabled Agent's global rule path and tracked by SHA-256 in `dist/state.json`. The compiler strips accidental YAML frontmatter and enforces per-tool byte caps (Antigravity warns at 80% and fails at 100% of `24,000` bytes).

| Layer | File | Description |
| :--- | :--- | :--- |
| Common | [00-core.md](rules/common/00-core.md) | Language preference, minimal diff, self-explanatory output, verification discipline, and safety boundaries |
| Antigravity | [antigravity.md](rules/agents/antigravity.md) | Progressive disclosure, Artifacts/Planning conventions, and Subagent/Browser delegation |
| Claude Code | [claude-code.md](rules/agents/claude-code.md) | Minimal CLI edits, explicit `/skill-name` invocation, and context hygiene |
| Codex | [codex.md](rules/agents/codex.md) | Sandbox discipline, explicit `$skill-name` invocation, and deterministic verification |

> [!TIP]
> Machine-specific overrides live in git-ignored `rules/local/common.md` or `rules/local/<agent>.md`; see [rules/local/README.md](rules/local/README.md).

## Skills & L1/L2 Routing (`~/.agents/skills/`)

> [!NOTE]
> Controlled by `skills.enabled` in [meta.ts](meta.ts) (currently `false` for rules-only mode). Set `skills.enabled: true` and run `pnpm sync` to deploy skill bundles into `~/.agents/skills/`.

When enabled, custom skills (`skills/`) and external `skills.sh` skills (`.agents/skills/`) are deployed into `~/.agents/skills/` per-skill and tracked by tree SHA-256 in `dist/state.json` (leaving any manually installed sibling skills in `~/.agents/skills/` untouched):

```text
~/.agents/skills/
├── find-skills/                  # L1 direct (copied from .agents/skills/find-skills)
├── skill-creator/                # L1 direct (copied from .agents/skills/skill-creator)
└── skill-router/                 # L1 router (auto-discovered via frontmatter description)
    ├── SKILL.md                  # Only SKILL.md inside skill-router/
    ├── references/catalog.md     # Pure relative paths: ../l2/<name>/GUIDE.md
    └── l2/                       # All custom + external routed L2 skills
        └── agents-md/
            ├── GUIDE.md          # Renamed from SKILL.md so Codex recursive scan ignores it
            └── references/templates.md
```

- **Direct L1 (`exposure: 'direct'`)**: Copied to `~/.agents/skills/<name>/` and symlinked to non-Codex Agents (`skill-router`, `find-skills`, `skill-creator`). Agents load their `description` natively at startup; excluded from `catalog.md`.
- **Routed L2 (`exposure: 'routed'`, default)**: Bundled into `~/.agents/skills/skill-router/l2/<name>/` with `SKILL.md` renamed to `GUIDE.md` so recursive L1 scanners never auto-load them. [catalog.md](skills/skill-router/references/catalog.md) indexes them via relative `../l2/<name>/GUIDE.md` paths for locking 1 primary skill + 1–2 `references/*.md` leaf docs on demand.

### Bundled & External Skills

| Skill | Exposure | Description |
| :--- | :--- | :--- |
| [skill-router](skills/skill-router) | `direct` | Control-plane router: checks project-local skills first, scans `references/catalog.md`, and locks 1 primary `GUIDE.md` + up to 2 leaf docs |
| [agents-md](skills/agents-md) | `routed` | Create, audit, refactor, or layer `AGENTS.md` files for single-repo projects and monorepos |

Third-party skills from `skills.sh` stay git-ignored under `.agents/skills/` and are reproducibly locked in [skills-lock.json](skills-lock.json):

```bash
pnpm new-skill <name>                           # Scaffold custom skill (routed by default)
pnpm ext:find <query>                           # Search skills.sh
pnpm ext:add <owner/repo> --skill <name>        # Install into .agents/skills/ + lock + sync
pnpm ext:remove <name>                          # Remove external skill + sync
pnpm ext:check / pnpm ext:update                # Check or update external skills
```

## Supported Agents

| Agent | Default | Global Rule File (Copied) | Global Skills Target | Notes |
| :--- | :---: | :--- | :--- | :--- |
| **Antigravity** | Enabled | `~/.gemini/config/AGENTS.md` | `~/.gemini/config/skills/<name>` (symlink -> `~/.agents/skills/`) | 24KB rule cap and shadow-file checks |
| **Claude Code** | Enabled | `~/.claude/CLAUDE.md` | `~/.claude/skills/<name>` (symlink -> `~/.agents/skills/`) | Supports `$CLAUDE_CONFIG_DIR` |
| **Codex** | Enabled | `~/.codex/AGENTS.md` | `~/.agents/skills/<name>` (copied directly) | Supports `$CODEX_HOME`; ignores `~/.codex/skills/.system/` |
| **OpenCode** | Built-in | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/skills/<name>` (symlink -> `~/.agents/skills/`) | Add `'opencode'` to `agents` in [meta.ts](meta.ts) |
| **Cursor** | Built-in | *Skills only* | `~/.cursor/skills/<name>` (symlink -> `~/.agents/skills/`) | Add `'cursor'` to `agents` in [meta.ts](meta.ts) |
| **Gemini CLI** | Built-in | `~/.gemini/GEMINI.md` | `~/.gemini/skills/<name>` (symlink -> `~/.agents/skills/`) | Add `'gemini-cli'` to `agents` in [meta.ts](meta.ts) |

## CLI Reference

| Command | Description |
| :--- | :--- |
| `pnpm setup` | Run `ext:restore` (when enabled) -> `sync` -> `doctor`; supports `--dry-run`, `--frozen-lockfile`, `--force` |
| `pnpm sync` | Copy compiled rules to Agent paths, copy skill bundles to `~/.agents/skills/` (when enabled), and sync symlinks (`--dry-run` supported) |
| `pnpm status` | Show enabled Agents, rule file state/bytes, skills mode, and managed target counts |
| `pnpm check` | Alias for `pnpm run doctor` (bare `pnpm doctor` runs pnpm's built-in check) |
| `pnpm new-skill <name>` | Scaffold a custom skill template at `skills/<name>/SKILL.md` |
| `pnpm unlink` | Safely remove SHA-256-tracked rule files, skill bundles, and symlinks in `dist/state.json` |
| `pnpm ext:*` | `find`, `add`, `remove`, `restore`, `check`, and `update` external `skills.sh` packages |
| `pnpm typecheck && pnpm test` | Run strict TypeScript check and Vitest suite |

## Safety Guarantees

- **Non-destructive collision handling**: Existing unmanaged files, directories, or symlinks at target paths are backed up to `<path>.bak.<timestamp>` instead of being overwritten.
- **Scoped cleanup**: `pnpm unlink` and `skills.enabled: false` remove only unmodified SHA-256-tracked entries recorded in `dist/state.json`, leaving manual `~/.agents/skills/` directories and `~/.codex/skills/.system/` intact.
- **Explicit conflict & budget checks**: Custom vs external skill name collisions fail fast by default (`--rename` or `conflictPolicy: 'custom-wins'`), and `pnpm check` flags shadow rules and byte-budget violations.

## References

- [antfu/skills](https://github.com/antfu/skills) — Inspiration for `meta.ts` + CLI maintenance pattern and README layout
- [skills.sh](https://skills.sh/) / [vercel-labs/skills](https://github.com/vercel-labs/skills) — Open Agent Skills CLI and `skills-lock.json` standard
- [Agent Skills](https://agentskills.io/home) — Cross-tool `SKILL.md` specification

## License

[MIT](./LICENSE) © [libraoly](package.json)
