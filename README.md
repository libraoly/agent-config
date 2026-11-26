# agent-config

跨工具、与具体业务项目解耦的个人 AI Agent 全局配置管理仓库，兼容 [Agent Skills](https://agentskills.io/home) 开放标准与 [skills.sh](https://skills.sh/) 社区生态，结构与管理范式参考 [antfu/skills](https://github.com/antfu/skills)。

> [!IMPORTANT]
> 本仓库作为个人全局配置的**单一事实源（SSOT）**，将「分级全局规则（`AGENTS.md` / `CLAUDE.md`）+ 自建 Skills + `skill-router` + `skills.sh` 锁文件」统一收口在一个独立的 Git 仓库中，通过安全软链分发到各 Agent 工具的全局目录，不污染任何业务项目仓库，也不强绑定单一 Agent 工具。

## Installation

> 环境要求：Node `>= 22.20.0`、Git、`pnpm`。

```bash
git clone <your-repo-url> agent-config
cd agent-config
pnpm install
pnpm setup
```

`pnpm setup` 会依次执行三件事：
1. `ext:restore`：按 [skills-lock.json](skills-lock.json) 与 [meta.ts](meta.ts) 中的 `external` 声明，将第三方社区技能还原到 `.agents/skills/`（git-ignored）；
2. `sync`：编译三层全局规则至 `dist/rules/`、自动刷新 [catalog.md](skills/skill-router/references/catalog.md)，并以 1-hop 软链安全分发到各启用 Agent 的用户主目录；
3. `doctor`：校验软链健康度、规则字节预算、阴影冲突文件、锁文件一致性和路由目录新鲜度。

### Preview & Rollback

```bash
# 零副作用预览将要生成的规则与软链变更（含非托管文件备份提示）
pnpm sync --dry-run

# 安全卸载全部由本仓库托管的全局软链（不触碰其他文件与内置系统技能）
pnpm unlink
```

## Global Rules

全局规则采用三层叠加编译管线：`rules/common/*.md` → `rules/agents/<agent>.md` → `rules/local/*.md`（可选本机覆盖），最终编译输出至 `dist/rules/<agent>/` 并软链到各工具全局入口。编译器会自动剥离误写的 YAML frontmatter，并对字节上限进行严格校验（例如 Antigravity 单文件 `24,000` 字节上限：80% 预警、100% 阻断）。

### Shared Baseline

> 所有启用 Agent 共享的通用工程基线与技能路由锚点。

| Rule | Description |
| :--- | :--- |
| [00-core.md](rules/common/00-core.md) | 通用沟通语言、代码质量、最小改动原则、验证纪律与高风险操作确认边界 |
| [10-skill-routing.md](rules/common/10-skill-routing.md) | 跨工具技能优先级约定（项目本地 > 全局自建 > 全局外部）与 `skill-router` 触发锚点 |

### Agent-Specific Global Rules

> 针对不同 Agent 运行时特性的专属全局配置。

| Agent | Rule File | Description |
| :--- | :--- | :--- |
| Antigravity | [antigravity.md](rules/agents/antigravity.md) | 渐进式披露、Artifacts/Planning 规范与 Subagent/Browser 协作偏好 |
| Claude Code | [claude-code.md](rules/agents/claude-code.md) | CLI 简洁编辑流、`/skill-name` 显式调用与上下文精简策略 |
| Codex | [codex.md](rules/agents/codex.md) | 沙箱执行纪律、`$skill-name` 显式调用与确定性验证要求 |

> [!TIP]
> 如需在单台设备添加私有或临时规则（例如内网代理、公司规范），可放在 `rules/local/common.md` 或 `rules/local/<agent>.md`。该目录默认 git-ignored，详见 [rules/local/README.md](rules/local/README.md)。

## Skills

本仓库同时纳管**自建全局 Skills** 与来自 **skills.sh 生态的第三方社区 Skills**，并由核心调度器统一维护路由索引。

### Hand-maintained Skills

> 自建维护，高度个人化

存放在 `skills/` 目录，遵循标准 `SKILL.md` 规范，直接随本仓库提交。

| Skill | Description |
| :--- | :--- |
| [skill-router](skills/skill-router) | 跨工具统一路由 Meta-Skill：优先检查项目本地技能，再按需查阅自动生成的全量索引并加载 1–3 个最匹配的全局技能 |

> [!TIP]
> 运行 `pnpm new-skill <name>` 可快速生成新的自建 Skill 模板；每次执行 `pnpm sync` 都会扫描所有可用技能，自动更新路由索引 [catalog.md](skills/skill-router/references/catalog.md)（按分类与优先级确定性排序，无时间戳与绝对路径，可安心提交审计）。

### External Skills (skills.sh)

> 声明式清单 + Lockfile 纳管，技能实体不入库

本仓库已内置 `skills`（`vercel-labs/skills`）作为开发依赖，所有社区技能仅保留在本地 git-ignored 的 `.agents/skills/` 中，并通过 [skills-lock.json](skills-lock.json)（v2 Commit + SHA-256 校验）和 [meta.ts](meta.ts) 实现跨设备一键复现：

```bash
# 搜索社区技能
pnpm ext:find <query>

# 安装指定技能到本仓库并自动同步 catalog.md 与全端软链
pnpm ext:add <owner/repo> --skill <name>

# 若与自建技能同名冲突，可直接重命名别名安装
pnpm ext:add <owner/repo> --skill <name> --rename <alias>

# 检查或更新已纳管的第三方技能
pnpm ext:check
pnpm ext:update

# 移除第三方技能并自动清理各 Agent 全局软链
pnpm ext:remove <name>
```

可在 [meta.ts](meta.ts) 中通过 `external` 声明新设备默认补齐的社区技能包，也可通过 `router.routing` 为第三方技能补充分类（`category`）、触发关键词（`triggers`）与优先级（`priority`），或通过 `skills.overrides` 控制某个技能仅分发给指定 Agent，全程**无需改动第三方技能源码**。

## Supported Agents

| Agent | Default | Global Rule Symlink | Global Skills Symlink | Notes |
| :--- | :---: | :--- | :--- | :--- |
| **Antigravity** | Enabled | `~/.gemini/config/AGENTS.md` | `~/.gemini/config/skills/<name>` | 全局不读 `~/.agents/skills/`；内置 24KB 单文件校验与阴影文件检查 |
| **Claude Code** | Enabled | `~/.claude/CLAUDE.md` | `~/.claude/skills/<name>` | 支持 `$CLAUDE_CONFIG_DIR` 环境变量覆盖 |
| **Codex** | Enabled | `~/.codex/AGENTS.md` | `~/.agents/skills/<name>` | 支持 `$CODEX_HOME`；绝不触碰 `~/.codex/skills/.system/` |
| **OpenCode** | Built-in | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/skills/<name>` | 在 [meta.ts](meta.ts) 的 `agents` 中加入 `'opencode'` 即可开启 |
| **Cursor** | Built-in | *(仅同步 Skills)* | `~/.cursor/skills/<name>` | 在 [meta.ts](meta.ts) 的 `agents` 中加入 `'cursor'` 即可开启 |
| **Gemini CLI** | Built-in | `~/.gemini/GEMINI.md` | `~/.gemini/skills/<name>` | 在 [meta.ts](meta.ts) 的 `agents` 中加入 `'gemini-cli'` 即可开启 |

## Commands

| Command | Description |
| :--- | :--- |
| `pnpm setup` | 新设备一键初始化：`ext:restore` → `sync` → `doctor`（支持 `--dry-run` / `--frozen-lockfile` / `--force`） |
| `pnpm sync` | 编译分级规则、更新 `catalog.md` 并同步全端软链（支持 `--dry-run`） |
| `pnpm status` | 查看当前启用 Agent、规则字节占用、技能列表与软链健康数 |
| `pnpm check` | 运行全面体检（同 `pnpm run doctor`；注意 `pnpm doctor` 会调用 pnpm 内置自检） |
| `pnpm new-skill <name>` | 在 `skills/<name>/SKILL.md` 创建标准自建 Skill 模板 |
| `pnpm ext:find [query]` | 通过 `skills.sh` 搜索社区技能 |
| `pnpm ext:add <source> [...]` | 安装社区技能到 `.agents/skills/`、锁定版本并自动 `sync` |
| `pnpm ext:remove <names...>` | 移除社区技能并自动回收各端陈旧软链 |
| `pnpm ext:restore` | 按 `skills-lock.json` 与 `meta.ts` 的 `external` 声明还原外部技能 |
| `pnpm ext:check` / `pnpm ext:update` | 检查或更新社区技能并自动 `sync` |
| `pnpm unlink` | 安全移除全部由 `dist/state.json` 记录的托管软链 |
| `pnpm typecheck && pnpm test` | 运行严格 TypeScript 类型检查与 Vitest 测试套件 |

## FAQ

### What Makes This Setup Different?

大多数全局配置方案要么把各工具的规则手写散落在 `~/.claude`、`~/.codex`、`~/.gemini` 各自维护、容易漂移；要么用软链硬覆盖整目录，误删内置技能（如 Codex 的 `~/.codex/skills/.system/`）。本仓库以单一 Git 仓库收口所有规则、技能与锁文件，并通过 `dist/state.json` 精准跟踪托管软链：
- 遇到非本仓库创建的已有文件时，自动备份为 `<path>.bak.<timestamp>` 而非静默覆盖；
- 删除或禁用某技能后，仅回收曾由本仓库建立的软链，绝不触碰工具内置或手动安装的兄弟目录；
- 内置 `pnpm check` 随时检测阴影规则文件（如 `~/.gemini/GEMINI.md`、`~/.codex/AGENTS.override.md`）与字节预算超限。

### Global Rules (`AGENTS.md` / `CLAUDE.md`) vs Skills vs `skill-router`

`AGENTS.md` / `CLAUDE.md` 会在每次会话启动时全量注入上下文，最可靠，但也最消耗上下文预算且受限于工具上限（如 Antigravity 的 24KB 限制）；而 Skills 采用按需加载的渐进式披露，可扩展到数十上百个技能而不膨胀上下文，但不同 Agent 在隐式触发时可能出现漏召回。

本方案将两者结合起来：**全局规则只保留高信噪比基线 + 一段极简路由锚点（[10-skill-routing.md](rules/common/10-skill-routing.md)）**，让 Agent 在跨领域或专用工作流场景下主动查阅 [skill-router](skills/skill-router) 及其自动维护的分类索引 [catalog.md](skills/skill-router/references/catalog.md)，再按需加载 1–3 个最匹配的 `SKILL.md`。

### Why Lockfile + Symlinks Instead of Vendoring or Project-Level Installs?

- **业务仓库零污染**：所有个人偏好和社区技能均通过用户级软链生效，不会向团队项目提交额外的 `.agents/`、`.claude/` 或 `skills-lock.json`；项目自身的规则与技能始终保持更高优先级。
- **跨设备可复现**：第三方技能源码不直接拷贝进本仓库，而是由 [skills-lock.json](skills-lock.json) 锁定 Git Commit 与内容 SHA-256，新设备 `pnpm setup` 即可精确还原。
- **防冲突可审计**：自建与外部技能重名时默认 Fail-Fast 报错（建议 `--rename` 隔离，或显式配置 `conflictPolicy: 'custom-wins'`），`catalog.md` 变更也可直接通过 `git diff` 审计。

## Customize For Yourself

1. Fork 或克隆本仓库后安装依赖：`pnpm install`
2. 编辑 [meta.ts](meta.ts)：选择需要启用的 `agents`、调整 `router.categories` 或在 `external` 中声明常备 `skills.sh` 技能包
3. 编辑 `rules/common/` 与 `rules/agents/`，打造适合你自己的通用基线与工具偏好
4. 使用 `pnpm new-skill <name>` 编写自建全局技能，或使用 `pnpm ext:add <owner/repo> --skill <name>` 接入社区技能
5. 运行 `pnpm setup` 完成编译、软链分发与健康体检
6. 在任意业务项目中启动 Antigravity / Claude Code / Codex 验证全局规则与 `skill-router` 生效情况

## References

- [antfu/skills](https://github.com/antfu/skills) — `meta.ts` + CLI 维护范式与 README 结构参考
- [skills.sh](https://skills.sh/) / [vercel-labs/skills](https://github.com/vercel-labs/skills) — 开放 Agent Skills CLI 与 `skills-lock.json` 生态标准
- [Agent Skills](https://agentskills.io/home) — 跨工具 `SKILL.md` 开放规范

## License

[ISC](package.json)
