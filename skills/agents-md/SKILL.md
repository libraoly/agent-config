---
name: agents-md
description: >-
  Create, audit, refactor, or layer AGENTS.md files for single-repo projects and
  monorepos (workspace root and sub-packages). Use whenever the user asks to
  create or initialize AGENTS.md, write repository guidelines for AI coding
  agents, trim or improve an existing AGENTS.md, or set up root and per-package
  AGENTS.md files in a monorepo.
---

# AGENTS.md Authoring & Refactoring

Write lean, high-signal `AGENTS.md` files that give AI coding agents the exact repository constraints, non-obvious invariants, and verification commands they cannot reliably infer on their own.

## Why Signal Density Matters

Every `AGENTS.md` in the active scope is injected into every conversation and competes for context and attention (for example, Codex caps combined `AGENTS.md` chains at 32 KiB and Antigravity caps each rule file at 24 KB). Verbose prose, generic advice, or duplicated README content dilutes the real guardrails and makes agents more likely to miss critical constraints.

## Heading & Scope Convention

Use a consistent H1 prefix paired with the exact repository or package identifier (keep the literal name such as `agent-config` or `@acme/web` rather than rewriting it as Title Case prose):

| Scope | File Location | H1 Format |
| :--- | :--- | :--- |
| Single repository | `<repo>/AGENTS.md` | `# Project Guideline: <repo-name>` |
| Monorepo root | `<monorepo>/AGENTS.md` | `# Workspace Guideline: <workspace-name>` |
| Monorepo sub-package / app | `<monorepo>/<dir>/<pkg>/AGENTS.md` | `# Package Guideline: <pkg-name>` |

This naming clearly separates repository-scoped rules from `# Global Engineering Baseline` and distinguishes a standalone repo from a monorepo root or child package.

## Language Policy

- Default to concise, direct **English** — it matches code identifiers, config keys, and CLI commands while keeping token usage low.
- Write in Chinese (or another language) when the user explicitly requests it.

## High-Signal Filter

### Include Only Repo-Specific Truths
- **Scope**: One or two sentences stating what this file governs and linking to `README.md` or `docs/` for architecture or full CLI usage instead of duplicating them.
- **Do Not Edit Directly**: Generated files, compiled outputs, synced catalogs, or vendored directories, plus the exact command that regenerates them.
- **Tech Stack & Runtime Constraints**: Only non-obvious constraints — pinned runtime/package-manager versions, strict compiler flags (such as `erasableSyntaxOnly`, `verbatimModuleSyntax`, `.ts` import extensions), banned syntax, or custom module resolution.
- **Implementation Invariants**: Cross-cutting rules an agent would likely violate without being told (test isolation boundaries, symlink/filesystem safety rules, deterministic output requirements, state ownership, API/schema contracts).
- **Required Checks**: Exact commands to run after different kinds of edits, including CLI gotchas (e.g., `pnpm check` vs bare `pnpm doctor`, targeted test flags).

### Exclude Low-Signal Noise
- **Generic engineering advice** already handled by global baselines (e.g., "write clean code", "keep diffs small", "ask before `rm -rf`").
- **Rule-precedence boilerplate** listing `.claude/`, `.codex/`, `.agents/`, or stating "this file always overrides global rules" — coding agents already handle hierarchical file discovery natively, and blanket override clauses can weaken global safety boundaries.
- **YAML frontmatter**: Standalone `AGENTS.md` files must be plain Markdown without leading `---` frontmatter blocks.
- **Exhaustive directory trees or README duplicates**: Link to existing docs rather than maintaining a second copy that will drift.
- **Unverified commands, guessed file paths, or machine-specific absolute paths** (such as `/Users/...`).

## Workflow

### 1. Inspect the Repository First

Never invent commands, paths, or conventions. Before drafting or editing:
1. Detect repository shape: single-repo vs monorepo (`pnpm-workspace.yaml`, `package.json` `workspaces`, `turbo.json`, `nx.json`, `Cargo.toml` `[workspace]`, `go.work`, `apps/` or `packages/`).
2. Read the primary manifests and tooling configs (`package.json`, `tsconfig.json`, `pyproject.toml`, `Cargo.toml`, `Makefile`, linter/formatter configs, CI workflows in `.github/workflows/`).
3. Read existing `README.md` and any existing `AGENTS.md` or `CLAUDE.md` files (including ancestor files when working inside a monorepo package).
4. Identify real pain points and invariants by checking key scripts, test setup, or generated artifacts referenced in configs.

### 2. Plan Layering (Monorepos)

- **Workspace root (`Workspace Guideline`)**: Put only cross-package rules here — package manager, workspace scripts, cross-package dependency boundaries, shared lint/typecheck commands, and workspace-wide generated paths.
- **Sub-packages (`Package Guideline`)**: Create a package-level `AGENTS.md` only when the package has distinct framework conventions, local invariants, env/fixture rules, or package-specific commands. Skip trivial packages that inherit everything cleanly from the root.
- **Zero duplication**: Never repeat workspace-root rules inside a sub-package `AGENTS.md`; assume the agent reads both.

### 3. Draft or Refactor

Consult [references/templates.md](./references/templates.md) when you need structural skeletons or refactoring examples.

- **Target length**: Aim for ~40–120 lines for a single repo or monorepo root, and ~20–60 lines for a sub-package. Prefer tight bullets with exact paths and commands over prose paragraphs.
- **Creating from scratch**: Start with the matching H1, include only sections backed by verified evidence from Step 1, and omit empty or speculative sections.
- **Auditing / refactoring an existing `AGENTS.md`**:
  1. Preserve every valid repo-specific invariant, gotcha, and working command.
  2. Delete generic engineering platitudes, stale paths, broken scripts, rule-precedence boilerplate, and duplicated README sections.
  3. Normalize the H1 to the Scope Convention above and remove any accidental YAML frontmatter.
  4. Summarize what was kept, pruned, or updated so the user can review the diff quickly.

### 4. Verify Before Finishing

Check every generated or updated `AGENTS.md` against this final checklist:
- Every file path, directory, and command mentioned actually exists in the repository.
- H1 matches `# Project Guideline: <name>`, `# Workspace Guideline: <name>`, or `# Package Guideline: <name>` with the exact repo/package name.
- No YAML frontmatter, no machine-specific absolute paths, and no secrets.
- In a monorepo, no rules are duplicated between the root `Workspace Guideline` and child `Package Guideline` files.
- File size stays lean (well below 24 KB per file and mindful of 32 KiB combined chains).
