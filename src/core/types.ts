export const RULE_VERSION = 'v1.0-exact-centavo';
export const MAX_RECORDS = 2000;
export const MIN_BUDGET_HOURS = 0;
export const MAX_BUDGET_HOURS = 200;

export const REVIEW_DISCLAIMER =
  'Classroom priority points and estimated hours are planning assumptions for constrained review scheduling, not predicted losses or proof of wrongdoing.';

export const AUTH_DISCLAIMER =
  'Local Demo Access Control (browser IndexedDB only) — not production authentication.';

export type UserRole = 'Admin' | 'Planner' | 'Viewer';

export type DatasetKind = 'synthetic' | 'real';

export type ReviewAction =
  | 'VERIFY_DATA'
  | 'DETAILED_CHECK'
  | 'DESK_CHECK'
  | 'MONITOR';

export type PlanDisposition =
  | 'SELECTED'
  | 'DEFERRED'
  | 'MONITOR'
  | 'VERIFY_DATA';

export type RecommendationStatus =
  | 'Proposed'
  | 'Accepted'
  | 'Rejected'
  | 'Completed';

export interface AwardRecord {
  id: string;
  refNo: string;
  agency: string;
  supplier: string;
  /** Safe integer centavos (> 0) */
  abc: number;
  /** Safe integer centavos (> 0) */
  award: number;
  /** Valid ISO calendar date YYYY-MM-DD */
  date: string;
  sourceRef: string;
}

export interface PipelineStateRecord {
  id: 'current';
  revision: number;
  scoreId: string | null;
  planId: string | null;
  datasetKind: DatasetKind | null;
  datasetLabel: string;
}

export interface ScoreRow {
  id: string;
  refNo: string;
  agency: string;
  supplier: string;
  abc: number;
  award: number;
  date: string;
  sourceRef: string;
  action: ReviewAction;
  points: number;
  hours: number;
  reason: string;
  /** Informational ratio (award / abc * 100); threshold checks use exact centavos before rounding */
  ratioPercent: number;
}

export interface ScoreRunRecord {
  id: string;
  revision: number;
  ruleVersion: string;
  at: string;
  datasetKind: DatasetKind;
  datasetLabel: string;
  scores: ScoreRow[];
}

export interface PlanRow extends ScoreRow {
  selected: boolean;
  disposition: PlanDisposition;
  status: RecommendationStatus | null;
}

export interface PlanRecord {
  id: string;
  runId: string;
  revision: number;
  budget: number;
  at: string;
  hoursUsed: number;
  totalPoints: number;
  eligiblePoints: number;
  coveragePercent: number | null;
  ruleVersion: string;
  datasetKind: DatasetKind;
  datasetLabel: string;
  rows: PlanRow[];
}

export interface LocalUserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  credentialVerifier: string;
}

export interface SafeUserView {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
}

export type StepStatus = 'ready' | 'stale' | 'pending' | 'blocked';

export interface PipelineProgress {
  revision: number;
  awardCount: number;
  datasetKind: DatasetKind | null;
  datasetLabel: string;
  scoreId: string | null;
  planId: string | null;
  hasHistoricalPlans: boolean;
  steps: {
    data: StepStatus;
    scoring: StepStatus;
    optimizer: StepStatus;
    recommendations: StepStatus;
    reports: StepStatus;
  };
  staleReason: string | null;
}

export interface OptimizerCandidate {
  id: string;
  points: number;
  hours: number;
}

export interface OptimizerResult {
  hoursUsed: number;
  totalPoints: number;
  selectedIds: string[];
}

export interface CsvRowIssue {
  rowNumber: number;
  id: string;
  field: string;
  message: string;
}

export interface CsvPreviewRow {
  rowNumber: number;
  raw: Record<string, string>;
  parsed: AwardRecord | null;
  errors: CsvRowIssue[];
}

export interface CsvParsePreview {
  headersValid: boolean;
  headerError: string | null;
  totalRows: number;
  validRows: AwardRecord[];
  previewRows: CsvPreviewRow[];
  issues: CsvRowIssue[];
  canCommit: boolean;
}

export interface RecommendationsSummary {
  plan: PlanRecord;
  isActivePlan: boolean;
  selected: PlanRow[];
  deferred: PlanRow[];
  monitor: PlanRow[];
  verify: PlanRow[];
}

export interface ReportSnapshot {
  plan: PlanRecord;
  isActivePlan: boolean;
  isHistorical: boolean;
  counts: {
    totalRecords: number;
    eligibleRecords: number;
    selectedCount: number;
    deferredCount: number;
    monitorCount: number;
    verifyCount: number;
    detailedCheckCount: number;
    deskCheckCount: number;
  };
  statusCounts: Record<RecommendationStatus, number>;
  disclaimer: string;
}
