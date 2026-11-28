export type AgentId =
  | 'antigravity'
  | 'claude-code'
  | 'codex'
  | 'opencode'
  | 'cursor'
  | 'gemini-cli'

export interface AdapterResolveOptions {
  homeDir?: string
  env?: NodeJS.ProcessEnv
}

export interface AgentAdapter {
  id: AgentId
  displayName: string
  rulePath: string | null
  ruleFileName: string | null
  maxRuleBytes?: number
  skillsDir: string
  shadowRulePaths: string[]
}

export interface ExternalSkillDeclaration {
  source: string
  skills?: string[]
  rename?: Record<string, string>
}

export type SkillExposure = 'routed' | 'direct'

export interface SkillOverride {
  enabled?: boolean
  exposure?: SkillExposure
  agents?: AgentId[]
}

export interface RouterCategory {
  id: string
  title: string
  description: string
}

export interface RouterRuleOverride {
  category?: string
  triggers?: string[]
  priority?: number
  summary?: string
}

export interface AgentConfigMeta {
  agents: AgentId[]
  rules: {
    commonDir: string
    agentsDir: string
    localDir: string
    warnBudgetRatio: number
    skillRuleFiles?: string[]
  }
  skills: {
    enabled?: boolean
    customDir: string
    externalDir: string
    conflictPolicy: 'error' | 'custom-wins'
    defaultExposure: SkillExposure
    overrides: Record<string, SkillOverride>
  }
  external: ExternalSkillDeclaration[]
  router: {
    skillName: string
    catalogPath: string
    categories: RouterCategory[]
    routing: Record<string, RouterRuleOverride>
  }
}

export interface SkillsLockEntry {
  source: string
  sourceUrl?: string
  ref?: string
  commit?: string
  sourceType: string
  skillPath?: string
  skillName?: string
  version?: string
  via?: string
  computedHash: string
  installMode?: 'copy'
}

export interface SkillsLockFile {
  version: number
  skills: Record<string, SkillsLockEntry>
}

export type SkillOrigin = 'custom' | 'external'

export interface DiscoveredSkill {
  name: string
  dirPath: string
  skillFilePath: string
  origin: SkillOrigin
  description: string
  enabled: boolean
  exposure: SkillExposure
  targetAgents: AgentId[]
  leafDocs: string[]
  lockEntry?: SkillsLockEntry
}

export interface SkillScanResult {
  skills: DiscoveredSkill[]
  warnings: string[]
  errors: string[]
  lock: SkillsLockFile
}

export interface CompiledRule {
  agentId: AgentId
  ruleFileName: string
  outputPath: string
  content: string
  bytes: number
  approxTokens: number
  sources: string[]
  warnings: string[]
  errors: string[]
}

export type LinkKind = 'rule' | 'skill'

export interface DesiredLink {
  kind: LinkKind
  agentId: AgentId
  name: string
  linkPath: string
  targetPath: string
}

export interface ManagedLinkRecord {
  kind: LinkKind
  agentId: AgentId
  name: string
  targetPath: string
}

export interface DesiredFile {
  kind: 'rule'
  agentId: AgentId
  name: string
  filePath: string
  content: string
}

export interface ManagedFileRecord {
  kind: 'rule'
  agentId: AgentId
  name: string
  sha256: string
}

export interface SkillBundleFile {
  content: Buffer
  mode: number
}

export interface DesiredDir {
  kind: 'skill-bundle'
  name: string
  dirPath: string
  files: Map<string, SkillBundleFile>
  sha256: string
}

export interface ManagedDirRecord {
  kind: 'skill-bundle'
  name: string
  sha256: string
}

export interface SyncState {
  version: number
  links: Record<string, ManagedLinkRecord>
  files: Record<string, ManagedFileRecord>
  dirs: Record<string, ManagedDirRecord>
}

export type LinkActionType =
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'backed-up-and-linked'
  | 'backed-up-and-written'
  | 'pruned'

export interface LinkAction {
  action: LinkActionType
  linkPath: string
  targetPath: string
  backupPath?: string
}

export interface LinkResult {
  actions: LinkAction[]
  statePath: string
  state: SyncState
}

export type DoctorLevel = 'pass' | 'warn' | 'fail'

export interface DoctorCheck {
  id: string
  level: DoctorLevel
  message: string
  hint?: string
}

export interface DoctorReport {
  checks: DoctorCheck[]
  passCount: number
  warnCount: number
  failCount: number
  ok: boolean
}
