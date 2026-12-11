import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  centavosToDecimalString,
  formatCentavosPhp,
  previewCsvImport,
  type AwardInputDraft,
} from '../core/csv';
import {
  SYNTHETIC_EXTENDED_CSV,
  SYNTHETIC_EXTENDED_LABEL,
  SYNTHETIC_FIXTURE_CSV,
  SYNTHETIC_FIXTURE_LABEL,
} from '../core/fixture';
import {
  clearAwardsDataset,
  deleteAward,
  importCsvBatch,
  loadSyntheticFixture,
  upsertAward,
} from '../core/pipeline';
import {
  MAX_RECORDS,
  type AwardRecord,
  type DatasetKind,
  type PipelineProgress,
  type SafeUserView,
} from '../core/types';

interface DataViewProps {
  user: SafeUserView;
  awards: AwardRecord[];
  progress: PipelineProgress;
  onDataChanged: () => Promise<void>;
  onGoToScoring: () => void;
}

const EMPTY_DRAFT: AwardInputDraft = {
  id: '',
  refNo: '',
  agency: '',
  supplier: '',
  abcPhp: '',
  awardPhp: '',
  date: '2026-02-20',
  sourceRef: '',
};

export function DataView({
  user,
  awards,
  progress,
  onDataChanged,
  onGoToScoring,
}: DataViewProps) {
  const canEdit = user.role === 'Planner';
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // CSV upload / paste preview state
  const [csvText, setCsvText] = useState('');
  const [csvFileName, setCsvFileName] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [importDatasetKind, setImportDatasetKind] = useState<DatasetKind>('real');
  const [importLabel, setImportLabel] = useState('');
  const [showCsvPanel, setShowCsvPanel] = useState(false);

  // Manual record modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingOriginalId, setEditingOriginalId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AwardInputDraft>(EMPTY_DRAFT);
  const [editorError, setEditorError] = useState<string | null>(null);

  // Confirm dialogs
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmFixtureOpen, setConfirmFixtureOpen] = useState(false);

  const existingIds = useMemo(() => new Set(awards.map((a) => a.id)), [awards]);

  const csvPreview = useMemo(() => {
    if (!csvText.trim()) return null;
    return previewCsvImport(csvText, {
      existingIds,
      mode: importMode,
    });
  }, [csvText, existingIds, importMode]);

  const filteredAwards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return awards;
    return awards.filter(
      (a) =>
        a.id.toLowerCase().includes(q) ||
        a.refNo.toLowerCase().includes(q) ||
        a.agency.toLowerCase().includes(q) ||
        a.supplier.toLowerCase().includes(q) ||
        a.sourceRef.toLowerCase().includes(q) ||
        a.date.includes(q),
    );
  }, [awards, search]);

  const handleLoadCanonicalFixture = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await loadSyntheticFixture(user.id);
      await onDataChanged();
      setConfirmFixtureOpen(false);
      setFeedback({
        type: 'success',
        text: `Loaded ${res.importedCount} canonical synthetic fixture records (A/B/C/D) at revision r${res.revision}. Proceed to Scoring.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load synthetic fixture.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewExtendedFixture = () => {
    setShowCsvPanel(true);
    setCsvText(SYNTHETIC_EXTENDED_CSV);
    setCsvFileName('synthetic-extended-fixture.csv');
    setImportDatasetKind('synthetic');
    setImportLabel(SYNTHETIC_EXTENDED_LABEL);
    setImportMode('replace');
    setFeedback(null);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setCsvFileName(file.name);
    if (!importLabel) {
      setImportLabel(file.name.replace(/\.csv$/i, ''));
    }
    setFeedback(null);
  };

  const handleCommitCsv = async () => {
    if (!csvText.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await importCsvBatch(user.id, {
        csvText,
        mode: importMode,
        datasetKind: importDatasetKind,
        datasetLabel:
          importLabel.trim() ||
          csvFileName ||
          (importDatasetKind === 'synthetic' ? SYNTHETIC_FIXTURE_LABEL : 'Uploaded PhilGEPS CSV'),
      });
      await onDataChanged();
      setCsvText('');
      setCsvFileName('');
      setImportLabel('');
      setShowCsvPanel(false);
      setFeedback({
        type: 'success',
        text: `Committed ${res.importedCount} record(s) atomically at revision r${res.revision}. Active score/plan pointers cleared for rescoring.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Atomic CSV import rejected.',
      });
    } finally {
      setBusy(false);
    }
  };

  const openAddModal = () => {
    setEditingOriginalId(null);
    setDraft(EMPTY_DRAFT);
    setEditorError(null);
    setEditorOpen(true);
  };

  const openEditModal = (record: AwardRecord) => {
    setEditingOriginalId(record.id);
    setDraft({
      id: record.id,
      refNo: record.refNo,
      agency: record.agency,
      supplier: record.supplier,
      abcPhp: centavosToDecimalString(record.abc),
      awardPhp: centavosToDecimalString(record.award),
      date: record.date,
      sourceRef: record.sourceRef,
    });
    setEditorError(null);
    setEditorOpen(true);
  };

  const handleSaveManual = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setEditorError(null);
    setFeedback(null);
    try {
      const res = await upsertAward(user.id, draft, {
        originalId: editingOriginalId,
        datasetKindIfEmpty: progress.datasetKind ?? 'real',
      });
      await onDataChanged();
      setEditorOpen(false);
      setFeedback({
        type: 'success',
        text: `${editingOriginalId ? 'Updated' : 'Added'} award "${res.record.id}" (revision r${res.revision}). Rescoring is now required before generating a new plan.`,
      });
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await deleteAward(user.id, pendingDeleteId);
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: `Deleted award "${pendingDeleteId}" (revision r${res.revision}). Active score and plan pointers cleared.`,
      });
      setPendingDeleteId(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not delete record.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmClear = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await clearAwardsDataset(user.id);
      await onDataChanged();
      setConfirmClearOpen(false);
      setFeedback({
        type: 'success',
        text: `Cleared working dataset (revision r${res.revision}). Historical reports remain preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not clear dataset.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadFixtureCsv = () => {
    const blob = new Blob([SYNTHETIC_FIXTURE_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'auditpriority-fixture.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Data Intake & Award Registry
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Import validated CSV batches (max {MAX_RECORDS.toLocaleString()} records) or manage
            awards manually. Committed changes increment revision and invalidate active scores
            and plans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadFixtureCsv}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Download fixture.csv
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  awards.length > 0 ? setConfirmFixtureOpen(true) : handleLoadCanonicalFixture()
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Load 4-Award Fixture (A/B/C/D)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCsvPanel((v) => !v)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {showCsvPanel ? 'Hide CSV Import' : 'Import CSV'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={openAddModal}
                className="rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Add Award
              </button>
            </>
          )}
        </div>
      </div>

      {!canEdit && (
        <div
          role="status"
          className="rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600"
        >
          Signed in as <span className="font-semibold text-slate-900">{user.role}</span> —
          data mutations (CSV import, add, edit, delete) are restricted to the{' '}
          <span className="font-semibold text-slate-900">Planner</span> role in both the
          interface and service layer.
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-xs ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.type === 'success' && awards.length > 0 && (
            <button
              type="button"
              onClick={onGoToScoring}
              className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              Proceed to Scoring →
            </button>
          )}
        </div>
      )}

      {/* CSV Import & Atomic Validation Preview Panel */}
      {canEdit && showCsvPanel && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                CSV Import & Validation Preview
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Required header:{' '}
                <code className="font-mono text-slate-700">
                  id,refNo,agency,supplier,abcPhp,awardPhp,date,sourceRef
                </code>
                . Invalid or duplicate batches are rejected atomically.
              </p>
            </div>
            <button
              type="button"
              onClick={handlePreviewExtendedFixture}
              className="text-xs font-medium text-emerald-700 hover:underline whitespace-nowrap shrink-0"
            >
              Preview extended edge-case sample (includes &gt;100% ABC)
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="csv-dataset-kind" className="block text-xs font-medium text-slate-700">
                Dataset classification
              </label>
              <select
                id="csv-dataset-kind"
                value={importDatasetKind}
                onChange={(e) => setImportDatasetKind(e.target.value as DatasetKind)}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              >
                <option value="real">Real Dataset (e.g. PhilGEPS extract)</option>
                <option value="synthetic">Synthetic / Classroom Fixture</option>
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                Synthetic and real datasets are kept strictly separate.
              </p>
            </div>

            <div>
              <label htmlFor="csv-import-mode" className="block text-xs font-medium text-slate-700">
                Import mode
              </label>
              <select
                id="csv-import-mode"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              >
                <option value="replace">Replace current dataset</option>
                <option value="append">Append to current dataset (same kind only)</option>
              </select>
            </div>

            <div>
              <label htmlFor="csv-dataset-label" className="block text-xs font-medium text-slate-700">
                Source label / provenance
              </label>
              <input
                id="csv-dataset-label"
                type="text"
                value={importLabel}
                onChange={(e) => setImportLabel(e.target.value)}
                placeholder="e.g. PhilGEPS Q1 2026 Caraga Extract"
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <label htmlFor="csv-file-input" className="block text-xs font-medium text-slate-700">
                Upload CSV file
              </label>
              <input
                id="csv-file-input"
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 file:mr-3 file:rounded file:border-0 file:bg-slate-200 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-800 hover:file:bg-slate-300"
              />
            </div>

            <div className="flex items-end justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCsvText('');
                  setCsvFileName('');
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Clear preview
              </button>
              <button
                type="button"
                disabled={busy || !csvPreview?.canCommit}
                onClick={handleCommitCsv}
                className="rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {busy
                  ? 'Committing…'
                  : `Commit ${csvPreview?.validRows.length ?? 0} Validated Row(s)`}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="csv-paste-area" className="block text-xs font-medium text-slate-700">
              Or paste CSV text directly
            </label>
            <textarea
              id="csv-paste-area"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="id,refNo,agency,supplier,abcPhp,awardPhp,date,sourceRef&#10;0001,PB-2026-001,DPWH Caraga,Builder Corp,100000.00,99000.00,2026-02-10,SRC-01"
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
            />
          </div>

          {csvPreview && (
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">Validation Summary:</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {csvPreview.totalRows} data row(s)
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    {csvPreview.validRows.length} valid
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      csvPreview.issues.length > 0 ? 'font-semibold text-red-700' : 'text-slate-600'
                    }`}
                  >
                    {csvPreview.issues.length} issue(s)
                  </span>
                </div>
                <span
                  className={
                    csvPreview.canCommit
                      ? 'font-semibold text-emerald-700'
                      : 'font-semibold text-red-700'
                  }
                >
                  {csvPreview.canCommit
                    ? 'Ready for atomic commit'
                    : 'Commit blocked — fix all issues'}
                </span>
              </div>

              {csvPreview.headerError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {csvPreview.headerError}
                </div>
              )}

              {csvPreview.issues.length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-md border border-red-200 bg-red-50/70 p-3">
                  <p className="text-xs font-semibold text-red-900">
                    Validation Errors (atomic rollback protection active)
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs text-red-800">
                    {csvPreview.issues.slice(0, 25).map((issue, i) => (
                      <li key={`${issue.rowNumber}-${issue.field}-${i}`} className="font-mono">
                        Row {issue.rowNumber} [{issue.id}] ({issue.field}): {issue.message}
                      </li>
                    ))}
                    {csvPreview.issues.length > 25 && (
                      <li className="italic">
                        …and {csvPreview.issues.length - 25} additional issue(s).
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {csvPreview.previewRows.length > 0 && (
                <div className="max-h-60 overflow-auto rounded-md border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-600">
                      <tr className="border-b border-slate-200">
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">ID</th>
                        <th className="px-3 py-2 font-medium">Ref No.</th>
                        <th className="px-3 py-2 font-medium">Agency</th>
                        <th className="px-3 py-2 text-right font-medium">ABC (PHP)</th>
                        <th className="px-3 py-2 text-right font-medium">Award (PHP)</th>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {csvPreview.previewRows.slice(0, 50).map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={row.errors.length > 0 ? 'bg-red-50/50' : ''}
                        >
                          <td className="px-3 py-1.5 font-mono tabular-nums text-slate-500">
                            {row.rowNumber}
                          </td>
                          <td className="px-3 py-1.5 font-mono font-medium text-slate-900">
                            {row.raw.id}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-slate-700">{row.raw.refNo}</td>
                          <td className="px-3 py-1.5 text-slate-700 truncate max-w-[180px]">
                            {row.raw.agency}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-700">
                            {row.raw.abcPhp}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-700">
                            {row.raw.awardPhp}
                          </td>
                          <td className="px-3 py-1.5 font-mono tabular-nums text-slate-700">
                            {row.raw.date}
                          </td>
                          <td className="px-3 py-1.5">
                            {row.errors.length === 0 ? (
                              <span className="font-medium text-emerald-700">Valid</span>
                            ) : (
                              <span className="font-medium text-red-700">
                                {row.errors[0].message}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Records Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="relative w-full max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="awards-search" className="sr-only">
              Filter procurement awards
            </label>
            <input
              id="awards-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID, tender ref, agency, supplier, or date…"
              className="block w-full rounded-md border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              Showing {filteredAwards.length} of {awards.length}
            </span>
            {canEdit && awards.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap shrink-0"
              >
                Clear working dataset
              </button>
            )}
          </div>
        </div>

        {awards.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">
              No procurement awards loaded yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Load the canonical 4-award synthetic fixture (A/B/C/D), upload a validated CSV
              extract, or add an award record manually.
            </p>
            {canEdit && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLoadCanonicalFixture}
                  className="rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800"
                >
                  Load 4-Award Synthetic Fixture
                </button>
                <button
                  type="button"
                  onClick={() => setShowCsvPanel(true)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Import CSV File
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-2.5 font-medium">ID</th>
                  <th className="px-4 py-2.5 font-medium">Tender Ref</th>
                  <th className="px-4 py-2.5 font-medium">Agency & Supplier</th>
                  <th className="px-4 py-2.5 text-right font-medium">ABC</th>
                  <th className="px-4 py-2.5 text-right font-medium">Award</th>
                  <th className="px-4 py-2.5 text-right font-medium">Ratio</th>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Source Ref</th>
                  {canEdit && <th className="px-4 py-2.5 text-right font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAwards.map((record) => {
                  const ratio = (record.award / record.abc) * 100;
                  return (
                    <tr key={record.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {record.id}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {record.refNo}
                      </td>
                      <td className="px-4 py-2.5 min-w-[200px]">
                        <div className="font-medium text-slate-900">{record.agency}</div>
                        <div className="text-[11px] text-slate-500">{record.supplier}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCentavosPhp(record.abc)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatCentavosPhp(record.award)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                          record.award > record.abc
                            ? 'font-semibold text-red-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {ratio.toFixed(2)}%
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {record.date}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {record.sourceRef}
                      </td>
                      {canEdit && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={`Edit award ${record.id}`}
                              onClick={() => openEditModal(record)}
                              className="font-medium text-emerald-700 hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete award ${record.id}`}
                              onClick={() => setPendingDeleteId(record.id)}
                              className="text-red-700 hover:text-red-900"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Manual Create / Edit Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="award-editor-title"
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h3 id="award-editor-title" className="text-base font-semibold text-slate-900">
              {editingOriginalId ? `Edit Award "${editingOriginalId}"` : 'Add Procurement Award'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Amounts accept positive decimal pesos with at most 2 decimal places and are stored
              as exact integer centavos.
            </p>

            <form onSubmit={handleSaveManual} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="field-id" className="block text-xs font-medium text-slate-700">
                    Unique Award / Lot ID
                  </label>
                  <input
                    id="field-id"
                    type="text"
                    required
                    value={draft.id}
                    onChange={(e) => setDraft({ ...draft, id: e.target.value })}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="field-refNo" className="block text-xs font-medium text-slate-700">
                    Tender Reference (refNo)
                  </label>
                  <input
                    id="field-refNo"
                    type="text"
                    required
                    value={draft.refNo}
                    onChange={(e) => setDraft({ ...draft, refNo: e.target.value })}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="field-agency" className="block text-xs font-medium text-slate-700">
                  Procuring Agency
                </label>
                <input
                  id="field-agency"
                  type="text"
                  required
                  value={draft.agency}
                  onChange={(e) => setDraft({ ...draft, agency: e.target.value })}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="field-supplier"
                  className="block text-xs font-medium text-slate-700"
                >
                  Awarded Supplier
                </label>
                <input
                  id="field-supplier"
                  type="text"
                  required
                  value={draft.supplier}
                  onChange={(e) => setDraft({ ...draft, supplier: e.target.value })}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="field-abc" className="block text-xs font-medium text-slate-700">
                    Approved Budget (ABC in PHP)
                  </label>
                  <input
                    id="field-abc"
                    type="text"
                    inputMode="decimal"
                    required
                    value={draft.abcPhp}
                    onChange={(e) => setDraft({ ...draft, abcPhp: e.target.value })}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="field-award"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Contract Award Amount (PHP)
                  </label>
                  <input
                    id="field-award"
                    type="text"
                    inputMode="decimal"
                    required
                    value={draft.awardPhp}
                    onChange={(e) => setDraft({ ...draft, awardPhp: e.target.value })}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="field-date" className="block text-xs font-medium text-slate-700">
                    Award Date (YYYY-MM-DD)
                  </label>
                  <input
                    id="field-date"
                    type="text"
                    required
                    placeholder="2026-02-12"
                    value={draft.date}
                    onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="field-sourceRef"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Source Reference
                  </label>
                  <input
                    id="field-sourceRef"
                    type="text"
                    required
                    value={draft.sourceRef}
                    onChange={(e) => setDraft({ ...draft, sourceRef: e.target.value })}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>

              {editorError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  {editorError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setEditorOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {busy ? 'Saving…' : editingOriginalId ? 'Save Changes' : 'Add Award'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={pendingDeleteId !== null}
        title={`Delete award "${pendingDeleteId ?? ''}"?`}
        description="Deleting a record increments the dataset revision and clears active score and plan pointers. Saved historical reports remain untouched."
        confirmLabel="Delete Award"
        tone="danger"
        busy={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDeleteId(null)}
      />

      <ConfirmModal
        open={confirmClearOpen}
        title="Clear working dataset?"
        description="This removes all awards from the working table and clears active score/plan pointers. Historical runs and saved reports remain permanently readable."
        confirmLabel="Clear Dataset"
        tone="danger"
        busy={busy}
        onConfirm={handleConfirmClear}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <ConfirmModal
        open={confirmFixtureOpen}
        title="Replace dataset with canonical 4-award fixture?"
        description="Loading the synthetic classroom fixture (A/B/C/D) replaces the current working table so synthetic and real datasets remain strictly separate. Saved historical reports stay intact."
        confirmLabel="Load Synthetic Fixture"
        busy={busy}
        onConfirm={handleLoadCanonicalFixture}
        onCancel={() => setConfirmFixtureOpen(false)}
      />
    </div>
  );
}
