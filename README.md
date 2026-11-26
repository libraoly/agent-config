# agent-config

A cross-tool, project-decoupled personal AI Agent global configuration repository, compatible with the [Agent Skills](https://agentskills.io/home) open standard and the [skills.sh](https://skills.sh/) community ecosystem, inspired by [antfu/skills](https://github.com/antfu/skills).

> [!IMPORTANT]
> This repository serves as a single source of truth for personal global configuration, combining layered global rules such as `AGENTS.md` and `CLAUDE.md`, hand-maintained skills, `skill-router`, and a `skills.sh` lockfile in one standalone Git repository. Everything is distributed to each Agent tool's global directory via safe symlinks without polluting project repositories or locking into a single Agent.

## Installation

> Requirements: Node `>= 22.20.0`, Git, `pnpm`.

```bash
git clone https://github.com/libraoly/agent-config.git
cd agent-config
pnpm install
pnpm setup
```

`pnpm setup` runs three steps in order:
1. `ext:restore`: Restores third-party community skills into the git-ignored `.agents/skills/` directory according to [skills-lock.json](skills-lock.json) and the `external` declarations in [meta.ts](meta.ts);
2. `sync`: Compiles the three-layer global rules into `dist/rules/`, refreshes [catalog.md](skills/skill-router/references/catalog.md), and distributes 1-hop symlinks safely into each enabled Agent's home directory;
3. `doctor`: Checks symlink health, rule byte budgets, shadow rule conflicts, lockfile consistency, and router catalog freshness.

### Preview & Rollback

Preview compiled rules and symlink changes without side effects, or safely remove all managed symlinks:

```bash
pnpm sync --dry-run
pnpm unlink
```

## Global Rules

Global rules use a three-layer compilation pipeline: `rules/common/*.md` -> `rules/agents/<agent>.md` -> `rules/local/*.md` for optional machine-local overrides. Compiled files are written to `dist/rules/<agent>/` and symlinked to each tool's global entry point. The compiler strips accidental YAML frontmatter and enforces per-tool byte limits; Antigravity has a `24,000`-byte cap that warns at 80% and fails at 100%.

### Shared Baseline

> Common engineering baseline and skill-routing anchor shared across all enabled Agents.

| Rule | Description |
| :--- | :--- |
| [00-core.md](rules/common/00-core.md) | Language preference, code quality, minimal diff, self-explanatory output, verification discipline, and confirmation boundaries for destructive actions |
| [10-skill-routing.md](rules/common/10-skill-routing.md) | Cross-tool skill precedence — project-local > global custom > global external — and `skill-router` activation anchor |

### Agent-Specific Global Rules

> Global preferences tailored to each Agent's runtime behavior.

| Agent | Rule File | Description |
| :--- | :--- | :--- |
| Antigravity | [antigravity.md](rules/agents/antigravity.md) | Progressive disclosure, Artifacts/Planning conventions, and Subagent/Browser delegation preferences |
| Claude Code | [claude-code.md](rules/agents/claude-code.md) | Minimal CLI editing workflow, `/skill-name` explicit invocation, and context hygiene |
| Codex | [codex.md](rules/agents/codex.md) | Sandbox execution discipline, `$skill-name` explicit invocation, and deterministic verification |

> [!TIP]
> For machine-specific or private overrides such as internal proxies or local conventions, add `rules/local/common.md` or `rules/local/<agent>.md`. This directory is git-ignored; see [rules/local/README.md](rules/local/README.md).

## Skills

This repository manages both **hand-maintained custom global skills** and **third-party community skills from skills.sh**, indexed by a central router skill.

### Hand-maintained Skills

> Custom, personal, and committed directly to this repository.

Stored under `skills/` following the standard `SKILL.md` format.

| Skill | Description |
| :--- | :--- |
| [skill-router](skills/skill-router) | Cross-tool central routing meta-skill: checks project-local skills first, then scans the auto-generated global catalog to load 1-3 highest-signal matching skills |

> [!TIP]
> Run `pnpm new-skill <name>` to scaffold a new custom skill template. Every `pnpm sync` scans all available skills and deterministically regenerates [catalog.md](skills/skill-router/references/catalog.md) sorted by category and priority, with no timestamps or absolute paths, ready for clean `git diff` review.

### External Skills

> Declarative manifest + lockfile management; third-party skill files stay out of Git.

This repository includes `skills` from `vercel-labs/skills` as a devDependency. All community skills live in the git-ignored `.agents/skills/` directory and are reproducibly restored across machines via [skills-lock.json](skills-lock.json) with v2 commit and SHA-256 verification alongside [meta.ts](meta.ts):

```bash
pnpm ext:find <query>
pnpm ext:add <owner/repo> --skill <name>
pnpm ext:add <owner/repo> --skill <name> --rename <alias>
pnpm ext:check
pnpm ext:update
pnpm ext:remove <name>
```

Declare default community skills for new machines under `external` in [meta.ts](meta.ts), add `category`, `triggers`, and `priority` metadata under `router.routing`, or restrict target Agents under `skills.overrides`—all **without modifying third-party skill source files**.

## Supported Agents

| Agent | Default | Global Rule Symlink | Global Skills Symlink | Notes |
| :--- | :---: | :--- | :--- | :--- |
| **Antigravity** | Enabled | `~/.gemini/config/AGENTS.md` | `~/.gemini/config/skills/<name>` | Does not read `~/.agents/skills/` globally; includes 24KB limit and shadow-file checks |
| **Claude Code** | Enabled | `~/.claude/CLAUDE.md` | `~/.claude/skills/<name>` | Supports `$CLAUDE_CONFIG_DIR` override |
| **Codex** | Enabled | `~/.codex/AGENTS.md` | `~/.agents/skills/<name>` | Supports `$CODEX_HOME`; never touches `~/.codex/skills/.system/` |
| **OpenCode** | Built-in | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/skills/<name>` | Add `'opencode'` to `agents` in [meta.ts](meta.ts) to enable |
| **Cursor** | Built-in | *Skills only* | `~/.cursor/skills/<name>` | Add `'cursor'` to `agents` in [meta.ts](meta.ts) to enable |
| **Gemini CLI** | Built-in | `~/.gemini/GEMINI.md` | `~/.gemini/skills/<name>` | Add `'gemini-cli'` to `agents` in [meta.ts](meta.ts) to enable |

## Commands

| Command | Description |
| :--- | :--- |
| `pnpm setup` | One-step machine setup: `ext:restore` -> `sync` -> `doctor`; supports `--dry-run`, `--frozen-lockfile`, and `--force` |
| `pnpm sync` | Compile layered rules, update `catalog.md`, and sync global symlinks; supports `--dry-run` |
| `pnpm status` | Show enabled Agents, rule byte usage, discovered skills, and symlink counts |
| `pnpm check` | Run full health checks as an alias for `pnpm run doctor`; bare `pnpm doctor` runs pnpm's built-in check |
| `pnpm new-skill <name>` | Scaffold a standard custom skill template at `skills/<name>/SKILL.md` |
| `pnpm ext:find [query]` | Search community skills via `skills.sh` |
| `pnpm ext:add <source> [...]` | Install community skills into `.agents/skills/`, update lockfile, and run `sync` |
| `pnpm ext:remove <names...>` | Remove community skills and prune stale symlinks across Agents |
| `pnpm ext:restore` | Restore external skills from `skills-lock.json` and `meta.ts` `external` declarations |
| `pnpm ext:check` / `pnpm ext:update` | Check or update community skills and run `sync` |
| `pnpm unlink` | Safely remove all managed symlinks tracked in `dist/state.json` |
| `pnpm typecheck && pnpm test` | Run strict TypeScript typechecking and the Vitest suite |

## FAQ

### What Makes This Setup Different?

Most global setups either scatter handwritten configs across `~/.claude`, `~/.codex`, and `~/.gemini` where they drift out of sync, or symlink entire directories and overwrite built-in skills such as Codex's `~/.codex/skills/.system/`. This repository keeps rules, skills, and lockfiles in one Git repo and tracks every managed symlink in `dist/state.json`:
- Existing unmanaged files or links are backed up to `<path>.bak.<timestamp>` instead of being silently overwritten;
- Removing or disabling a skill only prunes symlinks created by this repository, leaving built-in or manually installed sibling directories intact;
- `pnpm check` flags shadow rule files like `~/.gemini/GEMINI.md` or `~/.codex/AGENTS.override.md` and rule byte-budget violations.

### Global Rules vs Skills vs `skill-router`

`AGENTS.md` and `CLAUDE.md` files are injected at the start of every session—reliable, but expensive on context budget and subject to hard size caps such as Antigravity's 24KB limit. Skills load progressively on demand so you can scale to dozens of workflows without bloating context, though implicit triggering can miss across different Agents.

This setup combines both: **global rules hold only a high-signal baseline plus a short routing anchor in [10-skill-routing.md](rules/common/10-skill-routing.md)**, prompting Agents on multi-domain or specialized tasks to inspect [skill-router](skills/skill-router) and its generated [catalog.md](skills/skill-router/references/catalog.md), then load 1-3 matching `SKILL.md` files on demand.

### Why Lockfile + Symlinks Instead of Vendoring or Project-Level Installs?

- **Zero project repo noise**: Personal preferences and community skills take effect via user-level symlinks without adding `.agents/`, `.claude/`, or `skills-lock.json` to team repositories; project-level rules and skills always retain higher precedence.
- **Cross-machine reproducibility**: Third-party skill source files are not copied into Git; [skills-lock.json](skills-lock.json) pins Git commits and SHA-256 hashes so `pnpm setup` reproduces the exact setup on a new machine.
- **Explicit conflict handling and auditable diffs**: Name collisions between custom and external skills fail fast by default via `--rename` or `conflictPolicy: 'custom-wins'`, and changes to `catalog.md` are deterministic and easy to review in `git diff`.

## Customize For Yourself

1. Fork or clone this repository and install dependencies: `pnpm install`
2. Edit [meta.ts](meta.ts): pick enabled `agents`, adjust `router.categories`, or declare default `skills.sh` packages under `external`
3. Edit `rules/common/` and `rules/agents/` to match your engineering baseline and tool preferences
4. Create custom skills with `pnpm new-skill <name>`, or add community skills with `pnpm ext:add <owner/repo> --skill <name>`
5. Run `pnpm setup` to compile rules, distribute symlinks, and run health checks
6. Open Antigravity / Claude Code / Codex in any project directory to verify global rules and `skill-router`

## References

- [antfu/skills](https://github.com/antfu/skills) — Inspiration for `meta.ts` + CLI maintenance pattern and README structure
- [skills.sh](https://skills.sh/) / [vercel-labs/skills](https://github.com/vercel-labs/skills) — Open Agent Skills CLI and `skills-lock.json` ecosystem standard
- [Agent Skills](https://agentskills.io/home) — Cross-tool `SKILL.md` open specification

## License

[ISC](package.json)
