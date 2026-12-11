import Dexie, { type EntityTable } from 'dexie';
import type {
  AwardRecord,
  LocalUserRecord,
  PipelineStateRecord,
  PlanRecord,
  ScoreRunRecord,
} from './types';

export class AuditPriorityDB extends Dexie {
  awards!: EntityTable<AwardRecord, 'id'>;
  state!: EntityTable<PipelineStateRecord, 'id'>;
  runs!: EntityTable<ScoreRunRecord, 'id'>;
  plans!: EntityTable<PlanRecord, 'id'>;
  /** Separate local user store (UI extension for local demo access control) */
  users!: EntityTable<LocalUserRecord, 'id'>;

  constructor(name = 'AuditPriorityPH_v1') {
    super(name);
    this.version(1).stores({
      awards: 'id, agency, date',
      state: 'id',
      runs: 'id, revision, at',
      plans: 'id, runId, revision, at',
      users: 'id, &username',
    });
  }
}

export const defaultDb = new AuditPriorityDB();

export async function ensureInitialState(
  db: AuditPriorityDB = defaultDb,
): Promise<PipelineStateRecord> {
  const existing = await db.state.get('current');
  if (existing) {
    return existing;
  }
  const initial: PipelineStateRecord = {
    id: 'current',
    revision: 0,
    scoreId: null,
    planId: null,
    datasetKind: null,
    datasetLabel: '',
  };
  await db.state.put(initial);
  return initial;
}
