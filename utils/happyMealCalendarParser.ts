import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface ParsedCalendarDraft {
  tempId: string;
  year: number;
  toyCollection: string;
  bookCollection: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  weeks: number;
  orderedToys: number;
  orderedBooks: number;
  notes?: string;
}

interface PdfCellToken {
  x: number;
  width: number;
  str: string;
}

interface PdfLineRow {
  page: number;
  y: number;
  tokens: PdfCellToken[];
  text: string;
}

const normalizeAscii = (val: string): string =>
  val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const parseFlexibleDateToISO = (raw: string, fallbackYear: number): string | null => {
  const m = raw.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = Number(m[3]);
  if (year < 100) {
    year += 2000;
  }
  if (!year) year = fallbackYear;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const computeWeeksBetween = (startISO: string, endISO: string): number => {
  const [y1, m1, d1] = startISO.split('-').map(Number);
  const [y2, m2, d2] = endISO.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  const diffDays = Math.round((t2 - t1) / 86400000) + 1;
  if (diffDays <= 0) return 4;
  return Math.max(1, Math.round(diffDays / 7));
};

const DATE_RANGE_REGEX =
  /(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s*(?:a|ate|até|to|[-–])\s*(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/i;
const SINGLE_DATE_REGEX = /\b(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\b/g;

const extractDatesFromText = (
  text: string,
  fallbackYear: number
): { startDate: string; endDate: string; matchedSubstrings: string[] } | null => {
  const rangeMatch = text.match(DATE_RANGE_REGEX);
  if (rangeMatch) {
    const startDate = parseFlexibleDateToISO(rangeMatch[1], fallbackYear);
    const endDate = parseFlexibleDateToISO(rangeMatch[2], fallbackYear);
    if (startDate && endDate) {
      return {
        startDate,
        endDate,
        matchedSubstrings: [rangeMatch[0]],
      };
    }
  }

  const allDates = Array.from(text.matchAll(SINGLE_DATE_REGEX));
  if (allDates.length >= 2) {
    const startDate = parseFlexibleDateToISO(allDates[0][1], fallbackYear);
    const endDate = parseFlexibleDateToISO(allDates[1][1], fallbackYear);
    if (startDate && endDate) {
      return {
        startDate,
        endDate,
        matchedSubstrings: [allDates[0][0], allDates[1][0]],
      };
    }
  }

  return null;
};

const mergeCloseTokensInRow = (tokens: PdfCellToken[]): PdfCellToken[] => {
  const sorted = [...tokens].sort((a, b) => a.x - b.x);
  const merged: PdfCellToken[] = [];
  for (const curr of sorted) {
    if (!curr.str) continue;
    const prev = merged[merged.length - 1];
    if (prev && curr.x - (prev.x + prev.width) <= 7) {
      const needsSpace =
        prev.str.length > 0 &&
        !prev.str.endsWith(' ') &&
        !curr.str.startsWith(' ') &&
        curr.x - (prev.x + prev.width) > 1.5;
      prev.str = `${prev.str}${needsSpace ? ' ' : ''}${curr.str}`;
      prev.width = Math.max(prev.width, curr.x + curr.width - prev.x);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
};

const isHeaderRow = (text: string): boolean => {
  const norm = normalizeAscii(text);
  const matches = [
    norm.includes('colecao'),
    norm.includes('livro'),
    norm.includes('brinquedo') || norm.includes('happy meal'),
    norm.includes('semana'),
    norm.includes('data') || norm.includes('periodo'),
  ].filter(Boolean).length;
  return matches >= 2;
};

const cleanCellText = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/^[|•·\-–]+|[|•·\-–]+$/g, '')
    .trim();

export async function parseHaviHappyMealCalendarPdf(
  file: File,
  fallbackYear: number
): Promise<ParsedCalendarDraft[]> {
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);
  const doc = await pdfjsLib.getDocument({ data }).promise;

  const allLines: PdfLineRow[] = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();

    const rawItems: Array<{ x: number; y: number; width: number; str: string }> = [];
    for (const item of content.items as any[]) {
      const str = String(item?.str ?? '').trim();
      if (!str) continue;
      const x = Number(item.transform?.[4] ?? 0);
      const y = Number(item.transform?.[5] ?? 0);
      const width = Number(item.width ?? 0);
      rawItems.push({ x, y, width, str });
    }

    // Group items into horizontal lines within 5px Y tolerance
    rawItems.sort((a, b) => b.y - a.y || a.x - b.x);
    const pageRows: Array<{ y: number; tokens: PdfCellToken[] }> = [];
    for (const item of rawItems) {
      const existing = pageRows.find(r => Math.abs(r.y - item.y) <= 5);
      if (existing) {
        existing.tokens.push({ x: item.x, width: item.width, str: item.str });
      } else {
        pageRows.push({
          y: item.y,
          tokens: [{ x: item.x, width: item.width, str: item.str }],
        });
      }
    }

    for (const row of pageRows) {
      const merged = mergeCloseTokensInRow(row.tokens);
      const text = merged.map(t => t.str).join(' ').trim();
      if (text) {
        allLines.push({
          page: pageNum,
          y: row.y,
          tokens: merged,
          text,
        });
      }
    }
  }

  // Detect column X positions from any header row found
  let toyColX: number | null = null;
  let bookColX: number | null = null;
  let weeksColX: number | null = null;
  let dateColX: number | null = null;
  let detectedDocYear = fallbackYear;

  for (const line of allLines) {
    const yearMatch = line.text.match(/\b(202[4-9]|203\d)\b/);
    if (yearMatch && normalizeAscii(line.text).includes('calendario')) {
      detectedDocYear = Number(yearMatch[1]);
    }
    if (isHeaderRow(line.text)) {
      for (const tok of line.tokens) {
        const norm = normalizeAscii(tok.str);
        const centerX = tok.x + tok.width / 2;
        if (norm.includes('livro') || norm.includes('book')) {
          bookColX = centerX;
        } else if (
          norm.includes('happy meal') ||
          norm.includes('brinquedo') ||
          norm.includes('colecao')
        ) {
          if (toyColX === null) toyColX = centerX;
        } else if (norm.includes('semana') || norm === 'sem' || norm === 'sem.') {
          weeksColX = centerX;
        } else if (norm.includes('data') || norm.includes('periodo')) {
          dateColX = centerX;
        }
      }
    }
  }

  // Identify primary rows that carry a campaign date range
  const dateRowIndices: number[] = [];
  allLines.forEach((line, idx) => {
    if (extractDatesFromText(line.text, detectedDocYear)) {
      dateRowIndices.push(idx);
    }
  });

  const drafts: ParsedCalendarDraft[] = [];
  const seenKeys = new Set<string>();

  dateRowIndices.forEach((rowIdx, pos) => {
    const line = allLines[rowIdx];
    const dateInfo = extractDatesFromText(line.text, detectedDocYear);
    if (!dateInfo) return;

    // Collect tightly adjacent continuation tokens (same page, dy <= 14px, closer to this date row than neighbors)
    const combinedTokens: PdfCellToken[] = [...line.tokens];
    const prevDateY =
      pos > 0 && allLines[dateRowIndices[pos - 1]].page === line.page
        ? allLines[dateRowIndices[pos - 1]].y
        : null;
    const nextDateY =
      pos < dateRowIndices.length - 1 && allLines[dateRowIndices[pos + 1]].page === line.page
        ? allLines[dateRowIndices[pos + 1]].y
        : null;

    for (const offset of [-1, 1]) {
      const neighbor = allLines[rowIdx + offset];
      if (!neighbor || neighbor.page !== line.page) continue;
      if (isHeaderRow(neighbor.text)) continue;
      if (extractDatesFromText(neighbor.text, detectedDocYear)) continue;
      const dist = Math.abs(neighbor.y - line.y);
      if (dist > 14) continue;
      const distPrev = prevDateY !== null ? Math.abs(neighbor.y - prevDateY) : Infinity;
      const distNext = nextDateY !== null ? Math.abs(neighbor.y - nextDateY) : Infinity;
      if (dist < distPrev && dist < distNext) {
        combinedTokens.push(...neighbor.tokens);
      }
    }

    // Filter out tokens belonging to dates or weeks
    let explicitWeeks: number | null = null;
    const remainingTokens: PdfCellToken[] = [];

    for (const tok of combinedTokens) {
      let cleaned = tok.str;
      for (const sub of dateInfo.matchedSubstrings) {
        cleaned = cleaned.replace(sub, '').trim();
      }
      // Also strip standalone dates if split across tokens
      cleaned = cleaned.replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, '').trim();
      cleaned = cleaned.replace(/^(?:a|ate|até|-|–)$/i, '').trim();
      if (!cleaned) continue;

      const weekExplicitMatch = cleaned.match(/^(\d{1,2})\s*(?:sem(?:ana)?s?\.?)$/i);
      if (weekExplicitMatch) {
        const w = Number(weekExplicitMatch[1]);
        if (w >= 1 && w <= 20) {
          explicitWeeks = w;
          continue;
        }
      }

      // Check standalone small integer in weeks column or to the right of date column
      if (/^\d{1,2}$/.test(cleaned)) {
        const num = Number(cleaned);
        const center = tok.x + tok.width / 2;
        if (
          num >= 1 &&
          num <= 16 &&
          ((weeksColX !== null && Math.abs(center - weeksColX) <= 65) ||
            (dateColX !== null && center > dateColX + 10) ||
            (weeksColX === null && tok.x > 360))
        ) {
          explicitWeeks = num;
          continue;
        }
        // Skip small row numbering on far left
        if (tok.x < 75 && num >= 1 && num <= 25) {
          continue;
        }
      }

      remainingTokens.push({ ...tok, str: cleaned });
    }

    let toyName = '';
    let bookName = '';

    if (toyColX !== null && bookColX !== null) {
      const toyParts: PdfCellToken[] = [];
      const bookParts: PdfCellToken[] = [];
      for (const tok of remainingTokens) {
        const center = tok.x + tok.width / 2;
        if (Math.abs(center - toyColX) <= Math.abs(center - bookColX)) {
          toyParts.push(tok);
        } else {
          bookParts.push(tok);
        }
      }
      toyName = cleanCellText(
        toyParts
          .sort((a, b) => a.x - b.x)
          .map(t => t.str)
          .join(' ')
      );
      bookName = cleanCellText(
        bookParts
          .sort((a, b) => a.x - b.x)
          .map(t => t.str)
          .join(' ')
      );
    } else {
      const sortedLeftToRight = [...remainingTokens].sort((a, b) => a.x - b.x);
      if (sortedLeftToRight.length === 1) {
        toyName = cleanCellText(sortedLeftToRight[0].str);
      } else if (sortedLeftToRight.length >= 2) {
        // Split at largest horizontal gap between tokens
        let maxGap = -1;
        let splitIdx = 1;
        for (let i = 1; i < sortedLeftToRight.length; i++) {
          const prev = sortedLeftToRight[i - 1];
          const curr = sortedLeftToRight[i];
          const gap = curr.x - (prev.x + prev.width);
          if (gap > maxGap) {
            maxGap = gap;
            splitIdx = i;
          }
        }
        if (maxGap > 12) {
          toyName = cleanCellText(
            sortedLeftToRight
              .slice(0, splitIdx)
              .map(t => t.str)
              .join(' ')
          );
          bookName = cleanCellText(
            sortedLeftToRight
              .slice(splitIdx)
              .map(t => t.str)
              .join(' ')
          );
        } else {
          toyName = cleanCellText(sortedLeftToRight.map(t => t.str).join(' '));
        }
      }
    }

    if (!toyName) toyName = 'TBC';
    if (!bookName) bookName = 'TBC';

    const weeks = explicitWeeks ?? computeWeeksBetween(dateInfo.startDate, dateInfo.endDate);
    const entryYear = Number(dateInfo.startDate.slice(0, 4)) || detectedDocYear;
    const dedupKey = `${dateInfo.startDate}_${dateInfo.endDate}`;

    if (!seenKeys.has(dedupKey)) {
      seenKeys.add(dedupKey);
      drafts.push({
        tempId: `draft_${pos}_${Date.now()}`,
        year: entryYear,
        toyCollection: toyName,
        bookCollection: bookName,
        startDate: dateInfo.startDate,
        endDate: dateInfo.endDate,
        weeks,
        orderedToys: 0,
        orderedBooks: 0,
      });
    }
  });

  return drafts.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export function parseHappyMealCalendarText(
  rawText: string,
  fallbackYear: number
): ParsedCalendarDraft[] {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  const drafts: ParsedCalendarDraft[] = [];
  const seenKeys = new Set<string>();

  lines.forEach((line, idx) => {
    if (isHeaderRow(line)) return;
    const dateInfo = extractDatesFromText(line, fallbackYear);
    if (!dateInfo) return;

    // Split by tab first if TSV, otherwise remove date string and split multiple spaces
    let remainder = line;
    for (const sub of dateInfo.matchedSubstrings) {
      remainder = remainder.replace(sub, '\t');
    }

    const segments = remainder
      .split(/\t+|\s{2,}/)
      .map(s => cleanCellText(s))
      .filter(Boolean);

    let explicitWeeks: number | null = null;
    const textSegments: string[] = [];

    for (const seg of segments) {
      const weekM = seg.match(/^(\d{1,2})\s*(?:sem(?:ana)?s?\.?)?$/i);
      if (weekM) {
        const num = Number(weekM[1]);
        if (num >= 1 && num <= 16 && explicitWeeks === null) {
          explicitWeeks = num;
          continue;
        }
      }
      textSegments.push(seg);
    }

    const toyCollection = textSegments[0] || 'TBC';
    const bookCollection = textSegments[1] || 'TBC';
    const weeks = explicitWeeks ?? computeWeeksBetween(dateInfo.startDate, dateInfo.endDate);
    const entryYear = Number(dateInfo.startDate.slice(0, 4)) || fallbackYear;
    const dedupKey = `${dateInfo.startDate}_${dateInfo.endDate}`;

    if (!seenKeys.has(dedupKey)) {
      seenKeys.add(dedupKey);
      drafts.push({
        tempId: `txt_${idx}_${Date.now()}`,
        year: entryYear,
        toyCollection,
        bookCollection,
        startDate: dateInfo.startDate,
        endDate: dateInfo.endDate,
        weeks,
        orderedToys: 0,
        orderedBooks: 0,
      });
    }
  });

  return drafts.sort((a, b) => a.startDate.localeCompare(b.startDate));
}
