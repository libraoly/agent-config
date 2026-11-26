# Machine-Local Rule Overrides

Files in `rules/local/` are ignored by Git and appended during `pnpm sync` for machine-specific or private preferences such as internal proxies, company conventions, or hardware paths:

- `rules/local/common.md`: Appended after `rules/common/*` and `rules/agents/<agent>.md` for **all** enabled agents.
- `rules/local/<agent>.md`: Appended only for the specified agent, such as `antigravity.md`, `claude-code.md`, or `codex.md`.

Do not put YAML frontmatter in these files; `pnpm sync` strips it with a warning.
