import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HistoryEntry, HourlyProjection } from '../types';
import {
  ArrowDownUp,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Database,
  Eraser,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';

interface HistoryForecastProps {
  history: HistoryEntry[];
  setHistory: React.Dispatch<React.SetStateAction<HistoryEntry[]>>;
  targetDate: string;
  setTargetDate: (date: string) => void;
  targetSales: number;
  setTargetSales: (val: number) => void;
  setHourlyData: (data: HourlyProjection[]) => void;
  onApplyForecast?: (sales: number, hourlyData: HourlyProjection[], dateOverride?: string) => void;
  onNavigateToPositioning: () => void;
  isSyncing?: boolean;
  lastSync?: string | null;
  selectedShift: string;
}

const HOUR_LABELS = [
  '06:00',
  '07:00',
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
  '20:00',
  '21:00',
  '22:00',
  '23:00',
  '00:00',
  '01:00',
  '02:00',
  '03:00',
  '04:00',
  '05:00',
] as const;

const HOUR_SLOT_KEYS = [
  '06:00-07:00',
  '07:00-08:00',
  '08:00-09:00',
  '09:00-10:00',
  '10:00-11:00',
  '11:00-12:00',
  '12:00-13:00',
  '13:00-14:00',
  '14:00-15:00',
  '15:00-16:00',
  '16:00-17:00',
  '17:00-18:00',
  '18:00-19:00',
  '19:00-20:00',
  '20:00-21:00',
  '21:00-22:00',
  '22:00-23:00',
  '23:00-00:00',
  '00:00-01:00',
  '01:00-02:00',
  '02:00-03:00',
  '03:00-04:00',
  '04:00-05:00',
  '05:00-06:00',
] as const;

const WEEKDAY_NAMES = [
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
  'Domingo',
] as const;

const ROW_TO_DAY_OF_WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

type GridMatrix = (number | null)[][];

const createEmptyGrid = (): GridMatrix =>
  Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => null));

const formatDateISO = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const parseLocalDate = (dateStr: string): Date => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const getLocalTodayISO = (): string => formatDateISO(new Date());

const getMondayOfDate = (dateStr: string): string => {
  const dt = parseLocalDate(dateStr);
  const day = dt.getDay(); // 0=Dom, 1=Seg..6=Sáb
  const diff = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diff);
  return formatDateISO(dt);
};

const addDaysISO = (dateStr: string, offset: number): string => {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + offset);
  return formatDateISO(dt);
};

const formatShortDate = (dateStr: string): string => {
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y.slice(-2)}`;
};

const formatFullDate = (dateStr: string): string => {
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
};

const getISOWeekInfo = (mondayDateStr: string): { week: number; isoYear: number } => {
  const [y, m, d] = mondayDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + 4 - (dt.getUTCDay() || 7));
  const isoYear = dt.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { week, isoYear };
};

const formatEuro = (val: number): string => {
  const fixed = (Math.round(val * 100) / 100).toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const spacedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${spacedInt},${decPart} €`;
};

const formatCompactCell = (val: number | null): string => {
  if (val === null || !Number.isFinite(val)) return '';
  if (Math.abs(val - Math.round(val)) < 0.005) {
    return String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  const fixed = val.toFixed(2).replace(/0$/, '');
  const [intPart, decPart] = fixed.split('.');
  const spacedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return decPart ? `${spacedInt},${decPart}` : spacedInt;
};

const parseSalesNumber = (raw: string): number | null => {
  const cleaned = raw.replace(/[\u00A0\s€]/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '—') return null;

  let normalized = cleaned;
  const hasComma = normalized.includes(',');
  const hasDot = normalized.includes('.');

  if (hasComma && hasDot) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = normalized.replace(/,/g, '.');
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/\./g, '');
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
};

const getHeatmapStyle = (val: number | null, maxVal: number): React.CSSProperties => {
  if (val === null || val <= 0) {
    return { backgroundColor: '#FEFCE8' };
  }
  const safeMax = Math.max(1, maxVal);
  const ratio = Math.min(1, Math.max(0, val / safeMax));
  const alpha = 0.09 + ratio * 0.34;
  return {
    backgroundColor: `rgba(22, 163, 74, ${alpha.toFixed(3)})`,
  };
};

const getShiftLabel = (shift: string): string => {
  if (shift === 'ABERTURA') return 'Abertura';
  if (shift === 'INTERMEDIO') return 'Intermédio';
  if (shift === 'FECHO') return 'Fecho';
  if (shift === 'MADRUGADA') return 'Madrugada';
  return shift;
};

interface WeekGroup {
  monday: string;
  sunday: string;
  dates: string[];
  week: number;
  isoYear: number;
  yearsInWeek: string[];
  entriesByDate: Map<string, HistoryEntry>;
  weeklyTotal: number;
  filledDaysCount: number;
  maxCell: number;
  activeSlotIndices: number[];
}

interface FeedbackNotice {
  type: 'success' | 'info' | 'error';
  message: string;
}

export const HistoryForecast: React.FC<HistoryForecastProps> = ({
  history,
  setHistory,
  targetDate,
  setTargetDate,
  setTargetSales,
  setHourlyData,
  onApplyForecast,
  onNavigateToPositioning,
  isSyncing = false,
  lastSync = null,
  selectedShift,
}) => {
  const currentWeekMonday = useMemo(() => getMondayOfDate(getLocalTodayISO()), []);

  const [selectedMonday, setSelectedMonday] = useState<string>(() =>
    getMondayOfDate(targetDate || getLocalTodayISO())
  );
  const [gridValues, setGridValues] = useState<GridMatrix>(() => createEmptyGrid());
  const [focusedCell, setFocusedCell] = useState<{ row: number; col: number } | null>(null);
  const [editingText, setEditingText] = useState<string>('');
  const [feedback, setFeedback] = useState<FeedbackNotice | null>(null);
  const [manualPasteOpen, setManualPasteOpen] = useState(false);
  const [manualPasteText, setManualPasteText] = useState('');

  // Section 2 filters & accordion state
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [expandedWeeks, setExpandedWeeks] = useState<Set<string>>(new Set());
  const [weekViewModes, setWeekViewModes] = useState<Record<string, 'all' | 'active'>>({});
  const [confirmDeleteWeek, setConfirmDeleteWeek] = useState<string | null>(null);

  const topPanelRef = useRef<HTMLDivElement>(null);
  const manualTextareaRef = useRef<HTMLTextAreaElement>(null);
  const cellInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const autoExpandedInitialRef = useRef(false);

  const selectedWeekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysISO(selectedMonday, i)),
    [selectedMonday]
  );

  const selectedWeekInfo = useMemo(
    () => getISOWeekInfo(selectedMonday),
    [selectedMonday]
  );

  const existingEntriesForSelectedWeek = useMemo(() => {
    const dateSet = new Set(selectedWeekDates);
    return history.filter(h => dateSet.has(h.date));
  }, [history, selectedWeekDates]);

  // Grid totals & max for heatmap
  const { rowTotals, colTotals, grandTotal, gridMaxCell, hasAnyGridValue } = useMemo(() => {
    const rTotals = Array.from({ length: 7 }, () => 0);
    const cTotals = Array.from({ length: 24 }, () => 0);
    let maxVal = 0;
    let hasValue = false;

    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 24; c++) {
        const val = gridValues[r][c];
        if (val !== null && val > 0) {
          hasValue = true;
          rTotals[r] += val;
          cTotals[c] += val;
          if (val > maxVal) maxVal = val;
        }
      }
    }

    const total = rTotals.reduce((acc, v) => acc + v, 0);
    return {
      rowTotals: rTotals,
      colTotals: cTotals,
      grandTotal: total,
      gridMaxCell: maxVal,
      hasAnyGridValue: hasValue,
    };
  }, [gridValues]);

  // Auto-dismiss feedback notice cleanly after 5s
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    if (manualPasteOpen) {
      setTimeout(() => manualTextareaRef.current?.focus(), 40);
    }
  }, [manualPasteOpen]);

  // TSV Clipboard Parser (preserves leading/internal empty tab cells!)
  const applyTsvPaste = (rawText: string, startRow = 0, startCol = 0) => {
    const normalizedText = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalizedText.split('\n');

    while (lines.length > 0 && lines[lines.length - 1].replace(/\t/g, '').trim() === '') {
      lines.pop();
    }

    if (lines.length === 0) {
      setFeedback({
        type: 'error',
        message: 'A área de transferência está vazia ou não contém valores de vendas.',
      });
      return false;
    }

    const maxRows = Math.min(lines.length, 7 - startRow);
    let updatedCells = 0;
    let pastedNumericCells = 0;

    setGridValues(prev => {
      const next = prev.map(row => [...row]);
      for (let rOff = 0; rOff < maxRows; rOff++) {
        const targetRow = startRow + rOff;
        const rawCells = lines[rOff].split('\t');
        const maxCols = Math.min(rawCells.length, 24 - startCol);
        for (let cOff = 0; cOff < maxCols; cOff++) {
          const targetCol = startCol + cOff;
          const parsed = parseSalesNumber(rawCells[cOff]);
          next[targetRow][targetCol] = parsed;
          updatedCells++;
          if (parsed !== null && parsed > 0) pastedNumericCells++;
        }
      }
      return next;
    });

    if (updatedCells === 0) {
      setFeedback({
        type: 'error',
        message: 'Não foi possível detetar células válidas no texto colado.',
      });
      return false;
    }

    setFocusedCell(null);
    setEditingText('');
    setFeedback({
      type: 'success',
      message: `${maxRows} ${maxRows === 1 ? 'dia colado' : 'dias colados'} com sucesso (${pastedNumericCells} faixas com vendas).`,
    });
    return true;
  };

  const handlePasteFromPortal = async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        setManualPasteText('');
        setManualPasteOpen(true);
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText || clipText.replace(/[\r\n\t\s]/g, '') === '') {
        setFeedback({
          type: 'error',
          message: 'A área de transferência está vazia. Copie primeiro a grelha no portal.',
        });
        return;
      }
      applyTsvPaste(clipText, 0, 0);
    } catch {
      setManualPasteText('');
      setManualPasteOpen(true);
      setFeedback({
        type: 'info',
        message: 'Permissão automática bloqueada pelo browser. Cole com Ctrl+V na caixa aberta.',
      });
    }
  };

  const handleGridContainerPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const text = e.clipboardData?.getData('text/plain');
    if (!text) return;

    const isMultiCell = text.includes('\t') || text.includes('\n') || text.includes('\r');
    if (isMultiCell || !focusedCell) {
      e.preventDefault();
      const startRow = focusedCell ? focusedCell.row : 0;
      const startCol = focusedCell ? focusedCell.col : 0;
      applyTsvPaste(text, startRow, startCol);
    }
  };

  const commitCellEdit = (row: number, col: number, raw: string) => {
    const parsed = parseSalesNumber(raw);
    setGridValues(prev => {
      const next = prev.map(r => [...r]);
      next[row][col] = parsed;
      return next;
    });
  };

  const handleCellFocus = (row: number, col: number) => {
    setFocusedCell({ row, col });
    const current = gridValues[row][col];
    setEditingText(current === null ? '' : String(current).replace('.', ','));
  };

  const handleCellChange = (row: number, col: number, raw: string) => {
    setEditingText(raw);
    const parsed = parseSalesNumber(raw);
    setGridValues(prev => {
      const next = prev.map(r => [...r]);
      next[row][col] = parsed;
      return next;
    });
  };

  const handleCellBlur = (row: number, col: number) => {
    commitCellEdit(row, col, editingText);
    setFocusedCell(prev => (prev && prev.row === row && prev.col === col ? null : prev));
  };

  const moveCellFocus = (row: number, col: number) => {
    const clampedRow = Math.max(0, Math.min(6, row));
    const clampedCol = Math.max(0, Math.min(23, col));
    const key = `${clampedRow}_${clampedCol}`;
    cellInputRefs.current[key]?.focus();
  };

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      moveCellFocus(row + 1, col);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCellFocus(row - 1, col);
    }
  };

  const handleClearGrid = () => {
    setGridValues(createEmptyGrid());
    setFocusedCell(null);
    setEditingText('');
    setFeedback({ type: 'info', message: 'Grelha limpa.' });
  };

  const handleLoadExistingWeekIntoGrid = (mondayStr: string) => {
    const dates = Array.from({ length: 7 }, (_, i) => addDaysISO(mondayStr, i));
    const byDate = new Map<string, HistoryEntry>(history.map(h => [h.date, h]));
    const loadedGrid = createEmptyGrid();

    dates.forEach((dateStr, rIdx) => {
      const entry = byDate.get(dateStr);
      if (!entry) return;
      HOUR_SLOT_KEYS.forEach((slotKey, cIdx) => {
        const val = entry.slots?.[slotKey]?.sales;
        loadedGrid[rIdx][cIdx] = typeof val === 'number' && val > 0 ? val : null;
      });
    });

    setSelectedMonday(mondayStr);
    setGridValues(loadedGrid);
    setFocusedCell(null);
    setEditingText('');
    const info = getISOWeekInfo(mondayStr);
    setFeedback({
      type: 'info',
      message: `Semana ${info.week} (${info.isoYear}) carregada no quadro para edição.`,
    });
    topPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSaveWeekPlan = () => {
    if (!hasAnyGridValue && existingEntriesForSelectedWeek.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Cole ou preencha pelo menos um valor de vendas antes de registar a planificação.',
      });
      return;
    }

    setHistory(prev => {
      const map = new Map<string, HistoryEntry>();
      prev.forEach(item => {
        if (item.date) map.set(item.date, item);
      });

      selectedWeekDates.forEach((dateStr, rowIdx) => {
        const existing = map.get(dateStr);
        const nextSlots: Record<string, { sales: number; gc: number }> = {};
        let dailyTotalSales = 0;
        let dailyTotalGC = 0;

        HOUR_SLOT_KEYS.forEach((slotKey, colIdx) => {
          const salesVal = gridValues[rowIdx][colIdx];
          const cleanSales = salesVal !== null && salesVal > 0 ? Math.round(salesVal * 100) / 100 : 0;
          const existingGc = existing?.slots?.[slotKey]?.gc || 0;

          if (cleanSales > 0 || existingGc > 0) {
            nextSlots[slotKey] = {
              sales: cleanSales,
              gc: existingGc,
            };
          }
          dailyTotalSales += cleanSales;
          dailyTotalGC += existingGc;
        });

        const roundedDailyTotal = Math.round(dailyTotalSales * 100) / 100;
        const preservedTotalGC =
          dailyTotalGC > 0 ? Math.round(dailyTotalGC) : existing?.totalGC || 0;

        map.set(dateStr, {
          id: existing?.id || crypto.randomUUID(),
          date: dateStr,
          dayOfWeek: ROW_TO_DAY_OF_WEEK[rowIdx],
          totalSales: roundedDailyTotal,
          totalGC: preservedTotalGC,
          slots: nextSlots,
        });
      });

      return Array.from(map.values());
    });

    setExpandedWeeks(prev => {
      const next = new Set(prev);
      next.add(selectedMonday);
      return next;
    });

    setFeedback({
      type: 'success',
      message: `Planificação da Semana ${selectedWeekInfo.week} · ${selectedWeekInfo.isoYear} registada (${formatEuro(grandTotal)}).`,
    });
  };

  // Build weekly groups from history
  const allWeekGroups = useMemo<WeekGroup[]>(() => {
    const groupsMap = new Map<string, HistoryEntry[]>();

    history.forEach(entry => {
      if (!entry.date || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return;
      const monday = getMondayOfDate(entry.date);
      const list = groupsMap.get(monday) || [];
      list.push(entry);
      groupsMap.set(monday, list);
    });

    const groups: WeekGroup[] = [];

    groupsMap.forEach((entries, monday) => {
      const dates = Array.from({ length: 7 }, (_, i) => addDaysISO(monday, i));
      const sunday = dates[6];
      const { week, isoYear } = getISOWeekInfo(monday);
      const entriesByDate = new Map<string, HistoryEntry>();
      entries.forEach(e => entriesByDate.set(e.date, e));

      let weeklyTotal = 0;
      let maxCell = 0;
      const activeHourSet = new Set<number>();
      const yearSet = new Set<string>([String(isoYear)]);

      dates.forEach(d => {
        yearSet.add(d.slice(0, 4));
        const entry = entriesByDate.get(d);
        if (!entry) return;
        weeklyTotal += Number(entry.totalSales || 0);
        HOUR_SLOT_KEYS.forEach((slotKey, cIdx) => {
          const s = Number(entry.slots?.[slotKey]?.sales || 0);
          if (s > 0) {
            activeHourSet.add(cIdx);
            if (s > maxCell) maxCell = s;
          }
        });
      });

      const activeSlotIndices =
        activeHourSet.size > 0
          ? Array.from(activeHourSet).sort((a, b) => a - b)
          : HOUR_SLOT_KEYS.map((_, idx) => idx);

      groups.push({
        monday,
        sunday,
        dates,
        week,
        isoYear,
        yearsInWeek: Array.from(yearSet),
        entriesByDate,
        weeklyTotal: Math.round(weeklyTotal * 100) / 100,
        filledDaysCount: entriesByDate.size,
        maxCell,
        activeSlotIndices,
      });
    });

    return groups;
  }, [history]);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    history.forEach(entry => {
      if (entry.date && entry.date.length >= 4) {
        years.add(entry.date.slice(0, 4));
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [history]);

  const visibleWeeks = useMemo(() => {
    const filtered = allWeekGroups.filter(
      g => yearFilter === 'ALL' || g.yearsInWeek.includes(yearFilter)
    );
    return filtered.sort((a, b) =>
      sortOrder === 'desc'
        ? b.monday.localeCompare(a.monday)
        : a.monday.localeCompare(b.monday)
    );
  }, [allWeekGroups, yearFilter, sortOrder]);

  // Expand current week (if present) or most recent week by default once loaded
  useEffect(() => {
    if (autoExpandedInitialRef.current || allWeekGroups.length === 0) return;
    autoExpandedInitialRef.current = true;
    const hasCurrent = allWeekGroups.some(g => g.monday === currentWeekMonday);
    const defaultWeek = hasCurrent
      ? currentWeekMonday
      : [...allWeekGroups].sort((a, b) => b.monday.localeCompare(a.monday))[0]?.monday;
    if (defaultWeek) {
      setExpandedWeeks(new Set([defaultWeek]));
    }
  }, [allWeekGroups, currentWeekMonday]);

  const toggleWeekAccordion = (monday: string) => {
    setExpandedWeeks(prev => {
      const next = new Set(prev);
      if (next.has(monday)) next.delete(monday);
      else next.add(monday);
      return next;
    });
  };

  const handleDeleteWeek = (group: WeekGroup) => {
    const datesToRemove = new Set(group.dates);
    setHistory(prev => prev.filter(entry => !datesToRemove.has(entry.date)));
    setConfirmDeleteWeek(null);
    setFeedback({
      type: 'info',
      message: `Semana ${group.week} · ${group.isoYear} eliminada do histórico.`,
    });
  };

  const handleApplyDayToPositioning = (entry: HistoryEntry) => {
    const hourlyProjections: HourlyProjection[] = HOUR_SLOT_KEYS.map(slotKey => {
      const slot = entry.slots?.[slotKey];
      const sales = Number(slot?.sales || 0);
      const gc = Number(slot?.gc || 0);
      return {
        hour: slotKey.replace(/:00/g, 'h'),
        totalSales: Math.round(sales * 100) / 100,
        totalGC: Math.round(gc),
        channelGC: {
          counter: Math.round(gc * 0.15),
          sok: Math.round(gc * 0.73),
          drive: Math.round(gc * 0.05),
          delivery: Math.round(gc * 0.07),
        },
      };
    });

    setTargetDate(entry.date);
    if (onApplyForecast) {
      onApplyForecast(entry.totalSales, hourlyProjections, entry.date);
    } else {
      setTargetSales(entry.totalSales);
      setHourlyData(hourlyProjections);
    }
    onNavigateToPositioning();
  };

  return (
    <div className="space-y-6 pb-8 animate-fade-in">
      {/* =========================================================
          SECÇÃO 1: QUADRO DE COLAGEM & REGISTO SEMANAL
         ========================================================= */}
      <section
        ref={topPanelRef}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
      >
        {/* Top Brand & Sync Header */}
        <div className="bg-[#0B331E] text-white px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b-2 border-[#FFC72C]">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-white">
              Previsão &amp; Vendas — Planificação Semanal
            </h2>
            <p className="text-xs text-emerald-100/80 mt-0.5">
              Cole a tabela horária aprovada do portal (Segunda a Domingo · 06:00 às 05:00) e registe a semana.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-emerald-100">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {isSyncing ? (
                <>
                  <RefreshCw size={13} className="animate-spin text-[#FFC72C]" />
                  <span>A sincronizar com a nuvem...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} className="text-[#FFC72C]" />
                  <span>Base de dados sincronizada</span>
                  {lastSync && (
                    <span className="text-emerald-200/75 tabular-nums">· {lastSync}</span>
                  )}
                </>
              )}
            </span>
          </div>
        </div>

        {/* Week Selector & Action Toolbar */}
        <div className="px-5 py-4 bg-slate-50/70 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          {/* Week Selector */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setSelectedMonday(prev => addDaysISO(prev, -7))}
                className="px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 border-r border-slate-200"
              >
                <ChevronLeft size={14} />
                <span>Semana Anterior</span>
              </button>

              <label className="relative inline-flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-slate-50 transition-colors">
                <Calendar size={14} className="text-[#134E2E] shrink-0" />
                <input
                  type="date"
                  value={selectedMonday}
                  onChange={e => {
                    if (e.target.value) {
                      setSelectedMonday(getMondayOfDate(e.target.value));
                    }
                  }}
                  aria-label="Selecionar data da semana"
                  className="text-xs font-semibold text-slate-800 bg-transparent outline-none tabular-nums cursor-pointer"
                />
              </label>

              <button
                type="button"
                onClick={() => setSelectedMonday(prev => addDaysISO(prev, 7))}
                className="px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 border-l border-slate-200"
              >
                <span>Semana Seguinte</span>
                <ChevronRight size={14} />
              </button>
            </div>

            {selectedMonday !== currentWeekMonday && (
              <button
                type="button"
                onClick={() => setSelectedMonday(currentWeekMonday)}
                className="px-3 py-2 text-xs font-semibold text-[#134E2E] bg-white border border-slate-300 rounded-lg hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
              >
                Semana Atual
              </button>
            )}

            <div className="flex flex-wrap items-center gap-2 pl-1 text-xs">
              <span className="font-bold text-[#0B331E] text-sm tabular-nums">
                Semana {selectedWeekInfo.week}
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-medium text-slate-700 tabular-nums">
                {formatFullDate(selectedWeekDates[0])} a {formatFullDate(selectedWeekDates[6])}
              </span>
              {existingEntriesForSelectedWeek.length > 0 && (
                <>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => handleLoadExistingWeekIntoGrid(selectedMonday)}
                    className="text-xs font-semibold text-[#134E2E] underline decoration-emerald-600/40 hover:decoration-[#134E2E] transition-colors whitespace-nowrap"
                  >
                    Já registada ({existingEntriesForSelectedWeek.length}/7 dias) — Carregar no quadro
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handlePasteFromPortal}
              className="px-4 py-2 rounded-lg bg-[#0B331E] hover:bg-[#134E2E] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ClipboardPaste size={15} className="text-[#FFC72C]" />
              <span>Colar do Portal</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setManualPasteText('');
                setManualPasteOpen(prev => !prev);
              }}
              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Abrir caixa de colagem manual (Ctrl+V)"
            >
              Colagem Manual
            </button>

            <button
              type="button"
              onClick={handleClearGrid}
              className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eraser size={14} />
              <span>Limpar Grelha</span>
            </button>

            <button
              type="button"
              onClick={handleSaveWeekPlan}
              className="px-4 py-2 rounded-lg bg-[#FFC72C] hover:bg-[#f2b817] text-[#0B331E] text-xs font-bold inline-flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save size={15} />
              <span>Registar Planificação</span>
            </button>
          </div>
        </div>

        {/* Inline Feedback Notice */}
        {feedback && (
          <div
            className={`px-5 py-2.5 text-xs font-medium flex items-center justify-between gap-3 border-b ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-[#0B331E] border-emerald-200'
                : feedback.type === 'error'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' && <CheckCircle2 size={15} className="text-emerald-700 shrink-0" />}
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded hover:bg-black/5 transition-colors shrink-0"
              aria-label="Fechar mensagem"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Fallback Manual Paste Drawer (when clipboard API is blocked or requested) */}
        {manualPasteOpen && (
          <div className="px-5 py-4 bg-amber-50/70 border-b border-amber-200">
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-xs font-semibold text-slate-800">
                Colagem manual: clique na caixa abaixo e prima <kbd className="px-1.5 py-0.5 bg-white border border-slate-300 rounded text-[11px]">Ctrl+V</kbd> / <kbd className="px-1.5 py-0.5 bg-white border border-slate-300 rounded text-[11px]">Cmd+V</kbd> para preencher automaticamente a grelha.
              </p>
              <button
                type="button"
                onClick={() => setManualPasteOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800 rounded"
                aria-label="Fechar caixa de colagem"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <textarea
                ref={manualTextareaRef}
                value={manualPasteText}
                onChange={e => setManualPasteText(e.target.value)}
                onPaste={e => {
                  const text = e.clipboardData?.getData('text/plain');
                  if (text) {
                    e.preventDefault();
                    const ok = applyTsvPaste(text, 0, 0);
                    if (ok) {
                      setManualPasteOpen(false);
                      setManualPasteText('');
                    }
                  }
                }}
                rows={3}
                placeholder="Cole aqui os dados copiados do portal (7 linhas × 24 colunas separadas por tabulação)..."
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#134E2E]"
              />
              <div className="flex sm:flex-col justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const ok = applyTsvPaste(manualPasteText, 0, 0);
                    if (ok) {
                      setManualPasteOpen(false);
                      setManualPasteText('');
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-[#0B331E] hover:bg-[#134E2E] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Aplicar à Grelha
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Excel-Format 7×24 Paste & Edit Grid */}
        <div
          className="overflow-x-auto outline-none"
          onPaste={handleGridContainerPaste}
          tabIndex={-1}
        >
          <table className="w-full border-collapse text-xs select-none">
            <thead>
              <tr className="bg-[#0B331E] text-white">
                <th className="sticky left-0 z-20 bg-[#0B331E] px-2.5 py-2.5 text-left font-semibold border-b border-r border-emerald-900 w-[78px] min-w-[78px]">
                  Data
                </th>
                <th className="sticky left-[78px] z-20 bg-[#0B331E] px-1.5 py-2.5 text-center font-semibold border-b border-r border-emerald-900 w-[40px] min-w-[40px]">
                  Dia
                </th>
                <th className="sticky left-[118px] z-20 bg-[#0B331E] px-2.5 py-2.5 text-left font-semibold border-b border-r border-emerald-900 w-[90px] min-w-[90px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.35)]">
                  Dia Sem.
                </th>
                {HOUR_LABELS.map(hour => (
                  <th
                    key={hour}
                    className="px-1.5 py-2.5 text-center font-semibold border-b border-r border-emerald-900/70 min-w-[66px] w-[66px] tabular-nums"
                  >
                    {hour}
                  </th>
                ))}
                <th className="sticky right-0 z-20 bg-[#0B331E] px-3 py-2.5 text-right font-bold text-[#FFC72C] border-b border-l border-emerald-900 min-w-[118px] w-[118px] shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.35)]">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {selectedWeekDates.map((dateStr, rowIdx) => {
                const isEven = rowIdx % 2 === 0;
                const fixedBg = isEven ? 'bg-white' : 'bg-slate-50';
                const rowTotal = rowTotals[rowIdx];

                return (
                  <tr key={dateStr} className="group border-b border-slate-200">
                    <td
                      className={`sticky left-0 z-10 ${fixedBg} group-hover:bg-emerald-50/40 px-2.5 py-1.5 text-left font-medium text-slate-700 border-r border-slate-200 tabular-nums w-[78px] min-w-[78px]`}
                    >
                      {formatShortDate(dateStr)}
                    </td>
                    <td
                      className={`sticky left-[78px] z-10 ${fixedBg} group-hover:bg-emerald-50/40 px-1.5 py-1.5 text-center font-semibold text-slate-500 border-r border-slate-200 tabular-nums w-[40px] min-w-[40px]`}
                    >
                      {rowIdx + 1}
                    </td>
                    <td
                      className={`sticky left-[118px] z-10 ${fixedBg} group-hover:bg-emerald-50/40 px-2.5 py-1.5 text-left font-semibold text-slate-800 border-r border-slate-300 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] w-[90px] min-w-[90px]`}
                    >
                      {WEEKDAY_NAMES[rowIdx]}
                    </td>

                    {HOUR_LABELS.map((hour, colIdx) => {
                      const val = gridValues[rowIdx][colIdx];
                      const isFocused =
                        focusedCell?.row === rowIdx && focusedCell?.col === colIdx;
                      const displayVal = isFocused ? editingText : formatCompactCell(val);

                      return (
                        <td
                          key={hour}
                          style={getHeatmapStyle(val, gridMaxCell)}
                          className="p-0 border-r border-slate-200/90 min-w-[66px] w-[66px] h-9"
                        >
                          <input
                            ref={el => {
                              cellInputRefs.current[`${rowIdx}_${colIdx}`] = el;
                            }}
                            type="text"
                            inputMode="decimal"
                            value={displayVal}
                            onFocus={() => handleCellFocus(rowIdx, colIdx)}
                            onChange={e => handleCellChange(rowIdx, colIdx, e.target.value)}
                            onBlur={() => handleCellBlur(rowIdx, colIdx)}
                            onKeyDown={e => handleCellKeyDown(e, rowIdx, colIdx)}
                            aria-label={`${WEEKDAY_NAMES[rowIdx]} ${hour}`}
                            placeholder=""
                            className={`w-full h-9 px-1.5 text-right text-xs tabular-nums bg-transparent outline-none transition-shadow ${
                              val !== null && val > 0
                                ? 'font-semibold text-[#0B331E]'
                                : 'font-normal text-slate-500'
                            } focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[#134E2E]`}
                          />
                        </td>
                      );
                    })}

                    <td
                      className={`sticky right-0 z-10 ${fixedBg} group-hover:bg-emerald-50/40 px-3 py-1.5 text-right font-bold text-[#0B331E] border-l border-slate-300 shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.08)] tabular-nums min-w-[118px] w-[118px]`}
                    >
                      {formatEuro(rowTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 border-t-2 border-slate-300">
                <td
                  colSpan={3}
                  className="sticky left-0 z-20 bg-slate-100 px-3 py-2.5 text-left font-bold text-[#0B331E] border-r border-slate-300 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]"
                >
                  Totais da Semana
                </td>
                {colTotals.map((colSum, colIdx) => (
                  <td
                    key={HOUR_LABELS[colIdx]}
                    className="px-1.5 py-2.5 text-right font-semibold text-slate-700 border-r border-slate-200 tabular-nums"
                  >
                    {colSum > 0 ? formatCompactCell(colSum) : '—'}
                  </td>
                ))}
                <td className="sticky right-0 z-20 bg-[#0B331E] text-[#FFC72C] px-3 py-2.5 text-right font-bold border-l border-emerald-900 shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.2)] tabular-nums">
                  {formatEuro(grandTotal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Dica: pode premir <span className="font-semibold text-slate-700">Ctrl+V</span> diretamente sobre qualquer célula para colar uma semana inteira ou ajustar um bloco a partir dessa hora.
          </span>
          <span className="tabular-nums">
            Total semanal em edição: <strong className="text-[#0B331E]">{formatEuro(grandTotal)}</strong>
          </span>
        </div>
      </section>

      {/* =========================================================
          SECÇÃO 2: QUADRO DE PLANIFICAÇÕES REGISTADAS POR SEMANA
         ========================================================= */}
      <section className="space-y-4">
        {/* Section Header & Filters */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm px-5 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-[#0B331E]">
              Planificações Registadas por Semana
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5 tabular-nums">
              <span>{visibleWeeks.length} {visibleWeeks.length === 1 ? 'semana' : 'semanas'}</span>
              <span aria-hidden="true">·</span>
              <span>Turno ativo para aplicar: <strong className="text-slate-700">{getShiftLabel(selectedShift)}</strong></span>
              {targetDate && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Data ativa no Posicionamento: <strong className="text-[#134E2E]">{formatFullDate(targetDate)}</strong></span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Year Filter */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setYearFilter('ALL')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  yearFilter === 'ALL'
                    ? 'bg-[#0B331E] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos os anos
              </button>
              {availableYears.map(year => (
                <button
                  key={year}
                  type="button"
                  onClick={() => setYearFilter(year)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    yearFilter === year
                      ? 'bg-[#0B331E] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {year}
                </button>
              ))}
            </div>

            {/* Sort Toggle */}
            <button
              type="button"
              onClick={() => setSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'))}
              className="px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowDownUp size={14} className="text-[#134E2E]" />
              <span>{sortOrder === 'desc' ? 'Mais recentes primeiro' : 'Ordem cronológica crescente'}</span>
            </button>
          </div>
        </div>

        {/* Empty State */}
        {visibleWeeks.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
            <Database size={36} className="mx-auto mb-3 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              Sem planificações registadas para os filtros selecionados.
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Use o botão &ldquo;Colar do Portal&rdquo; acima para registar a primeira semana de previsão.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleWeeks.map(group => {
              const isExpanded = expandedWeeks.has(group.monday);
              const viewMode = weekViewModes[group.monday] || 'active';
              const displayedIndices =
                viewMode === 'all'
                  ? HOUR_SLOT_KEYS.map((_, idx) => idx)
                  : group.activeSlotIndices;
              const isCurrentWeek = group.monday === currentWeekMonday;
              const containsTargetDate = group.dates.includes(targetDate);
              const isConfirmingDelete = confirmDeleteWeek === group.monday;

              // Hourly column totals for this week
              const weekColTotals = displayedIndices.map(cIdx => {
                const slotKey = HOUR_SLOT_KEYS[cIdx];
                return group.dates.reduce((sum, d) => {
                  const e = group.entriesByDate.get(d);
                  return sum + Number(e?.slots?.[slotKey]?.sales || 0);
                }, 0);
              });

              return (
                <article
                  key={group.monday}
                  className={`bg-white rounded-xl border transition-colors overflow-hidden ${
                    containsTargetDate
                      ? 'border-[#134E2E] shadow-sm'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Accordion Header */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleWeekAccordion(group.monday)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleWeekAccordion(group.monday);
                      }
                    }}
                    className={`px-5 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 cursor-pointer transition-colors ${
                      isExpanded ? 'bg-slate-50/80 border-b border-slate-200' : 'hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3">
                      <span className="mt-0.5 sm:mt-0 p-1 rounded-md bg-slate-100 text-slate-700 shrink-0">
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#0B331E] tabular-nums">
                            Semana {group.week} · {group.isoYear}
                          </span>
                          {isCurrentWeek && (
                            <span className="text-xs font-semibold text-[#134E2E]">
                              · Semana atual
                            </span>
                          )}
                          {containsTargetDate && (
                            <span className="text-xs font-semibold text-amber-700">
                              · Posicionamento ativo
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5 tabular-nums">
                          <span>
                            {formatFullDate(group.monday)} — {formatFullDate(group.sunday)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{group.filledDaysCount}/7 dias registados</span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-3 lg:justify-end"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="text-right pr-2">
                        <div className="text-[11px] font-medium text-slate-500">Total Semanal</div>
                        <div className="text-base font-bold text-[#0B331E] tabular-nums">
                          {formatEuro(group.weeklyTotal)}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleLoadExistingWeekIntoGrid(group.monday)}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-[#0B331E] border border-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil size={13} />
                        <span>Editar no Quadro</span>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                          <span className="text-[11px] font-semibold text-rose-800 px-1">
                            Confirmar?
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteWeek(group)}
                            className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Eliminar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWeek(null)}
                            className="px-2 py-1 rounded bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-semibold cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteWeek(group.monday)}
                          className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-300 hover:border-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Trash2 size={13} />
                          <span>Eliminar Semana</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded Weekly Table */}
                  {isExpanded && (
                    <div>
                      {/* Sub-bar inside week */}
                      <div className="px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                          <button
                            type="button"
                            onClick={() =>
                              setWeekViewModes(prev => ({ ...prev, [group.monday]: 'active' }))
                            }
                            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              viewMode === 'active'
                                ? 'bg-white text-[#0B331E] shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Só horas com vendas ({group.activeSlotIndices.length}h)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setWeekViewModes(prev => ({ ...prev, [group.monday]: 'all' }))
                            }
                            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              viewMode === 'all'
                                ? 'bg-white text-[#0B331E] shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Ver todas as 24h
                          </button>
                        </div>

                        <span className="text-xs text-slate-500">
                          Selecione um dia para aplicar a previsão horária diretamente no Posicionamento.
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                              <th className="sticky left-0 z-20 bg-slate-100 px-2.5 py-2 text-left font-semibold border-r border-slate-200 w-[78px] min-w-[78px]">
                                Data
                              </th>
                              <th className="sticky left-[78px] z-20 bg-slate-100 px-1.5 py-2 text-center font-semibold border-r border-slate-200 w-[40px] min-w-[40px]">
                                Dia
                              </th>
                              <th className="sticky left-[118px] z-20 bg-slate-100 px-2.5 py-2 text-left font-semibold border-r border-slate-300 w-[90px] min-w-[90px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]">
                                Dia Sem.
                              </th>

                              {displayedIndices.map(cIdx => (
                                <th
                                  key={HOUR_LABELS[cIdx]}
                                  className="px-2 py-2 text-right font-semibold border-r border-slate-200 min-w-[66px] tabular-nums"
                                >
                                  {HOUR_LABELS[cIdx]}
                                </th>
                              ))}

                              <th className="sticky right-[196px] z-20 bg-slate-100 px-3 py-2 text-right font-bold text-[#0B331E] border-l border-r border-slate-300 min-w-[112px] w-[112px] shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.08)]">
                                Total Diário
                              </th>
                              <th className="sticky right-0 z-20 bg-slate-100 px-3 py-2 text-center font-semibold text-slate-700 min-w-[196px] w-[196px]">
                                Posicionamento
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {group.dates.map((dateStr, rowIdx) => {
                              const entry = group.entriesByDate.get(dateStr);
                              const isTarget = dateStr === targetDate;
                              const rowBg = isTarget
                                ? 'bg-emerald-50'
                                : rowIdx % 2 === 0
                                ? 'bg-white'
                                : 'bg-slate-50';

                              return (
                                <tr
                                  key={dateStr}
                                  className={`border-b border-slate-200 ${
                                    isTarget ? 'bg-emerald-50/70' : ''
                                  }`}
                                >
                                  <td
                                    className={`sticky left-0 z-10 ${rowBg} px-2.5 py-2 text-left font-medium text-slate-700 border-r border-slate-200 tabular-nums w-[78px] min-w-[78px]`}
                                  >
                                    {formatShortDate(dateStr)}
                                  </td>
                                  <td
                                    className={`sticky left-[78px] z-10 ${rowBg} px-1.5 py-2 text-center font-semibold text-slate-500 border-r border-slate-200 tabular-nums w-[40px] min-w-[40px]`}
                                  >
                                    {rowIdx + 1}
                                  </td>
                                  <td
                                    className={`sticky left-[118px] z-10 ${rowBg} px-2.5 py-2 text-left font-semibold text-slate-800 border-r border-slate-300 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] w-[90px] min-w-[90px]`}
                                  >
                                    {WEEKDAY_NAMES[rowIdx]}
                                  </td>

                                  {displayedIndices.map(cIdx => {
                                    const slotKey = HOUR_SLOT_KEYS[cIdx];
                                    const rawSale = entry?.slots?.[slotKey]?.sales;
                                    const val =
                                      typeof rawSale === 'number' && rawSale > 0 ? rawSale : null;

                                    return (
                                      <td
                                        key={slotKey}
                                        style={getHeatmapStyle(val, group.maxCell)}
                                        className={`px-2 py-2 text-right border-r border-slate-200/80 tabular-nums ${
                                          val !== null
                                            ? 'font-semibold text-[#0B331E]'
                                            : 'text-slate-300'
                                        }`}
                                      >
                                        {val !== null ? formatCompactCell(val) : '—'}
                                      </td>
                                    );
                                  })}

                                  <td
                                    className={`sticky right-[196px] z-10 ${rowBg} px-3 py-2 text-right font-bold text-[#0B331E] border-l border-r border-slate-300 shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.08)] tabular-nums min-w-[112px] w-[112px]`}
                                  >
                                    {entry ? formatEuro(entry.totalSales) : '—'}
                                  </td>

                                  <td
                                    className={`sticky right-0 z-10 ${rowBg} px-2.5 py-1.5 text-center min-w-[196px] w-[196px]`}
                                  >
                                    {entry ? (
                                      <button
                                        type="button"
                                        onClick={() => handleApplyDayToPositioning(entry)}
                                        className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                                          isTarget
                                            ? 'bg-[#FFC72C] hover:bg-[#f2b817] text-[#0B331E] font-bold shadow-xs'
                                            : 'bg-[#0B331E] hover:bg-[#134E2E] text-white'
                                        }`}
                                      >
                                        {isTarget ? (
                                          <>
                                            <Check size={13} />
                                            <span>Ativa · Abrir</span>
                                          </>
                                        ) : (
                                          <>
                                            <span>Aplicar ao Posicionamento</span>
                                            <ArrowRight size={12} />
                                          </>
                                        )}
                                      </button>
                                    ) : (
                                      <span className="text-[11px] text-slate-400">Sem registo</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-100 border-t border-slate-300 font-semibold text-slate-700">
                              <td
                                colSpan={3}
                                className="sticky left-0 z-20 bg-slate-100 px-3 py-2 text-left font-bold text-[#0B331E] border-r border-slate-300 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]"
                              >
                                Total da Semana
                              </td>
                              {weekColTotals.map((sum, idx) => (
                                <td
                                  key={HOUR_LABELS[displayedIndices[idx]]}
                                  className="px-2 py-2 text-right border-r border-slate-200 tabular-nums"
                                >
                                  {sum > 0 ? formatCompactCell(sum) : '—'}
                                </td>
                              ))}
                              <td className="sticky right-[196px] z-20 bg-[#0B331E] text-[#FFC72C] px-3 py-2 text-right font-bold border-l border-r border-emerald-900 tabular-nums shadow-[-2px_0_5px_-2px_rgba(0,0,0,0.15)]">
                                {formatEuro(group.weeklyTotal)}
                              </td>
                              <td className="sticky right-0 z-20 bg-slate-100 px-3 py-2" />
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
