import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AuditPriorityDB } from './schema';
import { optimize, scoreCentavos } from './optimizer';
import {
  escapeCsvCell,
  exportPlanToCsv,
  isValidIsoDate,
  parsePesoToCentavos,
  previewCsvImport,
} from './csv';
import {
  authenticateDemoUser,
  createLocalUser,
  deleteLocalUser,
  seedDefaultUsers,
  setLocalUserActive,
  updateLocalUserRole,
} from './auth';
import {
  generatePlan,
  importCsvBatch,
  progress,
  recommendations,
  report,
  runScoring,
  updateRecommendationStatus,
  upsertAward,
} from './pipeline';

function freshDb(label: string): AuditPriorityDB {
  return new AuditPriorityDB(`AuditPriorityTest_${label}_${Date.now()}_${Math.random()}`);
}

const TEST_AWARD_CSV = [
  'id,refNo,agency,supplier,abcPhp,awardPhp,date,sourceRef',
  'A,REF-001,Sample Agency A,Sample Supplier A,100000.00,99000.00,2026-02-10,SAMPLE-A',
  'B,REF-002,Sample Agency B,Sample Supplier B,100000.00,96000.00,2026-02-12,SAMPLE-B',
  'C,REF-002,Sample Agency B,Sample Supplier C,100000.00,95000.00,2026-02-14,SAMPLE-C',
  'D,REF-003,Sample Agency C,Sample Supplier D,100000.00,94000.00,2026-02-16,SAMPLE-D',
].join('\n');

test('reference optimizer: exact 0h, 4h, 6h, 8h fixture outcomes and edited B', () => {
  const amounts = [9900000, 9600000, 9500000, 9400000];
  const make = () =>
    amounts
      .map((a, i) => {
        const [, points, hours] = scoreCentavos(a, 10000000);
        return { id: 'ABCD'[i], points, hours };
      })
      .filter((r) => r.points > 0);

  const cases: Array<[number, string, number]> = [
    [0, '', 0],
    [4, 'BC', 8],
    [6, 'AB', 10],
    [8, 'ABC', 14],
  ];

  for (const [budget, ids, points] of cases) {
    const r = optimize(make(), budget);
    assert.equal(r.selectedIds.join(''), ids);
    assert.equal(r.totalPoints, points);
    assert.equal(r.hoursUsed, budget);
  }

  // Edit B to PHP 94,000
  amounts[1] = 9400000;
  assert.deepEqual(optimize(make(), 4), {
    hoursUsed: 4,
    totalPoints: 6,
    selectedIds: ['A'],
  });
});

test('reference scoring: six exact centavo boundary cases before rounding', () => {
  const cases: Array<[number, string]> = [
    [9499999, 'MONITOR'],
    [9500000, 'DESK_CHECK'],
    [9799999, 'DESK_CHECK'],
    [9800000, 'DETAILED_CHECK'],
    [10000000, 'DETAILED_CHECK'],
    [10000001, 'VERIFY_DATA'],
  ];

  for (const [amount, expectedAction] of cases) {
    assert.equal(scoreCentavos(amount, 10000000)[0], expectedAction);
  }
});

test('reference optimizer: rejects invalid budgets and duplicate candidate IDs', () => {
  const sample = [{ id: 'A', points: 6, hours: 4 }];
  assert.throws(() => optimize(sample, 2.5));
  assert.throws(() => optimize(sample, -1));
  assert.throws(() => optimize(sample, 201));
  assert.throws(() => optimize([sample[0], sample[0]], 4));
});

test('CSV validation: ISO calendar dates, centavos, leading zeros, duplicates, and formula escaping', () => {
  assert.equal(isValidIsoDate('2026-02-28'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2025-02-29'), false);
  assert.equal(isValidIsoDate('2025-04-31'), false);
  assert.equal(isValidIsoDate('2025-13-01'), false);

  assert.equal(parsePesoToCentavos('100000'), 10000000);
  assert.equal(parsePesoToCentavos('99000.5'), 9900050);
  assert.equal(parsePesoToCentavos('99000.05'), 9900005);
  assert.equal(parsePesoToCentavos('0'), null);
  assert.equal(parsePesoToCentavos('-10'), null);
  assert.equal(parsePesoToCentavos('100.123'), null);

  // Formula-capable CSV escaping
  assert.equal(escapeCsvCell('=HYPERLINK("bad")'), `"'=HYPERLINK(""bad"")"`);
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('-2+3'), "'-2+3");
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");

  // Preserves leading zeros & rejects duplicate IDs
  const dupCsv = [
    'id,refNo,agency,supplier,abcPhp,awardPhp,date,sourceRef',
    '0001,PB-1,Agency A,Supplier A,100000,99000,2026-02-10,SRC-1',
    '0001,PB-1,Agency A,Supplier B,100000,96000,2026-02-11,SRC-2',
  ].join('\n');
  const preview = previewCsvImport(dupCsv);
  assert.equal(preview.canCommit, false);
  assert.ok(preview.issues.some((i) => i.field === 'id' && i.message.includes('Duplicate ID')));
});

test('full Dexie pipeline: fixture budgets, stale rescoring, historical report immutability, and status transitions', async () => {
  const db = freshDb('pipeline');
  await seedDefaultUsers(db);
  const planner = await authenticateDemoUser('planner', 'planner-demo', db);

  await importCsvBatch(planner.id, {
    csvText: TEST_AWARD_CSV,
    mode: 'replace',
    datasetKind: 'synthetic',
    datasetLabel: 'Test Dataset',
  }, db);
  const prog1 = await progress(db);
  assert.equal(prog1.awardCount, 4);
  assert.equal(prog1.steps.data, 'ready');
  assert.equal(prog1.steps.optimizer, 'blocked');

  const run1 = await runScoring(planner.id, db);
  assert.deepEqual(
    run1.scores.map((s) => s.points),
    [6, 4, 4, 0],
  );

  // Generate 0h, 4h, 6h, 8h without rescoring
  const plan0 = await generatePlan(planner.id, 0, db);
  assert.equal(plan0.totalPoints, 0);
  assert.equal(plan0.hoursUsed, 0);

  const plan4 = await generatePlan(planner.id, 4, db);
  assert.deepEqual(
    plan4.rows.filter((r) => r.selected).map((r) => r.id),
    ['B', 'C'],
  );
  assert.equal(plan4.totalPoints, 8);
  assert.equal(plan4.hoursUsed, 4);
  assert.equal(plan4.runId, run1.id);

  // Status transitions on active plan4
  await updateRecommendationStatus(planner.id, plan4.id, 'B', 'Accepted', db);
  await updateRecommendationStatus(planner.id, plan4.id, 'B', 'Completed', db);
  await updateRecommendationStatus(planner.id, plan4.id, 'C', 'Rejected', db);

  // Invalid status transition (Completed -> Accepted)
  await assert.rejects(() =>
    updateRecommendationStatus(planner.id, plan4.id, 'B', 'Accepted', db),
  );

  const plan6 = await generatePlan(planner.id, 6, db);
  assert.deepEqual(
    plan6.rows.filter((r) => r.selected).map((r) => r.id),
    ['A', 'B'],
  );
  assert.equal(plan6.totalPoints, 10);

  // Earlier plan4 is now historical and read-only
  await assert.rejects(() =>
    updateRecommendationStatus(planner.id, plan4.id, 'C', 'Accepted', db),
  );

  const plan8 = await generatePlan(planner.id, 8, db);
  assert.deepEqual(
    plan8.rows.filter((r) => r.selected).map((r) => r.id),
    ['A', 'B', 'C'],
  );
  assert.equal(plan8.totalPoints, 14);

  // Edit B to PHP 94,000 -> clears active pointers and blocks optimization until rescoring
  await upsertAward(
    planner.id,
    {
      id: 'B',
      refNo: 'PB-2026-002',
      agency: 'Sample Agency',
      supplier: 'Sample Supplier',
      abcPhp: '100000.00',
      awardPhp: '94000.00',
      date: '2026-02-12',
      sourceRef: 'SAMPLE-B',
    },
    { originalId: 'B' },
    db,
  );

  await assert.rejects(() => generatePlan(planner.id, 4, db));

  // Rescore and generate new 4h plan -> selects A for 6 points
  await runScoring(planner.id, db);
  const newPlan4 = await generatePlan(planner.id, 4, db);
  assert.deepEqual(
    newPlan4.rows.filter((r) => r.selected).map((r) => r.id),
    ['A'],
  );
  assert.equal(newPlan4.totalPoints, 6);
  assert.equal(newPlan4.hoursUsed, 4);

  // Old 4h report retains B+C for 8 points untouched
  const oldReport = await report(plan4.id, db);
  assert.equal(oldReport.isHistorical, true);
  assert.equal(oldReport.plan.totalPoints, 8);
  assert.deepEqual(
    oldReport.plan.rows.filter((r) => r.selected).map((r) => r.id),
    ['B', 'C'],
  );

  // Recommendations grouping check
  const rec = await recommendations(newPlan4.id, db);
  assert.deepEqual(rec.selected.map((r) => r.id), ['A']);
  assert.deepEqual(rec.deferred.map((r) => r.id), ['C']);
  assert.deepEqual(rec.monitor.map((r) => r.id), ['B', 'D']);

  // CSV export matches saved plan and includes header
  const csvOut = exportPlanToCsv(oldReport.plan);
  assert.ok(csvOut.includes('planId,revision,budgetHours'));
  assert.ok(csvOut.includes('SAMPLE-B'));

  db.close();
});

test('atomic rollback: failed duplicate CSV leaves database state and revision untouched', async () => {
  const db = freshDb('rollback');
  await seedDefaultUsers(db);
  const planner = await authenticateDemoUser('planner', 'planner-demo', db);

  const loaded = await importCsvBatch(planner.id, {
    csvText: TEST_AWARD_CSV,
    mode: 'replace',
    datasetKind: 'synthetic',
    datasetLabel: 'Test Dataset',
  }, db);
  const run = await runScoring(planner.id, db);

  const badCsv = [
    'id,refNo,agency,supplier,abcPhp,awardPhp,date,sourceRef',
    'X,PB-9,Agency X,Supplier X,100000,98000,2026-02-20,SRC-X',
    'X,PB-9,Agency X,Supplier Y,100000,96000,2026-02-21,SRC-Y',
  ].join('\n');

  await assert.rejects(() =>
    importCsvBatch(
      planner.id,
      {
        csvText: badCsv,
        mode: 'replace',
        datasetKind: 'real',
        datasetLabel: 'Bad Upload',
      },
      db,
    ),
  );

  // Original 4 fixture records, revision, and active scoreId must remain completely intact
  const progAfter = await progress(db);
  assert.equal(progAfter.awardCount, 4);
  assert.equal(progAfter.revision, loaded.revision);
  assert.equal(progAfter.scoreId, run.id);

  db.close();
});

test('access control: Viewer write denial and last-active-admin protection', async () => {
  const db = freshDb('rbac');
  await seedDefaultUsers(db);

  const viewer = await authenticateDemoUser('viewer', 'viewer-demo', db);
  const admin = await authenticateDemoUser('admin', 'admin-demo', db);

  // Viewer cannot mutate data, score, optimize, or manage users
  await assert.rejects(() => importCsvBatch(viewer.id, {
    csvText: TEST_AWARD_CSV,
    mode: 'replace',
    datasetKind: 'synthetic',
    datasetLabel: 'Test Dataset',
  }, db));
  await assert.rejects(() => runScoring(viewer.id, db));
  await assert.rejects(() => generatePlan(viewer.id, 4, db));
  await assert.rejects(() =>
    createLocalUser(
      viewer.id,
      { username: 'rogue', displayName: 'Rogue', role: 'Admin', password: 'password' },
      db,
    ),
  );

  // Admin cannot deactivate, demote, or delete the last active admin
  await assert.rejects(() => setLocalUserActive(admin.id, admin.id, false, db));
  await assert.rejects(() => updateLocalUserRole(admin.id, admin.id, 'Planner', db));
  await assert.rejects(() => deleteLocalUser(admin.id, admin.id, db));

  // Once a second admin is added, deactivating the second admin works
  const admin2 = await createLocalUser(
    admin.id,
    { username: 'admin2', displayName: 'Second Admin', role: 'Admin', password: 'password' },
    db,
  );
  const toggled = await setLocalUserActive(admin.id, admin2.id, false, db);
  assert.equal(toggled.active, false);

  db.close();
});
