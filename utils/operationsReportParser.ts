import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Configure PDF.js worker via Vite-bundled asset URL
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface ParsedOperationsReport {
  vendasMes?: number;
  invInicialComida?: number;
  perdasComida?: number;
  refeicoesComida?: number;
  promoComida?: number;
  invFinalComida?: number;
  invInicialPapel?: number;
  perdasPapel?: number;
  refeicoesPapel?: number;
  promoPapel?: number;
  invFinalPapel?: number;
  reportPeriod?: string;
  source: 'pdf-local' | 'pdf-ai' | 'excel';
  extractedCount: number;
}

const normalizeLabel = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-PT')
    .replace(/[^a-z0-9]+/g, '');

export function parseReportMonetaryNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const raw = String(value ?? '').trim();
  if (!raw || raw.includes('%')) return undefined;

  let text = raw.replace(/[\s\u00a0€EUR]/gi, '');
  if (!text) return undefined;

  const isNegativeParens = /^\(.*\)$/.test(text);
  text = text.replace(/[()]/g, '');

  // Must contain at least one digit and only valid numeric punctuation
  if (!/\d/.test(text) || !/^[+-]?[\d.,]+$/.test(text)) {
    return undefined;
  }

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    text =
      lastComma > lastDot
        ? text.replace(/\./g, '').replace(',', '.')
        : text.replace(/,/g, '');
  } else if (lastComma >= 0) {
    text = text.replace(',', '.');
  }

  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return undefined;
  return isNegativeParens ? -Math.abs(parsed) : parsed;
}

const countExtractedFields = (data: Partial<ParsedOperationsReport>): number => {
  const keys: (keyof ParsedOperationsReport)[] = [
    'vendasMes',
    'invInicialComida',
    'perdasComida',
    'refeicoesComida',
    'promoComida',
    'invFinalComida',
    'invInicialPapel',
    'perdasPapel',
    'refeicoesPapel',
    'promoPapel',
    'invFinalPapel',
  ];
  return keys.filter(k => typeof data[k] === 'number' && Number.isFinite(data[k] as number)).length;
};

const isVendasLiquidasProdutoLabel = (norm: string): boolean => {
  if (!norm) return false;
  if (norm === 'vendasliquidasproduto') return true;
  return (
    norm.startsWith('vendasliquidas') &&
    norm.includes('produto') &&
    !norm.includes('naoproduto') &&
    !norm.includes('ano') &&
    !norm.includes('drivethru') &&
    !norm.includes('frontcounter') &&
    !norm.includes('kiosk') &&
    !norm.includes('delivery') &&
    !norm.includes('mlovers')
  );
};

// ============================================================================
// EXCEL / CSV PARSER
// ============================================================================
const firstMonetaryInRange = (row: unknown[], start: number, end: number): number | undefined => {
  for (let i = Math.max(0, start); i < Math.min(end, row.length); i++) {
    const val = parseReportMonetaryNumber(row[i]);
    if (val !== undefined) return val;
  }
  return undefined;
};

const firstMonetaryInRowAfterLabel = (row: unknown[], labelCol: number): number | undefined => {
  for (let i = labelCol + 1; i < row.length; i++) {
    const val = parseReportMonetaryNumber(row[i]);
    if (val !== undefined) return val;
  }
  return undefined;
};

export async function parseOperationsReportExcel(file: File): Promise<ParsedOperationsReport> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const result: Partial<ParsedOperationsReport> = {};

  // Temporary fallback sums if "Total Perdas", "Total Promos", "Total Refeições" are absent
  let perdasBrutasFood: number | undefined;
  let perdasAcabadasFood: number | undefined;
  let perdasBrutasPaper: number | undefined;
  let perdasAcabadasPaper: number | undefined;
  let promoBrutasFood: number | undefined;
  let promoAcabadasFood: number | undefined;
  let promoBrutasPaper: number | undefined;
  let promoAcabadasPaper: number | undefined;
  let refGerenteFood: number | undefined;
  let refFuncFood: number | undefined;
  let refGerentePaper: number | undefined;
  let refFuncPaper: number | undefined;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false }) as unknown[][];
    if (!rows.length) continue;

    // Detect Vendas Liquidas Produto anywhere in the sheet
    if (result.vendasMes === undefined) {
      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const labelIdx = row.findIndex(
          cell => String(cell ?? '').trim() !== '' && parseReportMonetaryNumber(cell) === undefined
        );
        if (labelIdx >= 0) {
          const norm = normalizeLabel(row[labelIdx]);
          if (isVendasLiquidasProdutoLabel(norm)) {
            const val = firstMonetaryInRowAfterLabel(row, labelIdx);
            if (val !== undefined) {
              result.vendasMes = val;
              break;
            }
          }
        }
      }
    }

    // Detect Food / Paper table section in this sheet
    const headerIndex = rows.findIndex(row => {
      if (!Array.isArray(row)) return false;
      const norms = row.map(normalizeLabel);
      return norms.includes('food') && norms.includes('paper');
    });

    if (headerIndex >= 0) {
      const headers = rows[headerIndex].map(normalizeLabel);
      const foodCol = headers.indexOf('food');
      const paperCol = headers.indexOf('paper');
      const headerLen = rows[headerIndex].length;
      const foodEnd = paperCol > foodCol ? paperCol : headerLen;
      const paperEnd = paperCol > foodCol ? headerLen : foodCol;

      const dataRows = rows.slice(headerIndex + 1);
      for (const row of dataRows) {
        if (!Array.isArray(row)) continue;
        const labelIdx = row.findIndex(
          (cell, idx) =>
            idx < Math.min(foodCol, paperCol) &&
            String(cell ?? '').trim() !== '' &&
            parseReportMonetaryNumber(cell) === undefined
        );
        if (labelIdx < 0) continue;

        const norm = normalizeLabel(row[labelIdx]);
        const foodVal = firstMonetaryInRange(row, foodCol, foodEnd);
        const paperVal = firstMonetaryInRange(row, paperCol, paperEnd);

        if (norm.includes('stockabertura') || norm.includes('stockdeabertura')) {
          if (foodVal !== undefined) result.invInicialComida = foodVal;
          if (paperVal !== undefined) result.invInicialPapel = paperVal;
        } else if (norm.includes('stockdefecho') || norm.includes('stockfecho')) {
          if (foodVal !== undefined) result.invFinalComida = foodVal;
          if (paperVal !== undefined) result.invFinalPapel = paperVal;
        } else if (norm.includes('totalperdas')) {
          if (foodVal !== undefined) result.perdasComida = foodVal;
          if (paperVal !== undefined) result.perdasPapel = paperVal;
        } else if (norm.includes('totalpromos') || norm.includes('totalpromocoes')) {
          if (foodVal !== undefined) result.promoComida = foodVal;
          if (paperVal !== undefined) result.promoPapel = paperVal;
        } else if (norm.includes('totalrefeicoes')) {
          if (foodVal !== undefined) result.refeicoesComida = foodVal;
          if (paperVal !== undefined) result.refeicoesPapel = paperVal;
        } else if (norm.includes('perdasbrutas')) {
          if (foodVal !== undefined) perdasBrutasFood = foodVal;
          if (paperVal !== undefined) perdasBrutasPaper = paperVal;
        } else if (norm.includes('perdasacabadas')) {
          if (foodVal !== undefined) perdasAcabadasFood = foodVal;
          if (paperVal !== undefined) perdasAcabadasPaper = paperVal;
        } else if (norm.includes('promobrutas')) {
          if (foodVal !== undefined) promoBrutasFood = foodVal;
          if (paperVal !== undefined) promoBrutasPaper = paperVal;
        } else if (norm.includes('promoacabadas')) {
          if (foodVal !== undefined) promoAcabadasFood = foodVal;
          if (paperVal !== undefined) promoAcabadasPaper = paperVal;
        } else if (norm.includes('refeicaogerente')) {
          if (foodVal !== undefined) refGerenteFood = foodVal;
          if (paperVal !== undefined) refGerentePaper = paperVal;
        } else if (norm.includes('refeicaofuncionario')) {
          if (foodVal !== undefined) refFuncFood = foodVal;
          if (paperVal !== undefined) refFuncPaper = paperVal;
        }
      }
    }
  }

  // Apply component sums if total rows weren't explicitly found
  if (result.perdasComida === undefined && (perdasBrutasFood !== undefined || perdasAcabadasFood !== undefined)) {
    result.perdasComida = Number(((perdasBrutasFood || 0) + (perdasAcabadasFood || 0)).toFixed(2));
  }
  if (result.perdasPapel === undefined && (perdasBrutasPaper !== undefined || perdasAcabadasPaper !== undefined)) {
    result.perdasPapel = Number(((perdasBrutasPaper || 0) + (perdasAcabadasPaper || 0)).toFixed(2));
  }
  if (result.promoComida === undefined && (promoBrutasFood !== undefined || promoAcabadasFood !== undefined)) {
    result.promoComida = Number(((promoBrutasFood || 0) + (promoAcabadasFood || 0)).toFixed(2));
  }
  if (result.promoPapel === undefined && (promoBrutasPaper !== undefined || promoAcabadasPaper !== undefined)) {
    result.promoPapel = Number(((promoBrutasPaper || 0) + (promoAcabadasPaper || 0)).toFixed(2));
  }
  if (result.refeicoesComida === undefined && (refGerenteFood !== undefined || refFuncFood !== undefined)) {
    result.refeicoesComida = Number(((refGerenteFood || 0) + (refFuncFood || 0)).toFixed(2));
  }
  if (result.refeicoesPapel === undefined && (refGerentePaper !== undefined || refFuncPaper !== undefined)) {
    result.refeicoesPapel = Number(((refGerentePaper || 0) + (refFuncPaper || 0)).toFixed(2));
  }

  return {
    ...result,
    source: 'excel',
    extractedCount: countExtractedFields(result),
  };
}

// ============================================================================
// PDF PARSER (Local PDF.js Coordinate Extraction + Gemini Server Fallback)
// ============================================================================
interface PdfToken {
  x: number;
  width: number;
  str: string;
}

const mergeCloseHorizontalTokens = (items: PdfToken[]): PdfToken[] => {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const merged: PdfToken[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    const gap = curr.x - (prev.x + prev.width);
    const crossPercent = prev.str.includes('%') || curr.str.includes('%');
    if (gap < 8 && !crossPercent) {
      prev.str = `${prev.str} ${curr.str}`.replace(/\s+/g, ' ').trim();
      prev.width = Math.max(prev.width, curr.x + curr.width - prev.x);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
};

async function parseOperationsReportPdfLocal(file: File): Promise<ParsedOperationsReport> {
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);
  const doc = await pdfjsLib.getDocument({ data }).promise;

  const result: Partial<ParsedOperationsReport> = {};
  let foodX: number | null = null;
  let paperX: number | null = null;
  let inFoodPaperSection = false;

  let perdasBrutasFood: number | undefined;
  let perdasAcabadasFood: number | undefined;
  let perdasBrutasPaper: number | undefined;
  let perdasAcabadasPaper: number | undefined;
  let promoBrutasFood: number | undefined;
  let promoAcabadasFood: number | undefined;
  let promoBrutasPaper: number | undefined;
  let promoAcabadasPaper: number | undefined;
  let refGerenteFood: number | undefined;
  let refFuncFood: number | undefined;
  let refGerentePaper: number | undefined;
  let refFuncPaper: number | undefined;

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();

    const rowsMap = new Map<number, PdfToken[]>();
    for (const rawItem of content.items as any[]) {
      if (!rawItem?.str || !String(rawItem.str).trim()) continue;
      const y = Math.round((rawItem.transform?.[5] ?? 0) / 3) * 3;
      const x = rawItem.transform?.[4] ?? 0;
      const width = rawItem.width ?? 0;
      if (!rowsMap.has(y)) rowsMap.set(y, []);
      rowsMap.get(y)!.push({ x, width, str: String(rawItem.str).trim() });
    }

    const sortedYs = Array.from(rowsMap.keys()).sort((a, b) => b - a);
    const fullPageText = sortedYs
      .map(y => (rowsMap.get(y) || []).map(t => t.str).join(' '))
      .join(' ');

    if (!result.reportPeriod) {
      const periodMatch = fullPageText.match(
        /(\d{2}\/\d{2}\/20\d{2})\s*-\s*(\d{2}\/\d{2}\/20\d{2})/
      );
      if (periodMatch && !fullPageText.includes(`Ano anterior: ${periodMatch[0]}`)) {
        result.reportPeriod = `${periodMatch[1]} - ${periodMatch[2]}`;
      }
    }

    for (const y of sortedYs) {
      const tokens = mergeCloseHorizontalTokens(rowsMap.get(y) || []);
      if (!tokens.length) continue;

      const joinedNorm = normalizeLabel(tokens.map(t => t.str).join(' '));
      if (joinedNorm.includes('produtossemcomposicao')) {
        inFoodPaperSection = false;
      }

      // Detect "Food | % | Paper | %" column header row
      const foodTok = tokens.find(t => normalizeLabel(t.str) === 'food');
      const paperTok = tokens.find(t => normalizeLabel(t.str) === 'paper');
      if (foodTok && paperTok) {
        foodX = foodTok.x;
        paperX = paperTok.x;
        inFoodPaperSection = true;
        continue;
      }

      const firstTok = tokens[0];
      const normLabel = normalizeLabel(firstTok.str);

      // 1) Vendas Liquidas Produto (Page 1 Caixa section)
      if (result.vendasMes === undefined && isVendasLiquidasProdutoLabel(normLabel)) {
        for (let i = 1; i < tokens.length; i++) {
          const val = parseReportMonetaryNumber(tokens[i].str);
          if (val !== undefined) {
            result.vendasMes = val;
            break;
          }
        }
        continue;
      }

      // 2) Custo Food / Paper section (Page 3 & Page 4)
      if (!inFoodPaperSection && !normLabel.includes('stockabertura') && !normLabel.includes('stockdefecho')) {
        continue;
      }

      const valueTokens = tokens
        .slice(1)
        .map(t => ({ ...t, num: parseReportMonetaryNumber(t.str) }))
        .filter((t): t is PdfToken & { num: number } => t.num !== undefined);

      if (!valueTokens.length) continue;

      let foodVal: number | undefined;
      let paperVal: number | undefined;

      if (foodX !== null && paperX !== null) {
        for (const vt of valueTokens) {
          const distFood = Math.abs(vt.x - foodX);
          const distPaper = Math.abs(vt.x - paperX);
          if (distFood <= distPaper) {
            if (foodVal === undefined) foodVal = vt.num;
          } else {
            if (paperVal === undefined) paperVal = vt.num;
          }
        }
      } else {
        foodVal = valueTokens[0]?.num;
        paperVal = valueTokens[1]?.num;
      }

      if (normLabel.includes('stockabertura') || normLabel.includes('stockdeabertura')) {
        inFoodPaperSection = true;
        if (foodVal !== undefined) result.invInicialComida = foodVal;
        if (paperVal !== undefined) result.invInicialPapel = paperVal;
      } else if (normLabel.includes('stockdefecho') || normLabel.includes('stockfecho')) {
        inFoodPaperSection = true;
        if (foodVal !== undefined) result.invFinalComida = foodVal;
        if (paperVal !== undefined) result.invFinalPapel = paperVal;
      } else if (normLabel.includes('totalperdas')) {
        if (foodVal !== undefined) result.perdasComida = foodVal;
        if (paperVal !== undefined) result.perdasPapel = paperVal;
      } else if (normLabel.includes('totalpromos') || normLabel.includes('totalpromocoes')) {
        if (foodVal !== undefined) result.promoComida = foodVal;
        if (paperVal !== undefined) result.promoPapel = paperVal;
      } else if (normLabel.includes('totalrefeicoes')) {
        if (foodVal !== undefined) result.refeicoesComida = foodVal;
        if (paperVal !== undefined) result.refeicoesPapel = paperVal;
      } else if (normLabel.includes('perdasbrutas')) {
        if (foodVal !== undefined) perdasBrutasFood = foodVal;
        if (paperVal !== undefined) perdasBrutasPaper = paperVal;
      } else if (normLabel.includes('perdasacabadas')) {
        if (foodVal !== undefined) perdasAcabadasFood = foodVal;
        if (paperVal !== undefined) perdasAcabadasPaper = paperVal;
      } else if (normLabel.includes('promobrutas')) {
        if (foodVal !== undefined) promoBrutasFood = foodVal;
        if (paperVal !== undefined) promoBrutasPaper = paperVal;
      } else if (normLabel.includes('promoacabadas')) {
        if (foodVal !== undefined) promoAcabadasFood = foodVal;
        if (paperVal !== undefined) promoAcabadasPaper = paperVal;
      } else if (normLabel.includes('refeicaogerente')) {
        if (foodVal !== undefined) refGerenteFood = foodVal;
        if (paperVal !== undefined) refGerentePaper = paperVal;
      } else if (normLabel.includes('refeicaofuncionario')) {
        if (foodVal !== undefined) refFuncFood = foodVal;
        if (paperVal !== undefined) refFuncPaper = paperVal;
      }
    }
  }

  if (result.perdasComida === undefined && (perdasBrutasFood !== undefined || perdasAcabadasFood !== undefined)) {
    result.perdasComida = Number(((perdasBrutasFood || 0) + (perdasAcabadasFood || 0)).toFixed(2));
  }
  if (result.perdasPapel === undefined && (perdasBrutasPaper !== undefined || perdasAcabadasPaper !== undefined)) {
    result.perdasPapel = Number(((perdasBrutasPaper || 0) + (perdasAcabadasPaper || 0)).toFixed(2));
  }
  if (result.promoComida === undefined && (promoBrutasFood !== undefined || promoAcabadasFood !== undefined)) {
    result.promoComida = Number(((promoBrutasFood || 0) + (promoAcabadasFood || 0)).toFixed(2));
  }
  if (result.promoPapel === undefined && (promoBrutasPaper !== undefined || promoAcabadasPaper !== undefined)) {
    result.promoPapel = Number(((promoBrutasPaper || 0) + (promoAcabadasPaper || 0)).toFixed(2));
  }
  if (result.refeicoesComida === undefined && (refGerenteFood !== undefined || refFuncFood !== undefined)) {
    result.refeicoesComida = Number(((refGerenteFood || 0) + (refFuncFood || 0)).toFixed(2));
  }
  if (result.refeicoesPapel === undefined && (refGerentePaper !== undefined || refFuncPaper !== undefined)) {
    result.refeicoesPapel = Number(((refGerentePaper || 0) + (refFuncPaper || 0)).toFixed(2));
  }

  return {
    ...result,
    source: 'pdf-local',
    extractedCount: countExtractedFields(result),
  };
}

const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const str = String(reader.result || '');
      resolve(str.split(',')[1] || '');
    };
    reader.onerror = reject;
  });

async function parseOperationsReportPdfViaServer(file: File): Promise<ParsedOperationsReport> {
  const fileBase64 = await fileToBase64(file);
  const res = await fetch('/api/process-operations-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileBase64,
      mimeType: file.type || 'application/pdf',
    }),
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    throw new Error(json?.error || `Erro HTTP ${res.status}`);
  }
  if (!json) {
    throw new Error('Resposta vazia do servidor.');
  }

  const mapped: Partial<ParsedOperationsReport> = {
    vendasMes: typeof json.vendasMes === 'number' ? json.vendasMes : undefined,
    invInicialComida: typeof json.invInicialComida === 'number' ? json.invInicialComida : undefined,
    perdasComida: typeof json.perdasComida === 'number' ? json.perdasComida : undefined,
    refeicoesComida: typeof json.refeicoesComida === 'number' ? json.refeicoesComida : undefined,
    promoComida: typeof json.promoComida === 'number' ? json.promoComida : undefined,
    invFinalComida: typeof json.invFinalComida === 'number' ? json.invFinalComida : undefined,
    invInicialPapel: typeof json.invInicialPapel === 'number' ? json.invInicialPapel : undefined,
    perdasPapel: typeof json.perdasPapel === 'number' ? json.perdasPapel : undefined,
    refeicoesPapel: typeof json.refeicoesPapel === 'number' ? json.refeicoesPapel : undefined,
    promoPapel: typeof json.promoPapel === 'number' ? json.promoPapel : undefined,
    invFinalPapel: typeof json.invFinalPapel === 'number' ? json.invFinalPapel : undefined,
    reportPeriod: typeof json.reportPeriod === 'string' ? json.reportPeriod : undefined,
  };

  return {
    ...mapped,
    source: 'pdf-ai',
    extractedCount: countExtractedFields(mapped),
  };
}

export async function parseOperationsReportFile(file: File): Promise<ParsedOperationsReport> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    const localResult = await parseOperationsReportPdfLocal(file);
    if (localResult.extractedCount >= 6) {
      return localResult;
    }
    // Fallback to server Gemini OCR if scanned PDF or insufficient local text
    try {
      const serverResult = await parseOperationsReportPdfViaServer(file);
      if (serverResult.extractedCount > localResult.extractedCount) {
        return serverResult;
      }
    } catch (err) {
      if (localResult.extractedCount > 0) return localResult;
      throw err;
    }
    return localResult;
  }

  if (/\.(xlsx|xls|csv)$/i.test(lowerName)) {
    return parseOperationsReportExcel(file);
  }

  throw new Error('Formato não suportado. Selecione um ficheiro PDF ou Excel (.xlsx, .xls, .csv).');
}
