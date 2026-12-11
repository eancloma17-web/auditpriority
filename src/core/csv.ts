import {
  MAX_RECORDS,
  type AwardRecord,
  type CsvParsePreview,
  type CsvPreviewRow,
  type CsvRowIssue,
  type PlanRecord,
} from './types';

export const EXPECTED_CSV_HEADERS = [
  'id',
  'refNo',
  'agency',
  'supplier',
  'abcPhp',
  'awardPhp',
  'date',
  'sourceRef',
] as const;

const PESO_PATTERN = /^\d+(?:\.\d{1,2})?$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parses a positive decimal peso string with at most 2 decimal places into safe integer centavos.
 * Rejects zero, negative values, >2 decimal places, non-numeric characters, and unsafe integers.
 */
export function parsePesoToCentavos(raw: string): number | null {
  const trimmed = raw.trim();
  if (!PESO_PATTERN.test(trimmed)) {
    return null;
  }
  const [wholePart, fracPart = ''] = trimmed.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const combined = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  if (combined <= 0n || combined > BigInt(Number.MAX_SAFE_INTEGER)) {
    return null;
  }
  return Number(combined);
}

/**
 * Formats integer centavos into exact PHP string (e.g. 9900000 -> "PHP 99,000.00").
 */
export function formatCentavosPhp(centavos: number): string {
  const isNegative = centavos < 0;
  const abs = Math.abs(Math.trunc(centavos));
  const pesos = Math.floor(abs / 100);
  const cents = abs % 100;
  const formattedPesos = pesos.toLocaleString('en-PH');
  return `${isNegative ? '-' : ''}PHP ${formattedPesos}.${String(cents).padStart(2, '0')}`;
}

/**
 * Formats integer centavos as plain decimal string without commas (e.g. 9900000 -> "99000.00").
 */
export function centavosToDecimalString(centavos: number): string {
  const abs = Math.abs(Math.trunc(centavos));
  const pesos = Math.floor(abs / 100);
  const cents = abs % 100;
  return `${pesos}.${String(cents).padStart(2, '0')}`;
}

/**
 * Strict ISO calendar date validator (YYYY-MM-DD).
 * Rejects invalid dates such as 2025-02-29, 2025-04-31, or 2025-13-01.
 */
export function isValidIsoDate(raw: string): boolean {
  const trimmed = raw.trim();
  const match = ISO_DATE_PATTERN.exec(trimmed);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

/**
 * RFC-4180 compliant CSV parser that preserves leading zeros and handles quoted commas/newlines.
 */
export function parseRawCsvMatrix(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  // Drop trailing blank lines
  return rows.filter((row) => row.some((cell) => cell.trim() !== ''));
}

export interface AwardInputDraft {
  id: string;
  refNo: string;
  agency: string;
  supplier: string;
  abcPhp: string;
  awardPhp: string;
  date: string;
  sourceRef: string;
}

export function validateAwardDraft(
  draft: AwardInputDraft,
  rowNumber: number,
): { record: AwardRecord | null; errors: CsvRowIssue[] } {
  const errors: CsvRowIssue[] = [];

  const id = draft.id.trim();
  const refNo = draft.refNo.trim();
  const agency = draft.agency.trim();
  const supplier = draft.supplier.trim();
  const date = draft.date.trim();
  const sourceRef = draft.sourceRef.trim();

  if (!id) {
    errors.push({ rowNumber, id: '(blank)', field: 'id', message: 'Award ID is required.' });
  }
  if (!refNo) {
    errors.push({ rowNumber, id: id || '(blank)', field: 'refNo', message: 'Tender reference (refNo) is required.' });
  }
  if (!agency) {
    errors.push({ rowNumber, id: id || '(blank)', field: 'agency', message: 'Agency name is required.' });
  }
  if (!supplier) {
    errors.push({ rowNumber, id: id || '(blank)', field: 'supplier', message: 'Supplier name is required.' });
  }
  if (!sourceRef) {
    errors.push({ rowNumber, id: id || '(blank)', field: 'sourceRef', message: 'Source reference (sourceRef) is required.' });
  }

  const abc = parsePesoToCentavos(draft.abcPhp);
  if (abc === null) {
    errors.push({
      rowNumber,
      id: id || '(blank)',
      field: 'abcPhp',
      message: 'ABC must be a positive decimal peso amount with at most 2 decimal places.',
    });
  }

  const award = parsePesoToCentavos(draft.awardPhp);
  if (award === null) {
    errors.push({
      rowNumber,
      id: id || '(blank)',
      field: 'awardPhp',
      message: 'Award amount must be a positive decimal peso amount with at most 2 decimal places.',
    });
  }

  if (!isValidIsoDate(date)) {
    errors.push({
      rowNumber,
      id: id || '(blank)',
      field: 'date',
      message: 'Date must be a valid ISO calendar date (YYYY-MM-DD).',
    });
  }

  if (errors.length > 0 || abc === null || award === null) {
    return { record: null, errors };
  }

  return {
    record: {
      id,
      refNo,
      agency,
      supplier,
      abc,
      award,
      date,
      sourceRef,
    },
    errors: [],
  };
}

/**
 * Parses and validates an entire CSV upload without mutating the database.
 * Checks headers, column counts, per-row validation, duplicate IDs (in batch and existing), and 2,000 record cap.
 */
export function previewCsvImport(
  csvText: string,
  options?: {
    existingIds?: ReadonlySet<string>;
    mode?: 'replace' | 'append';
  },
): CsvParsePreview {
  const mode = options?.mode ?? 'replace';
  const existingIds = mode === 'append' ? (options?.existingIds ?? new Set<string>()) : new Set<string>();
  const matrix = parseRawCsvMatrix(csvText);

  if (matrix.length === 0) {
    return {
      headersValid: false,
      headerError: 'CSV file is empty. Provide header: id,refNo,agency,supplier,abcPhp,awardPhp,date,sourceRef',
      totalRows: 0,
      validRows: [],
      previewRows: [],
      issues: [],
      canCommit: false,
    };
  }

  const headers = matrix[0].map((h) => h.trim());
  const expected = [...EXPECTED_CSV_HEADERS];
  const headersMatch =
    headers.length === expected.length && expected.every((col, idx) => headers[idx] === col);

  if (!headersMatch) {
    return {
      headersValid: false,
      headerError: `Invalid CSV header. Expected exact columns: ${expected.join(',')}`,
      totalRows: Math.max(0, matrix.length - 1),
      validRows: [],
      previewRows: [],
      issues: [
        {
          rowNumber: 1,
          id: 'HEADER',
          field: 'header',
          message: `Expected "${expected.join(',')}" but received "${headers.join(',')}".`,
        },
      ],
      canCommit: false,
    };
  }

  const dataRows = matrix.slice(1);
  const issues: CsvRowIssue[] = [];
  const previewRows: CsvPreviewRow[] = [];
  const validRows: AwardRecord[] = [];
  const seenInBatch = new Map<string, number>();

  if (dataRows.length === 0) {
    issues.push({
      rowNumber: 2,
      id: '(none)',
      field: 'rows',
      message: 'CSV contains header only and zero award records.',
    });
  }

  const projectedTotal = (mode === 'append' ? existingIds.size : 0) + dataRows.length;
  if (projectedTotal > MAX_RECORDS) {
    issues.push({
      rowNumber: 1,
      id: 'LIMIT',
      field: 'rows',
      message: `Batch exceeds the maximum limit of ${MAX_RECORDS.toLocaleString()} records (projected: ${projectedTotal.toLocaleString()}).`,
    });
  }

  dataRows.forEach((cells, idx) => {
    const rowNumber = idx + 2;
    const raw: Record<string, string> = {};
    EXPECTED_CSV_HEADERS.forEach((col, cIdx) => {
      raw[col] = cells[cIdx] ?? '';
    });

    const rowErrors: CsvRowIssue[] = [];
    if (cells.length !== EXPECTED_CSV_HEADERS.length) {
      rowErrors.push({
        rowNumber,
        id: raw.id.trim() || '(blank)',
        field: 'columns',
        message: `Expected ${EXPECTED_CSV_HEADERS.length} columns but found ${cells.length}.`,
      });
    }

    const validated = validateAwardDraft(
      {
        id: raw.id,
        refNo: raw.refNo,
        agency: raw.agency,
        supplier: raw.supplier,
        abcPhp: raw.abcPhp,
        awardPhp: raw.awardPhp,
        date: raw.date,
        sourceRef: raw.sourceRef,
      },
      rowNumber,
    );
    rowErrors.push(...validated.errors);

    const trimmedId = raw.id.trim();
    if (trimmedId) {
      if (seenInBatch.has(trimmedId)) {
        rowErrors.push({
          rowNumber,
          id: trimmedId,
          field: 'id',
          message: `Duplicate ID "${trimmedId}" in CSV (first seen at row ${seenInBatch.get(trimmedId)}). Atomic import will be rejected.`,
        });
      } else {
        seenInBatch.set(trimmedId, rowNumber);
      }

      if (mode === 'append' && existingIds.has(trimmedId)) {
        rowErrors.push({
          rowNumber,
          id: trimmedId,
          field: 'id',
          message: `Duplicate ID "${trimmedId}" already exists in the current dataset. Atomic append will be rejected.`,
        });
      }
    }

    if (rowErrors.length > 0) {
      issues.push(...rowErrors);
      previewRows.push({ rowNumber, raw, parsed: null, errors: rowErrors });
    } else if (validated.record) {
      validRows.push(validated.record);
      previewRows.push({ rowNumber, raw, parsed: validated.record, errors: [] });
    }
  });

  return {
    headersValid: true,
    headerError: null,
    totalRows: dataRows.length,
    validRows,
    previewRows,
    issues,
    canCommit: dataRows.length > 0 && issues.length === 0 && projectedTotal <= MAX_RECORDS,
  };
}

/**
 * Escapes a single CSV cell per RFC-4180 and neutralizes spreadsheet formula injection
 * by prefixing cells beginning with =, +, -, @, tab, or carriage return with a single quote.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

/**
 * Exports a saved Plan snapshot to CSV, preserving exact plan data and escaping formula-capable text.
 */
export function exportPlanToCsv(plan: PlanRecord): string {
  const headers = [
    'planId',
    'revision',
    'budgetHours',
    'datasetKind',
    'datasetLabel',
    'id',
    'refNo',
    'agency',
    'supplier',
    'abcPhp',
    'awardPhp',
    'ratioPercent',
    'date',
    'sourceRef',
    'action',
    'points',
    'hours',
    'selected',
    'disposition',
    'status',
    'reason',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const row of plan.rows) {
    lines.push(
      [
        plan.id,
        plan.revision,
        plan.budget,
        plan.datasetKind,
        plan.datasetLabel,
        row.id,
        row.refNo,
        row.agency,
        row.supplier,
        centavosToDecimalString(row.abc),
        centavosToDecimalString(row.award),
        row.ratioPercent.toFixed(2),
        row.date,
        row.sourceRef,
        row.action,
        row.points,
        row.hours,
        row.selected ? 'YES' : 'NO',
        row.disposition,
        row.status ?? '',
        row.reason,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return lines.join('\r\n');
}
