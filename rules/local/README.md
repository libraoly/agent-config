# Machine-Local Rule Overrides (Git-Ignored)

Files placed in `rules/local/` are ignored by Git and automatically appended during `pnpm sync` for machine-specific or private preferences (e.g., internal proxies, company conventions, hardware paths):

- `rules/local/common.md`: Appended after `rules/common/*` and `rules/agents/<agent>.md` for **all** enabled agents.
- `rules/local/<agent>.md`: Appended only for the specified agent (e.g., `antigravity.md`, `claude-code.md`, `codex.md`).

Note: Do not put YAML frontmatter in these files (if accidentally included, `pnpm sync` strips it with a warning).
