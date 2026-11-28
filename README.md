# agent-config

A cross-tool, project-decoupled personal AI Agent global configuration repository built around **copied layered rules + an L1/L2 `skill-router` bundle in `~/.agents/skills/`**, compatible with the [Agent Skills](https://agentskills.io/home) open standard and the [skills.sh](https://skills.sh/) ecosystem, inspired by [antfu/skills](https://github.com/antfu/skills).

> [!IMPORTANT]
> This repository serves as a single source of truth for layered global rules (`AGENTS.md` / `CLAUDE.md`) and optional L1/L2 skills (`skill-router` + `skills.sh` lockfile). Compiled global rules are copied directly as regular files to each Agent's global rule path. When `skills.enabled` is turned on in [meta.ts](meta.ts), skill bundles are copied directly into the standard `~/.agents/skills/` pool (which Codex reads natively) and symlinked cleanly into Antigravity, Claude Code, and other enabled Agents.

## Installation

> Requirements: Node `>= 22.20.0`, Git, `pnpm`.

```bash
git clone https://github.com/libraoly/agent-config.git
cd agent-config
pnpm install
pnpm setup
```

`pnpm setup` runs three steps in order:
1. `ext:restore`: Restores third-party community skills into `.agents/skills/` according to [skills-lock.json](skills-lock.json) and `external` in [meta.ts](meta.ts) (skipped when `skills.enabled = false`);
2. `sync`: Compiles the three-layer global rules and copies them directly to each enabled Agent's global rule path; when `skills.enabled !== false`, refreshes [catalog.md](skills/skill-router/references/catalog.md), copies L1/L2 skill bundles into `~/.agents/skills/`, and symlinks non-Codex Agents to `~/.agents/skills/`;
3. `doctor`: Checks copied rule files, rule byte budgets, shadow rule conflicts, and (when skills are enabled) lockfile consistency, router catalog, `~/.agents/skills/` bundles, and skill symlinks.

### Preview & Rollback

Preview compiled rules, bundle changes, and symlink updates without side effects, or safely remove all managed rule files, bundles, and symlinks:

```bash
pnpm sync --dry-run
pnpm unlink
```

## Global Rules

Global rules use a three-layer compilation pipeline: `rules/common/*.md` -> `rules/agents/<agent>.md` -> `rules/local/*.md` for optional machine-local overrides. Compiled files are copied directly as regular files to each enabled Agent's global rule path (such as `~/.gemini/config/AGENTS.md`, `~/.claude/CLAUDE.md`, and `~/.codex/AGENTS.md`) and tracked by SHA-256 in `dist/state.json`. When `skills.enabled` is `false` in [meta.ts](meta.ts), `rules/common/10-skill-routing.md` is automatically omitted. The compiler strips accidental YAML frontmatter and enforces per-tool byte limits; Antigravity has a `24,000`-byte cap that warns at 80% and fails at 100%.

### Shared Baseline

> Common engineering baseline and skill-routing anchor shared across all enabled Agents.

| Rule | Description |
| :--- | :--- |
| [00-core.md](rules/common/00-core.md) | Language preference, code quality, minimal diff, self-explanatory output, verification discipline, and confirmation boundaries for destructive actions |
| [10-skill-routing.md](rules/common/10-skill-routing.md) | Control-plane-first routing discipline (1 primary L2 skill + max 1–2 leaf docs) and precedence order: project-local > direct global > routed L2 |

### Agent-Specific Global Rules

> Global preferences tailored to each Agent's runtime behavior.

| Agent | Rule File | Description |
| :--- | :--- | :--- |
| Antigravity | [antigravity.md](rules/agents/antigravity.md) | Progressive disclosure, Artifacts/Planning conventions, and Subagent/Browser delegation preferences |
| Claude Code | [claude-code.md](rules/agents/claude-code.md) | Minimal CLI editing workflow, `/skill-name` explicit invocation, and context hygiene |
| Codex | [codex.md](rules/agents/codex.md) | Sandbox execution discipline, `$skill-name` explicit invocation, and deterministic verification |

> [!TIP]
> For machine-specific or private overrides such as internal proxies or local conventions, add `rules/local/common.md` or `rules/local/<agent>.md`. This directory is git-ignored; see [rules/local/README.md](rules/local/README.md).

## Skills & Runtime Bundle (`~/.agents/skills/`)

> [!NOTE]
> Skills sync is controlled by `skills.enabled` in [meta.ts](meta.ts) (currently `false` for rules-only mode). Flip `skills.enabled` to `true` and run `pnpm sync` to copy managed skill bundles into `~/.agents/skills/` and link L1 skills.

This repository manages both **hand-maintained custom global skills** (`skills/`) and **third-party community skills from skills.sh** (`.agents/skills/`). When enabled, managed bundles are copied directly into the standard `~/.agents/skills/` pool and tracked per-skill by tree SHA-256 in `dist/state.json` (leaving any manually installed sibling skills in `~/.agents/skills/` untouched):

```text
~/.agents/skills/
├── find-skills/                  # L1 direct (copied from .agents/skills/find-skills)
├── skill-creator/                # L1 direct (copied from .agents/skills/skill-creator)
└── skill-router/                 # L1 router (self-contained bundle, ONLY SKILL.md inside)
    ├── SKILL.md
    ├── references/catalog.md     # Pure relative paths: ../l2/<name>/GUIDE.md
    └── l2/                       # ALL routed L2 skills (custom + external) copied here
        └── agents-md/
            ├── GUIDE.md          # Renamed from SKILL.md so Codex recursive scan ignores it
            └── references/templates.md
```

- **Direct L1 skills (`exposure: 'direct'`)**: Copied to `~/.agents/skills/<name>/` (read natively by Codex with no self-symlink) and symlinked into each other enabled Agent's global L1 skills directory (`skill-router`, `find-skills`, `skill-creator`). Excluded from `catalog.md` to avoid duplicate discovery.
- **Routed L2 skills (`exposure: 'routed'`, default)**: Both custom and external `routed` skills are copied into `~/.agents/skills/skill-router/l2/<name>/`, with `SKILL.md` renamed to `GUIDE.md` in the built artifact so recursive L1 scanners (such as Codex) never pull L2 skills into L1 context. [catalog.md](skills/skill-router/references/catalog.md) indexes them using pure relative `../l2/<name>/GUIDE.md` paths.

### Hand-maintained Skills

> Custom, personal, and committed directly to this repository.

Stored under `skills/` following the standard `SKILL.md` format.

| Skill | Exposure | Description |
| :--- | :--- | :--- |
| [skill-router](skills/skill-router) | `direct` | Cross-tool control-plane router: checks project-local skills first, scans `references/catalog.md`, and locks 1 primary L2 skill (`GUIDE.md`) + up to 2 leaf docs before execution |
| [agents-md](skills/agents-md) | `routed` | Create, audit, refactor, or layer `AGENTS.md` files for single-repo projects and monorepos |

> [!TIP]
> Run `pnpm new-skill <name>` to scaffold a new custom skill template (routed by default). Every `pnpm sync` regenerates [catalog.md](skills/skill-router/references/catalog.md) with pure relative `../l2/<name>/GUIDE.md` paths and refreshes `~/.agents/skills/`, keeping `git diff` deterministic and machine-independent.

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

Declare default community skills for new machines under `external` in [meta.ts](meta.ts), add `category`, `triggers`, `summary`, and `priority` metadata under `router.routing`, or set `exposure: 'direct'` / `agents` under `skills.overrides`—all **without modifying third-party skill source files**.

## Supported Agents

| Agent | Default | Global Rule File (Copied) | Global Skills Target | Notes |
| :--- | :---: | :--- | :--- | :--- |
| **Antigravity** | Enabled | `~/.gemini/config/AGENTS.md` | `~/.gemini/config/skills/<name>` (symlink -> `~/.agents/skills/`) | Does not read `~/.agents/skills/` globally; includes 24KB limit and shadow-file checks |
| **Claude Code** | Enabled | `~/.claude/CLAUDE.md` | `~/.claude/skills/<name>` (symlink -> `~/.agents/skills/`) | Supports `$CLAUDE_CONFIG_DIR` override |
| **Codex** | Enabled | `~/.codex/AGENTS.md` | `~/.agents/skills/<name>` (copied directly) | Supports `$CODEX_HOME`; never touches `~/.codex/skills/.system/` |
| **OpenCode** | Built-in | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/skills/<name>` (symlink -> `~/.agents/skills/`) | Add `'opencode'` to `agents` in [meta.ts](meta.ts) to enable |
| **Cursor** | Built-in | *Skills only* | `~/.cursor/skills/<name>` (symlink -> `~/.agents/skills/`) | Add `'cursor'` to `agents` in [meta.ts](meta.ts) to enable |
| **Gemini CLI** | Built-in | `~/.gemini/GEMINI.md` | `~/.gemini/skills/<name>` (symlink -> `~/.agents/skills/`) | Add `'gemini-cli'` to `agents` in [meta.ts](meta.ts) to enable |

## Commands

| Command | Description |
| :--- | :--- |
| `pnpm setup` | One-step machine setup: `ext:restore` -> `sync` -> `doctor`; supports `--dry-run`, `--frozen-lockfile`, and `--force` |
| `pnpm sync` | Compile and copy layered rules to Agent rule paths, copy skill bundles to `~/.agents/skills/` (when enabled), and sync symlinks; supports `--dry-run` |
| `pnpm status` | Show enabled Agents, rule file state and byte usage, skills mode, and managed target counts |
| `pnpm check` | Run full health checks as an alias for `pnpm run doctor`; bare `pnpm doctor` runs pnpm's built-in check |
| `pnpm new-skill <name>` | Scaffold a standard custom skill template at `skills/<name>/SKILL.md` |
| `pnpm ext:find [query]` | Search community skills via `skills.sh` |
| `pnpm ext:add <source> [...]` | Install community skills into `.agents/skills/`, update lockfile, and run `sync` |
| `pnpm ext:remove <names...>` | Remove community skills and prune stale symlinks/bundles |
| `pnpm ext:restore` | Restore external skills from `skills-lock.json` and `meta.ts` `external` declarations |
| `pnpm ext:check` / `pnpm ext:update` | Check or update community skills and run `sync` |
| `pnpm unlink` | Safely remove all managed rule files, skill bundles, and symlinks tracked in `dist/state.json` |
| `pnpm typecheck && pnpm test` | Run strict TypeScript typechecking and the Vitest suite |

## FAQ

### What Makes This Setup Different?

Most global setups either scatter handwritten configs across `~/.claude`, `~/.codex`, and `~/.gemini` where they drift out of sync, or symlink entire directories and overwrite built-in skills such as Codex's `~/.codex/skills/.system/`. This repository keeps rules, skills, and lockfiles in one Git repo, copies compiled rules directly to each Agent's global rule path, and tracks every managed file, skill bundle, and symlink in `dist/state.json`:
- Existing unmanaged files, directories, or links are backed up to `<path>.bak.<timestamp>` instead of being silently overwritten;
- Removing or disabling skills only prunes symlinks and SHA-256-tracked bundles created by this repository, leaving manually installed sibling skills in `~/.agents/skills/` and `~/.codex/skills/.system/` intact;
- `pnpm check` flags shadow rule files like `~/.gemini/GEMINI.md` or `~/.codex/AGENTS.override.md`, rule byte-budget violations, and out-of-sync rule files or skill bundles.

### Global Rules vs Direct L1 Skills vs `skill-router` L2 Bundle

`AGENTS.md` and `CLAUDE.md` files are injected at the start of every session—reliable, but expensive on context budget and subject to hard size caps such as Antigravity's 24KB limit. Likewise, placing dozens of skills directly into Agent global `skills/` directories fills L1 system prompts with overlapping summaries and degrades selection accuracy (Skill Rot).

This setup separates **control-plane routing** from **data-plane execution**:
1. Global rules hold a high-signal baseline plus a pre-flight routing anchor in [10-skill-routing.md](rules/common/10-skill-routing.md).
2. Only `skill-router` and explicit `exposure: 'direct'` toolchain skills (`find-skills`, `skill-creator`) live directly at top level in `~/.agents/skills/` (and symlinked into non-Codex Agent L1 directories).
3. All other custom and external skills are bundled inside `~/.agents/skills/skill-router/l2/<name>/GUIDE.md`; before non-trivial work, the Agent runs a lightweight routing pass in `skill-router` and locks **at most 1 primary L2 skill (`GUIDE.md`) + 1–2 `references/*.md` leaf docs** to load on demand.

### Why Lockfile + Copied Bundles Instead of Vendoring or Project-Level Installs?

- **Zero project repo noise**: Personal preferences and community skills take effect via user-level copied rule files and standard `~/.agents/skills/` bundles without adding `.agents/`, `.claude/`, or `skills-lock.json` to team repositories; project-level rules and skills always retain higher precedence.
- **Cross-machine reproducibility**: Third-party skill source files are not copied into Git; [skills-lock.json](skills-lock.json) pins Git commits and SHA-256 hashes so `pnpm setup` reproduces the exact `~/.agents/skills/` bundles on any new machine.
- **Explicit conflict handling and auditable diffs**: Name collisions between custom and external skills fail fast by default via `--rename` or `conflictPolicy: 'custom-wins'`, and changes to `catalog.md` use relative `../l2/` paths that are easy to review in `git diff`.

## Customize For Yourself

1. Fork or clone this repository and install dependencies: `pnpm install`
2. Edit [meta.ts](meta.ts): pick enabled `agents`, toggle `skills.enabled`, adjust `router.categories`, or declare default `skills.sh` packages under `external`
3. Edit `rules/common/` and `rules/agents/` to match your engineering baseline and tool preferences
4. Create custom skills with `pnpm new-skill <name>`, or add community skills with `pnpm ext:add <owner/repo> --skill <name>`
5. Run `pnpm setup` to copy compiled rules, build `~/.agents/skills/` (when enabled), distribute symlinks, and run health checks
6. Open Antigravity / Claude Code / Codex in any project directory to verify global rules and `skill-router`

## References

- [antfu/skills](https://github.com/antfu/skills) — Inspiration for `meta.ts` + CLI maintenance pattern and README structure
- [skills.sh](https://skills.sh/) / [vercel-labs/skills](https://github.com/vercel-labs/skills) — Open Agent Skills CLI and `skills-lock.json` ecosystem standard
- [Agent Skills](https://agentskills.io/home) — Cross-tool `SKILL.md` open specification

## License

[ISC](package.json)
