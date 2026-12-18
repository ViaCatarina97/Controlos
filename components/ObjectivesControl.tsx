import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Employee,
  ObjectiveMonth,
  ObjectiveGoal,
  ObjectiveCheckpoint,
  ObjectiveCriterion,
  ObjectiveCriteriaSettings,
  ObjectiveTheme,
  ObjectiveThemesSettings,
  FoodCostEntry,
  ObjectiveCorrectiveAction,
  CorrectiveActionStatus,
  ObjectiveResultStatus,
} from '../types';
import {
  getObjectiveMonths,
  saveObjectiveMonth,
  getObjectiveCriteria,
  saveObjectiveCriteria,
  getObjectiveThemes,
  saveObjectiveThemes,
} from '../services/firebaseService';
import {
  Target,
  Plus,
  Save,
  Send,
  History,
  TrendingUp,
  Upload,
  FileSpreadsheet,
  CalendarDays,
  ClipboardCheck,
  CheckCircle2,
  Clock3,
  AlertTriangle,
  Trash2,
  Printer,
  Copy,
  Share2,
  ImagePlus,
  LayoutGrid,
  Columns,
  RotateCcw,
} from 'lucide-react';
import { isManagementRole, sortEmployeesByHierarchy } from '../utils/employeeSort';
import {
  UNIT_MILESTONES,
  STATUS_OPTIONS,
  resolveKpiRule,
  classifyObjectiveCheckpoint,
  calculateStatusPoints,
  getPeriodScoreSummary,
  isTheoreticalMetric,
  isManualMetric,
  normalizeMetricKey,
  formatPtNumber,
  describeKpiRuleText,
  roundPoints,
} from '../utils/objectivesRules';
import ImportObjectivesModal from './objectives/ImportObjectivesModal';
import WhatsAppShareModal from './objectives/WhatsAppShareModal';

interface ObjectivesControlProps {
  restaurantId: string;
  restaurantName?: string;
  employees: Employee[];
  activeSubTab: string;
  onTabChange?: (tab: string) => void;
}

type ReportFoodCostFields = Pick<
  FoodCostEntry,
  | 'foodOpening'
  | 'foodPurchases'
  | 'foodTransfers'
  | 'foodPromos'
  | 'foodLosses'
  | 'foodMeals'
  | 'foodFinalInventory'
  | 'foodTheoretical'
  | 'foodWithoutComposition'
  | 'foodActualPnl'
  | 'paperOpening'
  | 'paperPurchases'
  | 'paperTransfers'
  | 'paperPromos'
  | 'paperLosses'
  | 'paperMeals'
  | 'paperFinalInventory'
  | 'paperTheoretical'
  | 'paperWithoutComposition'
  | 'paperActualPnl'
>;

const normalizeReportText = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-PT')
    .replace(/[^a-z0-9]+/g, '');

const parseReportNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  let text = String(value ?? '').trim().replace(/[\s\u00a0€%]/g, '');
  if (!text) return undefined;
  const negative = /^\(.*\)$/.test(text);
  text = text.replace(/[()]/g, '');
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (comma >= 0) {
    text = text.replace(',', '.');
  }
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return undefined;
  return negative ? -Math.abs(parsed) : parsed;
};

const firstNumberFrom = (row: unknown[], start: number, end: number) => {
  for (let index = Math.max(0, start); index < Math.min(end, row.length); index += 1) {
    const parsed = parseReportNumber(row[index]);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
};

const reportDateFromSheet = (rows: unknown[][]) => {
  const asIsoDate = (value: unknown) => {
    const match = String(value ?? '')
      .trim()
      .match(/^([0-3]?\d)[/.-](0?[1-9]|1[0-2])[/.-](20\d{2})$/);
    return match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : '';
  };
  const top = rows.slice(0, 15);
  for (const row of top) {
    const labelIndex = row.findIndex(cell => /data/i.test(String(cell ?? '')));
    if (labelIndex < 0) continue;
    for (const cell of row.slice(labelIndex + 1)) {
      const date = asIsoDate(cell);
      if (date) return date;
    }
  }
  for (const row of top) {
    for (const cell of row) {
      const date = asIsoDate(cell);
      if (date) return date;
    }
  }
  return '';
};

const reportDateFromName = (name: string) => {
  const iso = name.match(/(20\d{2})[-_. ](0?[1-9]|1[0-2])[-_. ]([0-3]?\d)/);
  const local = name.match(/([0-3]?\d)[-_. ](0?[1-9]|1[0-2])[-_. ](20\d{2})/);
  const candidate = iso
    ? `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`
    : local
      ? `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}`
      : '';
  if (!candidate) return '';
  const date = new Date(`${candidate}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === candidate ? candidate : '';
};

function mapFoodCostReportRows(rows: unknown[][]) {
  const headerIndex = rows.findIndex(row => {
    const header = row.map(normalizeReportText);
    return header.includes('food') && header.includes('paper');
  });
  if (headerIndex < 0) return undefined;
  const headers = rows[headerIndex].map(normalizeReportText);
  const foodColumn = headers.indexOf('food');
  const paperColumn = headers.indexOf('paper');
  if (foodColumn < 0 || paperColumn < 0) return undefined;
  const headerLength = rows[headerIndex].length;
  const foodRangeEnd = paperColumn > foodColumn ? paperColumn : headerLength;
  const paperRangeEnd = paperColumn > foodColumn ? headerLength : foodColumn;
  const dataRows = rows.slice(headerIndex + 1);
  const labelColumn =
    dataRows
      .map(row =>
        row.findIndex(
          (cell, index) => index < foodColumn && String(cell ?? '').trim() !== '' && parseReportNumber(cell) === undefined
        )
      )
      .find(index => index >= 0) ?? 0;
  const findRow = (number: number, keyword: string) =>
    dataRows.find(row => {
      const label = normalizeReportText(row[labelColumn]);
      return label.startsWith(String(number)) && label.includes(keyword);
    });
  const amount = (number: number, keyword: string, column: number) => {
    const row = findRow(number, keyword);
    if (!row) return undefined;
    return column === foodColumn
      ? firstNumberFrom(row, foodColumn, foodRangeEnd)
      : firstNumberFrom(row, paperColumn, paperRangeEnd);
  };
  const sumRows = (parts: [number, string][], column: number) =>
    parts.reduce((sum, [number, keyword]) => sum + (amount(number, keyword, column) ?? 0), 0);
  const aggregate = (total: [number, string], parts: [number, string][], column: number) => {
    const direct = amount(total[0], total[1], column);
    return direct === undefined ? sumRows(parts, column) : direct;
  };
  const get = (number: number, keyword: string, column: number) => amount(number, keyword, column) ?? 0;

  const foodOpening = get(1, 'stockabertura', foodColumn);
  const foodPurchases = get(2, 'compras', foodColumn);
  const foodTransfers = get(3, 'transferencias', foodColumn);
  const foodFinalInventory = get(4, 'stockdefecho', foodColumn);
  const foodLosses = aggregate([10, 'totalperdas'], [[8, 'perdasbrutas'], [9, 'perdasacabadas']], foodColumn);
  const foodPromos = aggregate([13, 'totalpromos'], [[11, 'promobrutas'], [12, 'promoacabadas']], foodColumn);
  const foodMeals = aggregate([16, 'totalrefeicoes'], [[14, 'refeicaogerente'], [15, 'refeicaofuncionario']], foodColumn);
  const foodTheoretical = get(7, 'custoteorico', foodColumn);
  const foodWithoutComposition = get(18, 'custosemcomposicao', foodColumn);
  const paperOpening = get(1, 'stockabertura', paperColumn);
  const paperPurchases = get(2, 'compras', paperColumn);
  const paperTransfers = get(3, 'transferencias', paperColumn);
  const paperFinalInventory = get(4, 'stockdefecho', paperColumn);
  const paperLosses = aggregate([10, 'totalperdas'], [[8, 'perdasbrutas'], [9, 'perdasacabadas']], paperColumn);
  const paperPromos = aggregate([13, 'totalpromos'], [[11, 'promobrutas'], [12, 'promoacabadas']], paperColumn);
  const paperMeals = aggregate([16, 'totalrefeicoes'], [[14, 'refeicaogerente'], [15, 'refeicaofuncionario']], paperColumn);
  const paperTheoretical = get(7, 'custoteorico', paperColumn);
  const paperWithoutComposition = get(18, 'custosemcomposicao', paperColumn);
  const foodActualPnl =
    amount(6, 'costatualpl', foodColumn) ??
    foodOpening + foodPurchases + foodTransfers - foodPromos - foodLosses - foodMeals - foodFinalInventory;
  const paperActualPnl =
    amount(6, 'costatualpl', paperColumn) ??
    paperOpening + paperPurchases + paperTransfers - paperPromos - paperLosses - paperMeals - paperFinalInventory;
  const salesLabel = (row: unknown[]) => normalizeReportText(row[labelColumn]);
  const netSalesRow = rows.find(row => {
    const label = salesLabel(row);
    return (
      label.startsWith('vendasliquidas') &&
      label.includes('produto') &&
      !label.includes('naoproduto') &&
      !label.includes('ano')
    );
  });
  const grossSalesRow = rows.find(row => {
    const label = salesLabel(row);
    return (label.includes('vendas') && label.includes('produto')) || label.includes('totalvendas') || label.includes('productsales');
  });
  const productSales =
    firstNumberFrom(netSalesRow ?? [], foodColumn, foodRangeEnd) ??
    firstNumberFrom(grossSalesRow ?? [], foodColumn, foodRangeEnd);
  const fields: ReportFoodCostFields = {
    foodOpening,
    foodPurchases,
    foodTransfers,
    foodPromos,
    foodLosses,
    foodMeals,
    foodFinalInventory,
    foodTheoretical,
    foodWithoutComposition,
    foodActualPnl,
    paperOpening,
    paperPurchases,
    paperTransfers,
    paperPromos,
    paperLosses,
    paperMeals,
    paperFinalInventory,
    paperTheoretical,
    paperWithoutComposition,
    paperActualPnl,
  };
  const missingLabels: string[] = [];
  const requiredRows: [string, number, string][] = [
    ['Stock Abertura', 1, 'stockabertura'],
    ['Compras', 2, 'compras'],
    ['Transferências', 3, 'transferencias'],
    ['Stock de Fecho', 4, 'stockdefecho'],
    ['Custo P/L atual', 6, 'costatualpl'],
    ['Custo Teórico', 7, 'custoteorico'],
    ['Custo sem Composição', 18, 'custosemcomposicao'],
  ];
  requiredRows.forEach(([label, number, keyword]) => {
    if (!findRow(number, keyword)) missingLabels.push(label);
  });
  if (!findRow(10, 'totalperdas') && !(findRow(8, 'perdasbrutas') && findRow(9, 'perdasacabadas'))) {
    missingLabels.push('Total Perdas');
  }
  if (!findRow(13, 'totalpromos') && !(findRow(11, 'promobrutas') && findRow(12, 'promoacabadas'))) {
    missingLabels.push('Total Promos');
  }
  if (!findRow(16, 'totalrefeicoes') && !(findRow(14, 'refeicaogerente') && findRow(15, 'refeicaofuncionario'))) {
    missingLabels.push('Total Refeições');
  }
  return {
    fields,
    productSales,
    reportDate: reportDateFromSheet(rows),
    missingLabels,
    sample: rows.slice(Math.max(0, headerIndex - 1), headerIndex + 7).map(row => row.map(cell => String(cell ?? '')).slice(0, 8)),
  };
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const money = (v: number) =>
  Number(v || 0).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const monthKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const formatMonthLabel = (m: string) => {
  const monthIdx = Number(m.slice(5, 7)) - 1;
  return `${MONTH_NAMES[monthIdx] || m} ${m.slice(0, 4)}`;
};
const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const hasRecordedCheckpoint = (checkpoint?: ObjectiveCheckpoint) =>
  Boolean(
    checkpoint &&
      ((checkpoint.result !== undefined && checkpoint.result !== '' && Number.isFinite(Number(checkpoint.result))) ||
        Boolean(checkpoint.status))
  );

const formatPercent = (value?: number) => (value === undefined ? '—' : `${value.toFixed(1).replace('.', ',')}%`);

const statusCardTone = (status: ObjectiveResultStatus) =>
  status === 'Superado'
    ? 'border-sky-200 bg-sky-50'
    : status === 'Atingido'
      ? 'border-emerald-200 bg-emerald-50'
      : status === 'Próximo'
        ? 'border-amber-200 bg-amber-50'
        : 'border-rose-200 bg-rose-50';

const statusTone = (status?: string) =>
  `objective-status-badge ${
    status === 'Superado'
      ? 'objective-status-superado'
      : status === 'Atingido'
        ? 'objective-status-atingido'
        : status === 'Próximo'
          ? 'objective-status-proximo'
          : status === 'Não Atingido'
            ? 'objective-status-nao-atingido'
            : 'objective-status-pendente'
  }`;

const blankFoodCost = (date: string): FoodCostEntry => ({
  id: newId(),
  date,
  productSales: 0,
  foodOpening: 0,
  foodPurchases: 0,
  foodTransfers: 0,
  foodPromos: 0,
  foodLosses: 0,
  foodMeals: 0,
  foodFinalInventory: 0,
  foodTheoretical: 0,
  foodWithoutComposition: 0,
  foodActualPnl: 0,
  paperOpening: 0,
  paperPurchases: 0,
  paperTransfers: 0,
  paperPromos: 0,
  paperLosses: 0,
  paperMeals: 0,
  paperFinalInventory: 0,
  paperTheoretical: 0,
  paperWithoutComposition: 0,
  paperActualPnl: 0,
});

const ObjectivesControl: React.FC<ObjectivesControlProps> = ({
  restaurantId,
  restaurantName = 'Restaurante',
  employees,
  activeSubTab,
  onTabChange,
}) => {
  const [months, setMonths] = useState<ObjectiveMonth[]>([]);
  const [criteriaSettings, setCriteriaSettings] = useState<ObjectiveCriteriaSettings>({
    id: 'criteria',
    criteria: [],
    updatedAt: new Date().toISOString(),
  });
  const [savedCriteriaSettings, setSavedCriteriaSettings] = useState<ObjectiveCriteriaSettings>({
    id: 'criteria',
    criteria: [],
    updatedAt: new Date().toISOString(),
  });
  const [themesSettings, setThemesSettings] = useState<ObjectiveThemesSettings>({
    id: 'themes',
    themes: [],
    updatedAt: new Date().toISOString(),
  });
  const [savedThemesSettings, setSavedThemesSettings] = useState<ObjectiveThemesSettings>({
    id: 'themes',
    themes: [],
    updatedAt: new Date().toISOString(),
  });
  const [selectedMonth, setSelectedMonth] = useState(monthKey());
  const [focusedPeriodId, setFocusedPeriodId] = useState<string>('week-1');
  const [setupViewMode, setSetupViewMode] = useState<'focused' | 'full'>('focused');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const [performanceFrom, setPerformanceFrom] = useState(`${new Date().getFullYear()}-01`);
  const [performanceTo, setPerformanceTo] = useState(monthKey());
  const [managerFilter, setManagerFilter] = useState('');
  const [includeDraftPerformance, setIncludeDraftPerformance] = useState(true);
  const [actionDrafts, setActionDrafts] = useState<Record<string, { description: string; responsible: string; dueDate: string }>>({});

  useEffect(() => {
    let mounted = true;
    Promise.all([getObjectiveMonths(restaurantId), getObjectiveCriteria(restaurantId), getObjectiveThemes(restaurantId)])
      .then(([rows, settings, themes]) => {
        if (!mounted) return;
        setMonths(rows);
        if (settings) {
          setCriteriaSettings(settings);
          setSavedCriteriaSettings(settings);
        }
        if (themes?.themes?.length) {
          setThemesSettings(themes);
          setSavedThemesSettings(themes);
        } else {
          const source = rows.find(row => row.goals.length > 0);
          const bootstrapped = source
            ? source.goals.map(goal => ({
                id: goal.id,
                owner: goal.owner,
                metric: goal.metric,
                possiblePoints: goal.possiblePoints,
              }))
            : [];
          setThemesSettings({ id: 'themes', themes: bootstrapped, updatedAt: new Date().toISOString() });
          setSavedThemesSettings({
            id: 'themes',
            themes: themes?.themes || [],
            updatedAt: themes?.updatedAt || new Date().toISOString(),
          });
        }
      })
      .catch(() => {
        if (mounted) setNotice('Não foi possível sincronizar os objetivos e as definições.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [restaurantId]);

  const monthData = useMemo(() => months.find(m => m.month === selectedMonth), [months, selectedMonth]);
  const draft = monthData?.status !== 'submitted';
  const editable = draft;

  const storedThemes = savedThemesSettings.themes;
  const themesDraft = themesSettings.themes;
  const themesDirty = JSON.stringify(themesDraft) !== JSON.stringify(storedThemes);

  const themeGoal = (theme: ObjectiveTheme): ObjectiveGoal => ({
    id: theme.id,
    themeId: theme.id,
    owner: theme.owner,
    metric: theme.metric,
    target: 0,
    possiblePoints: theme.possiblePoints,
    checkpoints: {},
  });

  const goals = useMemo<ObjectiveGoal[]>(() => {
    if (!editable) return monthData?.goals || [];
    const existing = monthData?.goals || [];
    const used = new Set<string>();
    const rows = themesDraft.map(theme => {
      const metricKey = normalizeMetricKey(theme.metric);
      const match = existing.find(
        goal =>
          !used.has(goal.id) &&
          (goal.themeId ? goal.themeId === theme.id : normalizeMetricKey(goal.metric) === metricKey)
      );
      if (!match) return themeGoal(theme);
      used.add(match.id);
      return {
        ...match,
        themeId: theme.id,
        owner: theme.owner,
        metric: theme.metric,
        possiblePoints: theme.possiblePoints,
      };
    });
    return [...rows, ...existing.filter(goal => !used.has(goal.id))];
  }, [editable, monthData, themesDraft]);

  const foodRows = monthData?.foodCost || [];
  const criteria = savedCriteriaSettings.criteria;
  const criteriaDraft = criteriaSettings.criteria;

  const criteriaMetrics = useMemo(() => {
    const names = [
      ...themesDraft.map(theme => theme.metric),
      ...months.flatMap(month => month.goals.map(goal => goal.metric)),
    ];
    const seen = new Set<string>();
    return names.filter(name => {
      const key = normalizeMetricKey(name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [themesDraft, months]);

  const findCriterion = (metric: string) =>
    criteria.find(c => normalizeMetricKey(c.metric) === normalizeMetricKey(metric));

  const resolveCheckpoint = (goal: ObjectiveGoal, checkpointId: string): ObjectiveCheckpoint | undefined => {
    const saved = goal.checkpoints[checkpointId];
    if (!saved) return saved;
    if (!editable) return saved;
    const status = classifyObjectiveCheckpoint(goal.metric, saved, goal.target, findCriterion(goal.metric));
    return {
      ...saved,
      status,
      points: status ? calculateStatusPoints(status, Number(goal.possiblePoints || 0)) : undefined,
    };
  };

  // Active management team (Gerente de Loja + Gerentes) ordered by hierarchy
  const activeManagers = useMemo(() => {
    const active = employees.filter(e => e.isActive !== false && isManagementRole(e.role));
    return sortEmployeesByHierarchy(active);
  }, [employees]);

  const activeManagerNames = useMemo(() => activeManagers.map(e => e.name), [activeManagers]);

  // Existing owner map for pre-filling owners when importing a print
  const existingOwnerMap = useMemo(() => {
    const map: Record<string, string> = {};
    const orderedMonths = [...months].sort((a, b) => b.month.localeCompare(a.month));
    orderedMonths.forEach(m => {
      m.goals.forEach(g => {
        const key = normalizeMetricKey(g.metric);
        if (key && g.owner && !map[key]) map[key] = g.owner;
      });
    });
    themesDraft.forEach(t => {
      const key = normalizeMetricKey(t.metric);
      if (key && t.owner) map[key] = t.owner;
    });
    return map;
  }, [months, themesDraft]);

  const previousMonthWithGoals = useMemo(() => {
    return [...months]
      .filter(m => m.month < selectedMonth && m.goals.length > 0)
      .sort((a, b) => b.month.localeCompare(a.month))[0];
  }, [months, selectedMonth]);

  // Auto-select latest checkpoint with data when changing month
  useEffect(() => {
    const withData = [...UNIT_MILESTONES]
      .reverse()
      .find(cp => goals.some(g => hasRecordedCheckpoint(resolveCheckpoint(g, cp.id))));
    setFocusedPeriodId(withData?.id || 'week-1');
  }, [selectedMonth]);

  const showNotice = (msg: string, duration = 3800) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), duration);
  };

  const saveDraft = async (updated: ObjectiveMonth, alsoSyncThemes = true) => {
    setSaving(true);
    setNotice('');
    try {
      const saved = { ...updated, updatedAt: new Date().toISOString() };
      await saveObjectiveMonth(restaurantId, saved);
      setMonths(prev => [...prev.filter(m => m.month !== saved.month), saved].sort((a, b) => b.month.localeCompare(a.month)));

      if (alsoSyncThemes && themesDirty) {
        const updatedThemes: ObjectiveThemesSettings = {
          id: 'themes',
          updatedAt: new Date().toISOString(),
          themes: themesDraft.filter(t => t.metric.trim() !== ''),
        };
        await saveObjectiveThemes(restaurantId, updatedThemes);
        setThemesSettings(updatedThemes);
        setSavedThemesSettings(updatedThemes);
      }
      showNotice('Alterações guardadas e sincronizadas.');
    } catch {
      showNotice('Não foi possível guardar. Verifique a ligação e tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const saveCriteria = async (next: ObjectiveCriterion[]) => {
    const updated: ObjectiveCriteriaSettings = {
      id: 'criteria',
      criteria: next,
      updatedAt: new Date().toISOString(),
    };
    setSaving(true);
    setNotice('');
    try {
      await saveObjectiveCriteria(restaurantId, updated);
      setCriteriaSettings(updated);
      setSavedCriteriaSettings(updated);
      showNotice('Definições de classificação guardadas e sincronizadas.');
    } catch {
      showNotice('Não foi possível guardar as definições.');
    } finally {
      setSaving(false);
    }
  };

  const updateCriteriaDraft = (next: ObjectiveCriterion[]) => {
    setCriteriaSettings(prev => ({ ...prev, criteria: next, updatedAt: new Date().toISOString() }));
  };

  const criterionForDraft = (metric: string) =>
    criteriaDraft.find(c => normalizeMetricKey(c.metric) === normalizeMetricKey(metric));

  const patchCriterionForMetric = (metric: string, patch: Partial<ObjectiveCriterion>) => {
    const existing = criterionForDraft(metric);
    const resolved = resolveKpiRule(metric, existing);
    if (existing) {
      updateCriteriaDraft(criteriaDraft.map(c => (c.id === existing.id ? { ...c, ...patch } : c)));
    } else if (metric.trim()) {
      updateCriteriaDraft([
        ...criteriaDraft,
        {
          id: newId(),
          metric: metric.trim(),
          direction: resolved.direction,
          superadoDelta: resolved.superadoDelta,
          atingidoOffset: resolved.atingidoOffset,
          nearDelta: resolved.nearDelta,
          comparisonMode: resolved.comparisonMode,
          ...patch,
        },
      ]);
    }
  };

  const resetCriterionToDefault = (metric: string) => {
    updateCriteriaDraft(criteriaDraft.filter(c => normalizeMetricKey(c.metric) !== normalizeMetricKey(metric)));
  };

  const updateLocalMonth = (updated: ObjectiveMonth) => {
    setMonths(prev => [...prev.filter(m => m.month !== updated.month), updated].sort((a, b) => b.month.localeCompare(a.month)));
  };

  const baseMonth = (): ObjectiveMonth =>
    monthData
      ? { ...monthData, goals }
      : { id: selectedMonth, month: selectedMonth, status: 'draft', goals, foodCost: [], updatedAt: new Date().toISOString() };

  const patchGoal = (id: string, patch: Partial<ObjectiveGoal>) => {
    const base = baseMonth();
    updateLocalMonth({ ...base, goals: base.goals.map(g => (g.id === id ? { ...g, ...patch } : g)) });
  };

  const addTheme = () =>
    setThemesSettings(prev => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      themes: [...prev.themes, { id: newId(), owner: '', metric: '', possiblePoints: 0 }],
    }));

  const patchTheme = (id: string, patch: Partial<ObjectiveTheme>) =>
    setThemesSettings(prev => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      themes: prev.themes.map(theme => (theme.id === id ? { ...theme, ...patch } : theme)),
    }));

  const removeTheme = (id: string) =>
    setThemesSettings(prev => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      themes: prev.themes.filter(theme => theme.id !== id),
    }));

  const saveThemes = async () => {
    const updated: ObjectiveThemesSettings = {
      id: 'themes',
      updatedAt: new Date().toISOString(),
      themes: themesDraft.filter(theme => theme.metric.trim() !== ''),
    };
    setSaving(true);
    setNotice('');
    try {
      await saveObjectiveThemes(restaurantId, updated);
      setThemesSettings(updated);
      setSavedThemesSettings(updated);
      showNotice('Temas guardados. A estrutura mantém-se sincronizada.');
    } catch {
      showNotice('Não foi possível guardar os temas. Verifique a ligação e tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyFromPreviousMonth = () => {
    if (!previousMonthWithGoals || !editable) return;
    const prevGoals = previousMonthWithGoals.goals;
    const nextThemes: ObjectiveTheme[] = prevGoals.map(pg => ({
      id: pg.themeId || pg.id || newId(),
      owner: pg.owner || '',
      metric: pg.metric,
      possiblePoints: Number(pg.possiblePoints || 0),
    }));
    const existingByMetric = new Map<string, ObjectiveGoal>(
      (monthData?.goals || []).map(g => [normalizeMetricKey(g.metric), g])
    );
    const nextGoals: ObjectiveGoal[] = nextThemes.map(theme => {
      const existing = existingByMetric.get(normalizeMetricKey(theme.metric));
      const prevMatch = prevGoals.find(pg => normalizeMetricKey(pg.metric) === normalizeMetricKey(theme.metric));
      return {
        id: existing?.id || theme.id,
        themeId: theme.id,
        owner: theme.owner,
        metric: theme.metric,
        target: existing?.target ?? prevMatch?.target ?? 0,
        possiblePoints: theme.possiblePoints,
        checkpoints: existing?.checkpoints || {},
        correctiveActions: existing?.correctiveActions || [],
      };
    });

    setThemesSettings({
      id: 'themes',
      themes: nextThemes,
      updatedAt: new Date().toISOString(),
    });
    updateLocalMonth({
      id: selectedMonth,
      month: selectedMonth,
      status: 'draft',
      goals: nextGoals,
      foodCost: monthData?.foodCost || [],
      updatedAt: new Date().toISOString(),
    });
    showNotice(`Estrutura copiada de ${formatMonthLabel(previousMonthWithGoals.month)}. Clique em "Guardar e sincronizar" para confirmar.`);
  };

  const handleConfirmImportedPrint = async ({
    targetMonth,
    rows,
  }: {
    targetMonth: string;
    rows: { tema: string; owner: string; objetivo: number; pontosPossiveis: number }[];
  }) => {
    const existingMonth = months.find(m => m.month === targetMonth);
    if (existingMonth?.status === 'submitted') {
      showNotice(`O mês ${formatMonthLabel(targetMonth)} já está submetido e não pode ser alterado.`);
      return;
    }

    const existingGoalsMap = new Map<string, ObjectiveGoal>(
      (existingMonth?.goals || []).map(g => [normalizeMetricKey(g.metric), g])
    );
    const existingThemesMap = new Map<string, ObjectiveTheme>(
      themesDraft.map(t => [normalizeMetricKey(t.metric), t])
    );

    const nextThemes: ObjectiveTheme[] = rows.map(row => {
      const key = normalizeMetricKey(row.tema);
      const prevTheme = existingThemesMap.get(key);
      return {
        id: prevTheme?.id || newId(),
        owner: row.owner || prevTheme?.owner || '',
        metric: row.tema,
        possiblePoints: row.pontosPossiveis,
      };
    });

    const nextGoals: ObjectiveGoal[] = nextThemes.map((theme, idx) => {
      const key = normalizeMetricKey(theme.metric);
      const existing = existingGoalsMap.get(key);
      return {
        id: existing?.id || theme.id,
        themeId: theme.id,
        owner: theme.owner,
        metric: theme.metric,
        target: rows[idx].objetivo,
        possiblePoints: theme.possiblePoints,
        checkpoints: existing?.checkpoints || {},
        correctiveActions: existing?.correctiveActions || [],
      };
    });

    const updatedThemesSettings: ObjectiveThemesSettings = {
      id: 'themes',
      themes: nextThemes,
      updatedAt: new Date().toISOString(),
    };
    const updatedMonth: ObjectiveMonth = {
      id: targetMonth,
      month: targetMonth,
      status: 'draft',
      goals: nextGoals,
      foodCost: existingMonth?.foodCost || [],
      updatedAt: new Date().toISOString(),
    };

    await saveObjectiveThemes(restaurantId, updatedThemesSettings);
    await saveObjectiveMonth(restaurantId, updatedMonth);

    setThemesSettings(updatedThemesSettings);
    setSavedThemesSettings(updatedThemesSettings);
    setMonths(prev => [...prev.filter(m => m.month !== targetMonth), updatedMonth].sort((a, b) => b.month.localeCompare(a.month)));
    setSelectedMonth(targetMonth);
    showNotice(`${rows.length} objetivos importados e guardados em ${formatMonthLabel(targetMonth)}.`);
  };

  const updateCheckpointFields = (
    goal: ObjectiveGoal,
    checkpointId: string,
    patch: Partial<ObjectiveCheckpoint>
  ) => {
    const criterion = findCriterion(goal.metric);
    const previous = goal.checkpoints[checkpointId] || { result: '' as number | '' };
    const merged: ObjectiveCheckpoint = {
      ...previous,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    const computedStatus = classifyObjectiveCheckpoint(goal.metric, merged, goal.target, criterion);
    const finalCheckpoint: ObjectiveCheckpoint = {
      ...merged,
      status: computedStatus,
      points: computedStatus ? calculateStatusPoints(computedStatus, Number(goal.possiblePoints || 0)) : undefined,
    };
    patchGoal(goal.id, { checkpoints: { ...goal.checkpoints, [checkpointId]: finalCheckpoint } });
  };

  const addCorrectiveAction = (goal: ObjectiveGoal) => {
    const draftAction = actionDrafts[goal.id];
    if (!draftAction?.description.trim()) return;
    const action: ObjectiveCorrectiveAction = {
      id: newId(),
      description: draftAction.description.trim(),
      responsible: draftAction.responsible,
      dueDate: draftAction.dueDate,
      status: 'Por iniciar',
      createdAt: new Date().toISOString(),
    };
    patchGoal(goal.id, { correctiveActions: [...(goal.correctiveActions || []), action] });
    setActionDrafts(prev => ({ ...prev, [goal.id]: { description: '', responsible: '', dueDate: '' } }));
  };

  const patchCorrectiveAction = (goal: ObjectiveGoal, actionId: string, patch: Partial<ObjectiveCorrectiveAction>) => {
    const normalizedPatch = patch.status
      ? { ...patch, completedAt: patch.status === 'Concluída' ? new Date().toISOString() : undefined }
      : patch;
    patchGoal(goal.id, {
      correctiveActions: (goal.correctiveActions || []).map(action =>
        action.id === actionId ? { ...action, ...normalizedPatch } : action
      ),
    });
  };

  const removeCorrectiveAction = (goal: ObjectiveGoal, actionId: string) => {
    patchGoal(goal.id, { correctiveActions: (goal.correctiveActions || []).filter(action => action.id !== actionId) });
  };

  const addFoodRow = () => {
    const base = baseMonth();
    updateLocalMonth({ ...base, foodCost: [...base.foodCost, blankFoodCost(`${selectedMonth}-01`)] });
  };

  const patchFood = (id: string, patch: Partial<FoodCostEntry>) => {
    const base = baseMonth();
    updateLocalMonth({ ...base, foodCost: base.foodCost.map(row => (row.id === id ? { ...row, ...patch } : row)) });
  };

  const submitMonth = async () => {
    const finalizedGoals = goals.map(goal => ({
      ...goal,
      checkpoints: Object.fromEntries(
        (Object.entries(goal.checkpoints) as [string, ObjectiveCheckpoint][]).map(([id, checkpoint]) => {
          const status = classifyObjectiveCheckpoint(goal.metric, checkpoint, goal.target, findCriterion(goal.metric));
          return [
            id,
            {
              ...checkpoint,
              status,
              points: status ? calculateStatusPoints(status, Number(goal.possiblePoints || 0)) : undefined,
            },
          ];
        })
      ),
    }));
    await saveDraft({
      id: selectedMonth,
      month: selectedMonth,
      status: 'submitted',
      submittedAt: new Date().toISOString(),
      goals: finalizedGoals,
      foodCost: foodRows,
      updatedAt: new Date().toISOString(),
    });
    setConfirmSubmitOpen(false);
  };

  const submittedMonths = useMemo(
    () => months.filter(m => m.status === 'submitted').sort((a, b) => b.month.localeCompare(a.month)),
    [months]
  );

  const performanceMonths = useMemo(() => {
    const source = includeDraftPerformance ? months : submittedMonths;
    return source
      .filter(m => m.month >= performanceFrom && m.month <= performanceTo && m.goals.length > 0)
      .sort((a, b) => b.month.localeCompare(a.month));
  }, [months, submittedMonths, includeDraftPerformance, performanceFrom, performanceTo]);

  // Overview Checkpoints: show up to the latest milestone with data (preserving UNIT_MILESTONES order)
  const overviewCheckpoints = useMemo(() => {
    const hasAny = (cpId: string) => goals.some(g => hasRecordedCheckpoint(resolveCheckpoint(g, cpId)));
    const lastIdx = UNIT_MILESTONES.reduce((acc, cp, idx) => (hasAny(cp.id) ? idx : acc), -1);
    return lastIdx >= 0 ? UNIT_MILESTONES.slice(0, lastIdx + 1) : UNIT_MILESTONES.slice(0, 1);
  }, [goals, criteria]);

  const summaryCheckpoint = useMemo(() => {
    const withResults = UNIT_MILESTONES.filter(cp => goals.some(g => hasRecordedCheckpoint(resolveCheckpoint(g, cp.id))));
    return withResults.at(-1) || UNIT_MILESTONES[0];
  }, [goals, criteria]);

  const overviewScoreSummary = useMemo(
    () => getPeriodScoreSummary(goals, goal => resolveCheckpoint(goal, summaryCheckpoint.id)),
    [goals, summaryCheckpoint, criteria]
  );

  const focusedScoreSummary = useMemo(
    () => getPeriodScoreSummary(goals, goal => resolveCheckpoint(goal, focusedPeriodId)),
    [goals, focusedPeriodId, criteria]
  );

  const latestCheckpointFor = (goal: ObjectiveGoal) => {
    const ordered = [...UNIT_MILESTONES].reverse();
    for (const m of ordered) {
      const resolved = resolveCheckpoint(goal, m.id);
      if (hasRecordedCheckpoint(resolved)) {
        return { id: m.id, value: resolved };
      }
    }
    return undefined;
  };

  const goalsNeedingCorrectiveAction = goals.filter(goal => {
    const latest = latestCheckpointFor(goal)?.value?.status;
    const hasOpenAction = (goal.correctiveActions || []).some(action => action.status !== 'Concluída');
    return hasOpenAction || latest === 'Próximo' || latest === 'Não Atingido';
  });

  const closedCorrectiveActions = goals.flatMap(goal =>
    (goal.correctiveActions || [])
      .filter(action => action.status === 'Concluída')
      .map(action => ({ goal, action }))
  );

  // Sync Food Cost Excel rows into Food & Paper goals (sets theoretical & result)
  const syncFoodCostToGoals = (currentGoals: ObjectiveGoal[], rows: FoodCostEntry[]): ObjectiveGoal[] => {
    type WeekValues = { estimate?: number; actual?: number };
    const byWeek: { food: Record<string, WeekValues>; paper: Record<string, WeekValues> } = { food: {}, paper: {} };
    [...rows]
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach(row => {
        const weekId = weekIdForDate(row.date);
        if (!weekId) return;
        const sales = Number(row.productSales || 0);
        byWeek.food[weekId] = {
          estimate: costPercent(foodCostEstimate(row), sales),
          actual: costPercent(foodCostActual(row), sales),
        };
        byWeek.paper[weekId] = {
          estimate: costPercent(paperCostEstimate(row), sales),
          actual: costPercent(paperCostActual(row), sales),
        };
      });
    return currentGoals.map(goal => {
      const key = normalizeMetricKey(goal.metric);
      const section = key.includes('food') || key.includes('comida') ? byWeek.food : key.includes('paper') || key.includes('papel') ? byWeek.paper : undefined;
      if (!section) return goal;
      let checkpoints = goal.checkpoints;
      Object.entries(section).forEach(([weekId, values]) => {
        if (values.estimate === undefined && values.actual === undefined) return;
        const previous = checkpoints[weekId];
        const theoretical = values.estimate ?? previous?.theoretical;
        const result = values.actual ?? previous?.result ?? '';
        const merged: ObjectiveCheckpoint = {
          ...previous,
          theoretical,
          target: typeof theoretical === 'number' ? theoretical : previous?.target,
          result,
          updatedAt: new Date().toISOString(),
        };
        const status = classifyObjectiveCheckpoint(goal.metric, merged, goal.target, findCriterion(goal.metric));
        checkpoints = {
          ...checkpoints,
          [weekId]: {
            ...merged,
            status,
            points: status ? calculateStatusPoints(status, Number(goal.possiblePoints || 0)) : undefined,
          },
        };
      });
      return { ...goal, checkpoints };
    });
  };

  const handleReportFiles = async (files: File[]) => {
    const entries: FoodCostEntry[] = [];
    const problems: string[] = [];
    for (const file of files) {
      if (/\.pdf$/i.test(file.name)) {
        problems.push(`${file.name}: PDF não é suportado; exporte o relatório para Excel ou CSV.`);
        continue;
      }
      try {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        let handled = false;
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          const rows = sheet ? (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false }) as unknown[][]) : [];
          const mapped = mapFoodCostReportRows(rows);
          if (!mapped) continue;
          handled = true;
          const reportDate = mapped.reportDate || reportDateFromName(file.name);
          if (!reportDate) {
            problems.push(`${file.name}: não encontrei a data do relatório.`);
            break;
          }
          if (mapped.missingLabels.length) {
            problems.push(`${file.name}: faltam linhas (${mapped.missingLabels.join(', ')}).`);
            break;
          }
          const targetMonth = reportDate.slice(0, 7);
          if (months.find(month => month.month === targetMonth)?.status === 'submitted') {
            problems.push(`${file.name}: o mês ${targetMonth} já foi submetido e não foi alterado.`);
            break;
          }
          entries.push({ ...mapped.fields, id: newId(), date: reportDate, productSales: mapped.productSales ?? 0 });
          break;
        }
        if (!handled) problems.push(`${file.name}: não encontrei as colunas Food e Paper nesta folha.`);
      } catch {
        problems.push(`${file.name}: não foi possível ler o ficheiro.`);
      }
    }
    if (entries.length) {
      setMonths(prev => {
        const byMonth = new Map<string, ObjectiveMonth>(prev.map(month => [month.month, month]));
        entries.forEach(entry => {
          const key = entry.date.slice(0, 7);
          const base = byMonth.get(key) || {
            id: key,
            month: key,
            status: 'draft' as const,
            goals: [],
            foodCost: [],
            updatedAt: new Date().toISOString(),
          };
          const foodCost = [...base.foodCost, entry];
          byMonth.set(key, { ...base, foodCost, goals: syncFoodCostToGoals(base.goals, foodCost), updatedAt: new Date().toISOString() });
        });
        return Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month));
      });
      const lastDate = entries[entries.length - 1].date;
      setSelectedMonth(lastDate.slice(0, 7));
      onTabChange?.('objectives_food_cost');
      showNotice(
        `Nova linha em Custo Comida e Papel: ${entries.map(entry => entry.date).join(', ')}. Reveja os valores e guarde para sincronizar.${
          problems.length ? ` Avisos: ${problems.join(' ')}` : ''
        }`,
        6000
      );
    } else {
      showNotice(problems.join(' ') || 'Não foi possível importar os ficheiros selecionados.', 6000);
    }
  };

  const printOverview = () => {
    const cleanup = () => document.body.classList.remove('printing-objectives-overview');
    document.body.classList.add('printing-objectives-overview');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
    window.setTimeout(cleanup, 1500);
  };

  const renderOwnerSelect = (value: string, onChange: (next: string) => void, ariaLabel: string, disabled = false) => {
    const legacyOwner = value && value !== 'EQUIPA' && !activeManagerNames.includes(value) ? value : '';
    return (
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        aria-label={ariaLabel}
        className={`w-full min-w-[140px] rounded-lg border px-2.5 py-2 text-xs font-semibold outline-none disabled:bg-slate-50 ${
          value === 'EQUIPA'
            ? 'border-emerald-300 bg-emerald-50 text-emerald-950 font-extrabold'
            : 'border-slate-200 bg-white text-slate-800'
        }`}
      >
        <option value="EQUIPA">★ EQUIPA</option>
        {activeManagerNames.map(name => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
        {legacyOwner && <option value={legacyOwner}>{legacyOwner}</option>}
        <option value="">Sem responsável</option>
      </select>
    );
  };

  // Helper to evaluate manager performance rows cleanly
  const performanceRows = useMemo(() => {
    const rows: {
      month: string;
      statusLabel: string;
      owner: string;
      metric: string;
      targetDisplay: string;
      resultDisplay: string;
      status: ObjectiveResultStatus | '';
      earned: number;
      possible: number;
      milestoneLabel: string;
    }[] = [];

    performanceMonths.forEach(m => {
      m.goals
        .filter(g => !managerFilter || (managerFilter === '__UNASSIGNED__' ? !g.owner : g.owner === managerFilter))
        .forEach(g => {
          // Use Mês if available, otherwise latest milestone with data
          const ordered = [...UNIT_MILESTONES].reverse();
          let chosenCp: ObjectiveCheckpoint | undefined;
          let chosenLabel = '—';
          for (const ms of ordered) {
            const rawCp = g.checkpoints[ms.id];
            if (!rawCp) continue;
            const resolvedStatus =
              m.status === 'submitted'
                ? rawCp.status || classifyObjectiveCheckpoint(g.metric, rawCp, g.target, findCriterion(g.metric))
                : classifyObjectiveCheckpoint(g.metric, rawCp, g.target, findCriterion(g.metric));
            if (resolvedStatus || (rawCp.result !== undefined && rawCp.result !== '')) {
              chosenCp = { ...rawCp, status: resolvedStatus };
              chosenLabel = ms.shortLabel;
              break;
            }
          }
          const usesTheo = isTheoreticalMetric(g.metric, findCriterion(g.metric));
          const targetVal = usesTheo
            ? chosenCp?.theoretical !== undefined && chosenCp.theoretical !== ''
              ? Number(chosenCp.theoretical)
              : Number(chosenCp?.target ?? g.target ?? 0)
            : Number(g.target || 0);
          const status = chosenCp?.status || '';
          const possible = Number(g.possiblePoints || 0);
          const earned = status ? calculateStatusPoints(status, possible) : 0;

          rows.push({
            month: m.month,
            statusLabel: m.status === 'submitted' ? 'Submetido' : 'Em curso',
            owner: g.owner || 'Sem responsável',
            metric: g.metric || '—',
            targetDisplay: targetVal ? `${usesTheo ? 'Teór. ' : ''}${formatPtNumber(targetVal, 2)}` : '—',
            resultDisplay: chosenCp?.result !== undefined && chosenCp.result !== '' ? formatPtNumber(chosenCp.result, 2) : '—',
            status,
            earned,
            possible,
            milestoneLabel: chosenLabel,
          });
        });
    });

    return rows;
  }, [performanceMonths, managerFilter, criteria]);

  const performanceSummary = useMemo(() => {
    const counts: Record<ObjectiveResultStatus, number> = {
      Superado: 0,
      Atingido: 0,
      Próximo: 0,
      'Não Atingido': 0,
    };
    let earned = 0;
    let possible = 0;
    let evaluated = 0;
    performanceRows.forEach(r => {
      possible += r.possible;
      if (r.status) {
        counts[r.status] += 1;
        earned += r.earned;
        evaluated += 1;
      }
    });
    const pct = evaluated > 0 && possible > 0 ? (earned / possible) * 100 : undefined;
    return { counts, earned: roundPoints(earned), possible: roundPoints(possible), evaluated, pct };
  }, [performanceRows]);

  const inputClass =
    'w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100';
  const monthPicker = (
    <input
      aria-label="Mês"
      type="month"
      value={selectedMonth}
      onChange={e => setSelectedMonth(e.target.value)}
      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
    />
  );

  if (loading) {
    return <div className="rounded-2xl border bg-white p-10 text-center text-sm text-slate-500">A carregar objetivos…</div>;
  }

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 print:hidden"
        >
          {notice}
        </div>
      )}

      {/* ==================== VISÃO GERAL MENSAL ==================== */}
      {activeSubTab === 'objectives_overview' && (
        <section id="objectives-overview-print" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">Visão Geral Mensal</h3>
              <p className="text-sm text-slate-500">
                Objetivos, pontuação ponderada (100% / 75% / 50% / 0%) e evolução ao longo do mês.
              </p>
              <p className="hidden text-xs text-slate-500 print:block">
                {formatMonthLabel(selectedMonth)} · Último marco: {summaryCheckpoint.label}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {monthPicker}
              {editable && (
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  <ImagePlus size={15} /> Importar Print
                </button>
              )}
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#1ebe5d]"
              >
                <Share2 size={15} /> Partilhar no WhatsApp
              </button>
              <button
                type="button"
                onClick={printOverview}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Printer size={15} /> Imprimir
              </button>
            </div>
          </div>

          <div id="objectives-overview-kpis" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi
              label={`Pontuação · ${summaryCheckpoint.label}`}
              value={formatPercent(overviewScoreSummary.percentage)}
              subValue={`${formatPtNumber(overviewScoreSummary.earnedPoints, 1)} / ${formatPtNumber(
                overviewScoreSummary.totalPossiblePoints,
                0
              )} pts · ${overviewScoreSummary.trafficLight.label}`}
              icon={<Target size={18} />}
              className={overviewScoreSummary.trafficLight.cardClass}
            />
            {STATUS_OPTIONS.map(status => {
              const count = overviewScoreSummary.counts[status];
              const total = overviewScoreSummary.evaluatedCount;
              const pct = total ? (count / total) * 100 : undefined;
              const label =
                status === 'Superado'
                  ? 'Superados'
                  : status === 'Atingido'
                    ? 'Atingidos'
                    : status === 'Próximo'
                      ? 'Próximos'
                      : 'Não Atingidos';
              const icon =
                status === 'Superado' ? (
                  <TrendingUp size={18} />
                ) : status === 'Atingido' ? (
                  <CheckCircle2 size={18} />
                ) : status === 'Próximo' ? (
                  <Clock3 size={18} />
                ) : (
                  <AlertTriangle size={18} />
                );
              return (
                <Kpi
                  key={status}
                  label={label}
                  value={`${count}/${total || 0}`}
                  subValue={pct !== undefined ? `${formatPercent(pct)} dos avaliados` : 'Sem avaliações'}
                  icon={icon}
                  className={statusCardTone(status)}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 print:hidden">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <CalendarDays size={17} /> Evolução por Marco (Semana 1 · Semana 2 · Quinzena · Semana 3 · Semana 4 · Mês)
            </div>
            <p className="text-xs font-semibold text-slate-500">
              Marco em destaque: <span className="font-bold text-slate-900">{summaryCheckpoint.label}</span>
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table id="objectives-overview-table" className="min-w-[1300px] w-full text-left text-xs">
              <colgroup>
                <col className="objective-overview-col-owner" />
                <col className="objective-overview-col-theme" />
                <col className="objective-overview-col-target" />
                <col className="objective-overview-col-points" />
                {overviewCheckpoints.flatMap(cp => [
                  <col key={`${cp.id}-col-result`} className="objective-overview-col-result" />,
                  <col key={`${cp.id}-col-status`} className="objective-overview-col-status" />,
                ])}
              </colgroup>
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr className="font-bold text-slate-800">
                  <th rowSpan={2} className="objective-overview-primary-column p-3 text-left font-bold">
                    Responsável
                  </th>
                  <th rowSpan={2} className="objective-overview-primary-column p-3 text-left font-bold">
                    Tema
                  </th>
                  <th rowSpan={2} className="objective-overview-primary-column p-3 text-center font-bold">
                    Objetivo
                  </th>
                  <th rowSpan={2} className="objective-overview-primary-column p-3 text-center font-bold">
                    Pts Poss.
                  </th>
                  {overviewCheckpoints.map(cp => (
                    <th key={cp.id} colSpan={2} className="border-l border-slate-200 p-3 text-center font-bold">
                      {cp.label}
                    </th>
                  ))}
                </tr>
                <tr>
                  {overviewCheckpoints.flatMap(cp => [
                    <th key={`${cp.id}-result`} className="border-l border-slate-200 p-2 text-center">
                      <span className="print:hidden">Resultado</span>
                      <span className="hidden print:inline">Res.</span>
                    </th>,
                    <th key={`${cp.id}-status`} className="p-2 text-center">
                      Estado
                    </th>,
                  ])}
                </tr>
              </thead>
              <tbody>
                {goals.map(g => {
                  const criterion = findCriterion(g.metric);
                  const usesTheo = isTheoreticalMetric(g.metric, criterion);
                  return (
                    <tr key={g.id} className="border-t border-slate-100">
                      <td className="objective-overview-primary-column p-3 font-bold">
                        {g.owner || <span className="text-slate-400">Sem resp.</span>}
                      </td>
                      <td className="objective-overview-primary-column p-3 font-bold">{g.metric || '—'}</td>
                      <td className="objective-overview-primary-column p-3 text-center tabular-nums font-bold">
                        {usesTheo ? 'Teór.' : g.target === undefined || Number(g.target) === 0 ? '—' : formatPtNumber(g.target, 2)}
                      </td>
                      <td className="objective-overview-primary-column p-3 text-center tabular-nums font-bold">
                        {Number(g.possiblePoints) > 0 ? g.possiblePoints : 'Não conta'}
                      </td>
                      {overviewCheckpoints.flatMap((cp, cpIdx) => {
                        const value = resolveCheckpoint(g, cp.id);
                        const prevCp = cpIdx > 0 ? resolveCheckpoint(g, overviewCheckpoints[cpIdx - 1].id) : undefined;
                        const direction = resolveKpiRule(g.metric, criterion).direction;
                        let trend: 'improved' | 'worsened' | 'same' | undefined;
                        if (
                          !isManualMetric(g.metric, criterion) &&
                          value?.result !== undefined &&
                          value.result !== '' &&
                          prevCp?.result !== undefined &&
                          prevCp.result !== ''
                        ) {
                          const cur = Number(value.result);
                          const prev = Number(prevCp.result);
                          trend =
                            cur === prev
                              ? 'same'
                              : (direction === 'higher' ? cur > prev : cur < prev)
                                ? 'improved'
                                : 'worsened';
                        }
                        const trendText =
                          trend === 'improved' ? '↑ Melhorou' : trend === 'worsened' ? '↓ Piorou' : '';
                        const trendClass = trend === 'improved' ? 'text-emerald-700' : 'text-rose-700';
                        const cpTheo = value?.theoretical !== undefined && value.theoretical !== '' ? value.theoretical : value?.target;
                        return [
                          <td key={`${g.id}-${cp.id}-result`} className="border-l border-slate-100 p-2 text-center tabular-nums">
                            <div className="flex flex-col items-center justify-center gap-0.5">
                              {usesTheo && cpTheo !== undefined && Number.isFinite(Number(cpTheo)) && (
                                <span className="objective-overview-target rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                  Teór. {formatPtNumber(cpTheo, 2)}
                                </span>
                              )}
                              <span className="font-bold text-slate-900">
                                {value?.result !== undefined && value.result !== '' ? formatPtNumber(value.result, 2) : '—'}
                              </span>
                              {trendText && (
                                <span className={`objective-overview-trend whitespace-nowrap text-[10px] font-bold ${trendClass}`}>
                                  {trendText}
                                </span>
                              )}
                            </div>
                          </td>,
                          <td key={`${g.id}-${cp.id}-status`} className="p-2 text-center">
                            <span className={`objective-status-badge rounded-full px-2 py-1 font-bold ${statusTone(value?.status)}`}>
                              {value?.status || '—'}
                            </span>
                          </td>,
                        ];
                      })}
                    </tr>
                  );
                })}
                {goals.length === 0 && (
                  <EmptyRow
                    text="Ainda não há objetivos neste mês. Use 'Importar Print' ou configure na aba Objetivos."
                    colSpan={4 + overviewCheckpoints.length * 2}
                  />
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-extrabold text-slate-800">
                  <td colSpan={4} className="objective-overview-primary-column p-3 text-right">
                    Pontuação Global do Marco
                  </td>
                  {overviewCheckpoints.map(cp => {
                    const summary = getPeriodScoreSummary(goals, goal => resolveCheckpoint(goal, cp.id));
                    return (
                      <td key={`${cp.id}-percentage`} colSpan={2} className="border-l border-slate-200 p-3 text-center tabular-nums">
                        <div>{formatPercent(summary.percentage)}</div>
                        <div className="text-[10px] font-bold text-slate-500">
                          {formatPtNumber(summary.earnedPoints, 1)} / {formatPtNumber(summary.totalPossiblePoints, 0)} pts
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>

          <div id="objectives-overview-print-footer" className="hidden print:flex">
            <span>
              {restaurantName} · Visão Geral de {formatMonthLabel(selectedMonth)}
            </span>
            <span>Impresso em {new Date().toLocaleDateString('pt-PT')}</span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
            {confirmSubmitOpen ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950">
                <span>Arquivar {formatMonthLabel(selectedMonth)} no Histórico? (passa a consulta apenas)</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submitMonth()}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-white hover:bg-slate-800"
                >
                  Confirmar Submissão
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-700"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!draft || !goals.length || saving}
                onClick={() => setConfirmSubmitOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
              >
                <Send size={15} /> Submeter mês para Histórico
              </button>
            )}
          </div>
        </section>
      )}

      {/* ==================== OBJETIVOS & SEGUIMENTO SEMANAL ==================== */}
      {activeSubTab === 'objectives_setup' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">Objetivos & Seguimento Semanal</h3>
              <p className="text-sm text-slate-500">
                Importe os objetivos do mês pelo print do portal, atribua responsáveis e registe os resultados nos 6 marcos da unidade.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {monthPicker}
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#1ebe5d]"
              >
                <Share2 size={15} /> Partilhar no WhatsApp
              </button>
            </div>
          </div>

          {/* Setup Toolbar */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!editable}
                onClick={() => setImportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-slate-950 shadow-2xs hover:bg-amber-300 disabled:opacity-40"
              >
                <ImagePlus size={15} /> Importar Print de Objetivos
              </button>
              {previousMonthWithGoals && (
                <button
                  type="button"
                  disabled={!editable}
                  onClick={handleCopyFromPreviousMonth}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Copy size={14} /> Copiar de {formatMonthLabel(previousMonthWithGoals.month)}
                </button>
              )}
              <button
                type="button"
                disabled={!editable}
                onClick={addTheme}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Plus size={14} /> Adicionar tema
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setSetupViewMode('focused')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    setupViewMode === 'focused' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid size={14} /> Vista Focada por Período
                </button>
                <button
                  type="button"
                  onClick={() => setSetupViewMode('full')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    setupViewMode === 'full' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Columns size={14} /> Vista Completa do Mês
                </button>
              </div>
              {themesDirty && (
                <button
                  type="button"
                  onClick={() => void saveThemes()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Save size={14} /> Guardar temas
                </button>
              )}
            </div>
          </section>

          {!editable && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm font-semibold text-sky-900">
              Este mês foi submetido e está em modo de consulta.
            </div>
          )}

          {/* ---------- VISTA FOCADA POR PERÍODO ---------- */}
          {setupViewMode === 'focused' && (
            <div className="space-y-4">
              {/* Milestone Selector Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap gap-1.5">
                  {UNIT_MILESTONES.map(ms => {
                    const active = focusedPeriodId === ms.id;
                    const count = goals.filter(g => hasRecordedCheckpoint(resolveCheckpoint(g, ms.id))).length;
                    return (
                      <button
                        key={ms.id}
                        type="button"
                        onClick={() => setFocusedPeriodId(ms.id)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                          active
                            ? 'bg-slate-900 text-white shadow-2xs'
                            : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{ms.label}</span>
                        {count > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                              active ? 'bg-amber-400 text-slate-950' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Global Traffic Light Score Banner */}
              <div className={`grid gap-3 rounded-2xl border p-4 md:grid-cols-[1.2fr_2fr] md:items-center ${focusedScoreSummary.trafficLight.cardClass}`}>
                <div className="flex items-center gap-3.5">
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border text-lg font-black tabular-nums"
                    style={{
                      backgroundColor: focusedScoreSummary.trafficLight.hexBg,
                      color: focusedScoreSummary.trafficLight.hexText,
                      borderColor: focusedScoreSummary.trafficLight.hexBorder,
                    }}
                  >
                    {focusedScoreSummary.percentage !== undefined
                      ? `${Math.round(focusedScoreSummary.percentage)}%`
                      : '—'}
                  </div>
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                      Semáforo · {UNIT_MILESTONES.find(m => m.id === focusedPeriodId)?.label}
                    </div>
                    <div className="text-lg font-black text-slate-900">{focusedScoreSummary.trafficLight.label}</div>
                    <div className="text-xs font-bold tabular-nums text-slate-700">
                      {formatPtNumber(focusedScoreSummary.earnedPoints, 1)} /{' '}
                      {formatPtNumber(focusedScoreSummary.totalPossiblePoints, 0)} pontos possíveis
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {STATUS_OPTIONS.map(st => (
                    <div key={st} className="rounded-xl border border-slate-200/80 bg-white/85 px-3 py-2">
                      <div className="text-[10px] font-bold uppercase text-slate-500">{st}</div>
                      <div className="mt-0.5 text-lg font-black tabular-nums text-slate-900">
                        {focusedScoreSummary.counts[st]}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Focused Period Entry Table */}
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="min-w-[920px] w-full border-collapse text-xs">
                  <thead className="bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="p-3 text-left font-bold">Responsável</th>
                      <th className="p-3 text-left font-bold">Tema / KPI</th>
                      <th className="w-28 p-3 text-right font-bold">Objetivo</th>
                      <th className="w-28 p-3 text-right font-bold">Pts Possíveis</th>
                      <th className="min-w-[210px] border-l border-slate-200 p-3 text-left font-bold">
                        Resultado · {UNIT_MILESTONES.find(m => m.id === focusedPeriodId)?.label}
                      </th>
                      <th className="w-36 p-3 text-center font-bold">Classificação</th>
                      <th className="w-24 p-3 text-right font-bold">Pontos</th>
                      <th className="w-12 p-3 text-center font-bold"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {goals.map((g, i) => {
                      const theme = themesDraft.find(t => (g.themeId ? t.id === g.themeId : normalizeMetricKey(t.metric) === normalizeMetricKey(g.metric)));
                      const criterion = findCriterion(g.metric);
                      const usesTheo = isTheoreticalMetric(g.metric, criterion);
                      const manualOnly = isManualMetric(g.metric, criterion);
                      const cp = resolveCheckpoint(g, focusedPeriodId);
                      const possible = Number(g.possiblePoints || 0);

                      return (
                        <tr key={g.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                          <td className="p-2.5">
                            {theme ? (
                              renderOwnerSelect(
                                theme.owner,
                                owner => patchTheme(theme.id, { owner }),
                                `Responsável de ${theme.metric || `tema ${i + 1}`}`,
                                !editable
                              )
                            ) : (
                              renderOwnerSelect(
                                g.owner,
                                owner => patchGoal(g.id, { owner }),
                                `Responsável de ${g.metric || `tema ${i + 1}`}`,
                                !editable
                              )
                            )}
                          </td>
                          <td className="p-2.5">
                            {theme ? (
                              <input
                                value={theme.metric}
                                onChange={e => patchTheme(theme.id, { metric: e.target.value })}
                                disabled={!editable}
                                placeholder={`Tema ${i + 1}`}
                                aria-label={`Tema ${i + 1}`}
                                className="w-full min-w-[140px] rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-bold text-slate-900 disabled:bg-slate-50"
                              />
                            ) : (
                              <span className="font-bold text-slate-900">{g.metric || '—'}</span>
                            )}
                          </td>
                          <td className="p-2.5 text-right">
                            {usesTheo ? (
                              <span className="inline-block rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] font-bold text-amber-900">
                                Real vs Teór.
                              </span>
                            ) : manualOnly ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <input
                                disabled={!editable}
                                type="number"
                                step="0.01"
                                value={g.target === 0 ? '' : g.target}
                                placeholder="—"
                                onChange={e => patchGoal(g.id, { target: e.target.value === '' ? 0 : Number(e.target.value) })}
                                aria-label={`${g.metric} objetivo`}
                                className="w-24 rounded-lg border border-slate-200 px-2 py-2 text-right tabular-nums font-semibold text-slate-900 disabled:bg-slate-50"
                              />
                            )}
                          </td>
                          <td className="p-2.5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={theme ? theme.possiblePoints : g.possiblePoints}
                                onChange={e => {
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  if (theme) patchTheme(theme.id, { possiblePoints: val });
                                  else patchGoal(g.id, { possiblePoints: val });
                                }}
                                disabled={!editable}
                                aria-label={`Pontos possíveis de ${g.metric}`}
                                className="w-20 rounded-lg border border-slate-200 px-2 py-2 text-right tabular-nums font-semibold text-slate-900 disabled:bg-slate-50"
                              />
                            </div>
                            {possible === 0 && <div className="mt-0.5 text-[10px] font-semibold text-slate-400">Não conta</div>}
                          </td>
                          <td className="border-l border-slate-200 p-2.5">
                            {usesTheo ? (
                              <div className="flex items-center gap-2">
                                <label className="flex-1">
                                  <span className="block text-[10px] font-bold uppercase text-amber-800">Teórico</span>
                                  <input
                                    disabled={!editable}
                                    type="number"
                                    step="0.01"
                                    value={cp?.theoretical ?? cp?.target ?? ''}
                                    placeholder="Teór."
                                    onChange={e => {
                                      const val = e.target.value === '' ? '' : Number(e.target.value);
                                      updateCheckpointFields(g, focusedPeriodId, {
                                        theoretical: val,
                                        target: typeof val === 'number' ? val : undefined,
                                        manualStatusOverride: false,
                                      });
                                    }}
                                    className="mt-0.5 w-full rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1.5 text-right tabular-nums font-semibold text-slate-900 disabled:bg-slate-50"
                                  />
                                </label>
                                <label className="flex-1">
                                  <span className="block text-[10px] font-bold uppercase text-slate-600">Real</span>
                                  <input
                                    disabled={!editable}
                                    type="number"
                                    step="0.01"
                                    value={cp?.result ?? ''}
                                    placeholder="Real"
                                    onChange={e =>
                                      updateCheckpointFields(g, focusedPeriodId, {
                                        result: e.target.value === '' ? '' : Number(e.target.value),
                                        manualStatusOverride: false,
                                      })
                                    }
                                    className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums font-bold text-slate-900 disabled:bg-slate-50"
                                  />
                                </label>
                              </div>
                            ) : manualOnly ? (
                              <div className="flex items-center gap-2">
                                <select
                                  disabled={!editable}
                                  value={cp?.status || ''}
                                  onChange={e =>
                                    updateCheckpointFields(g, focusedPeriodId, {
                                      status: e.target.value as ObjectiveResultStatus | '',
                                      manualStatusOverride: true,
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-800 disabled:bg-slate-50"
                                >
                                  <option value="">Selecionar classificação…</option>
                                  {STATUS_OPTIONS.map(st => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <input
                                  disabled={!editable}
                                  type="number"
                                  step="0.01"
                                  value={cp?.result ?? ''}
                                  placeholder="Introduzir resultado"
                                  onChange={e =>
                                    updateCheckpointFields(g, focusedPeriodId, {
                                      result: e.target.value === '' ? '' : Number(e.target.value),
                                      manualStatusOverride: false,
                                    })
                                  }
                                  className="w-32 rounded-lg border border-slate-200 px-2.5 py-2 text-right tabular-nums font-bold text-slate-900 disabled:bg-slate-50"
                                />
                                {cp?.status && (
                                  <span className="text-[11px] font-semibold text-slate-400">
                                    {cp.manualStatusOverride ? 'Manual' : 'Auto'}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-2.5 text-center">
                            {cp?.status ? (
                              <span className={statusTone(cp.status)}>{cp.status}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="p-2.5 text-right tabular-nums font-extrabold text-slate-900">
                            {possible > 0 ? (cp?.status ? `${formatPtNumber(cp.points, 1)} / ${possible}` : `0 / ${possible}`) : '—'}
                          </td>
                          <td className="p-2.5 text-center">
                            {theme ? (
                              <button
                                type="button"
                                disabled={!editable}
                                onClick={() => removeTheme(theme.id)}
                                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                                aria-label={`Remover ${theme.metric || `tema ${i + 1}`}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!editable || saving}
                                onClick={() => void saveDraft({ ...baseMonth(), goals: goals.filter(x => x.id !== g.id) })}
                                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                                aria-label={`Remover ${g.metric || `objetivo ${i + 1}`}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {goals.length === 0 && (
                      <EmptyRow
                        colSpan={8}
                        text="Ainda não há objetivos definidos para este mês. Use 'Importar Print de Objetivos', 'Copiar do mês anterior' ou 'Adicionar tema'."
                      />
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ---------- VISTA COMPLETA DO MÊS (MATRIZ HORIZONTAL) ---------- */}
          {setupViewMode === 'full' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="min-w-[1400px] w-full border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase">
                  <tr>
                    <th className="sticky left-0 z-10 min-w-36 border-b bg-slate-50 p-3 text-left font-bold">Responsável</th>
                    <th className="min-w-40 border-b p-3 text-left font-bold">Tema</th>
                    <th className="w-24 border-b p-3 text-right font-bold">Objetivo</th>
                    <th className="w-20 border-b p-3 text-right font-bold">Pts</th>
                    {UNIT_MILESTONES.map(cp => (
                      <th key={cp.id} className="min-w-32 border-b border-l border-slate-200 p-3 text-center font-bold">
                        {cp.label}
                      </th>
                    ))}
                    <th className="w-12 border-b p-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {goals.map((g, i) => {
                    const theme = themesDraft.find(t => (g.themeId ? t.id === g.themeId : normalizeMetricKey(t.metric) === normalizeMetricKey(g.metric)));
                    const criterion = findCriterion(g.metric);
                    const usesTheo = isTheoreticalMetric(g.metric, criterion);
                    const manualOnly = isManualMetric(g.metric, criterion);

                    return (
                      <tr key={g.id} className="border-t border-slate-100">
                        <td className="sticky left-0 z-[1] border-r bg-white p-2">
                          {theme
                            ? renderOwnerSelect(
                                theme.owner,
                                owner => patchTheme(theme.id, { owner }),
                                `Responsável de ${theme.metric || `tema ${i + 1}`}`,
                                !editable
                              )
                            : renderOwnerSelect(
                                g.owner,
                                owner => patchGoal(g.id, { owner }),
                                `Responsável de ${g.metric || `tema ${i + 1}`}`,
                                !editable
                              )}
                        </td>
                        <td className="p-2">
                          {theme ? (
                            <input
                              value={theme.metric}
                              onChange={e => patchTheme(theme.id, { metric: e.target.value })}
                              disabled={!editable}
                              placeholder={`Tema ${i + 1}`}
                              className="w-36 rounded-lg border border-slate-200 px-2 py-2 text-xs font-bold disabled:bg-slate-50"
                            />
                          ) : (
                            <span className="font-bold text-slate-800">{g.metric || '—'}</span>
                          )}
                        </td>
                        <td className="p-2 text-right">
                          {usesTheo ? (
                            <span className="text-[11px] font-bold text-amber-800">Teórico</span>
                          ) : manualOnly ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <input
                              disabled={!editable}
                              type="number"
                              step="0.01"
                              value={g.target === 0 ? '' : g.target}
                              placeholder="—"
                              onChange={e => patchGoal(g.id, { target: e.target.value === '' ? 0 : Number(e.target.value) })}
                              className="w-20 rounded-lg border border-slate-200 px-2 py-2 text-right tabular-nums text-xs disabled:bg-slate-50"
                            />
                          )}
                        </td>
                        <td className="p-2 text-right">
                          <input
                            type="number"
                            min="0"
                            value={theme ? theme.possiblePoints : g.possiblePoints}
                            onChange={e => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              if (theme) patchTheme(theme.id, { possiblePoints: val });
                              else patchGoal(g.id, { possiblePoints: val });
                            }}
                            disabled={!editable}
                            className="w-16 rounded-lg border border-slate-200 px-2 py-2 text-right tabular-nums text-xs disabled:bg-slate-50"
                          />
                        </td>
                        {UNIT_MILESTONES.map(cp => {
                          const value = resolveCheckpoint(g, cp.id);
                          return (
                            <td key={`${g.id}-${cp.id}`} className="border-l border-slate-100 p-2 align-top">
                              {usesTheo ? (
                                <div className="space-y-1">
                                  <input
                                    disabled={!editable}
                                    type="number"
                                    step="0.01"
                                    value={value?.theoretical ?? value?.target ?? ''}
                                    placeholder="Teór."
                                    onChange={e => {
                                      const val = e.target.value === '' ? '' : Number(e.target.value);
                                      updateCheckpointFields(g, cp.id, {
                                        theoretical: val,
                                        target: typeof val === 'number' ? val : undefined,
                                      });
                                    }}
                                    className="w-24 rounded border border-amber-200 bg-amber-50 px-1.5 py-1 text-right tabular-nums text-[11px] font-semibold text-amber-900 disabled:bg-slate-50"
                                  />
                                  <input
                                    disabled={!editable}
                                    type="number"
                                    step="0.01"
                                    value={value?.result ?? ''}
                                    placeholder="Real"
                                    onChange={e =>
                                      updateCheckpointFields(g, cp.id, {
                                        result: e.target.value === '' ? '' : Number(e.target.value),
                                      })
                                    }
                                    className="w-24 rounded border border-slate-200 px-1.5 py-1 text-right tabular-nums text-xs font-bold disabled:bg-slate-50"
                                  />
                                </div>
                              ) : manualOnly ? (
                                <select
                                  disabled={!editable}
                                  value={value?.status || ''}
                                  onChange={e =>
                                    updateCheckpointFields(g, cp.id, {
                                      status: e.target.value as ObjectiveResultStatus | '',
                                      manualStatusOverride: true,
                                    })
                                  }
                                  className="w-28 rounded border border-slate-200 bg-white px-1.5 py-1.5 text-[11px] font-bold disabled:bg-slate-50"
                                >
                                  <option value="">—</option>
                                  {STATUS_OPTIONS.map(st => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  disabled={!editable}
                                  type="number"
                                  step="0.01"
                                  value={value?.result ?? ''}
                                  placeholder={cp.shortLabel}
                                  onChange={e =>
                                    updateCheckpointFields(g, cp.id, {
                                      result: e.target.value === '' ? '' : Number(e.target.value),
                                      manualStatusOverride: false,
                                    })
                                  }
                                  className="w-24 rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs font-bold disabled:bg-slate-50"
                                />
                              )}
                              {value?.status && !manualOnly && (
                                <div className="mt-1 text-center">
                                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${statusTone(value.status)}`}>
                                    {value.status}
                                  </span>
                                </div>
                              )}
                            </td>
                          );
                        })}
                        <td className="p-2 text-center">
                          {theme ? (
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => removeTheme(theme.id)}
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            >
                              <Trash2 size={15} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!editable || saving}
                              onClick={() => void saveDraft({ ...baseMonth(), goals: goals.filter(x => x.id !== g.id) })}
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {goals.length === 0 && (
                    <EmptyRow colSpan={5 + UNIT_MILESTONES.length} text="Ainda não há objetivos definidos para este mês." />
                  )}
                </tbody>
                {goals.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50 font-extrabold text-slate-800">
                      <td colSpan={4} className="p-3 text-right">
                        Pontuação Total
                      </td>
                      {UNIT_MILESTONES.map(cp => {
                        const summary = getPeriodScoreSummary(goals, goal => resolveCheckpoint(goal, cp.id));
                        return (
                          <td key={`${cp.id}-total`} className="border-l border-slate-200 p-2 text-center tabular-nums">
                            <div>{formatPercent(summary.percentage)}</div>
                            <div className="text-[10px] text-slate-500">
                              {formatPtNumber(summary.earnedPoints, 1)} / {formatPtNumber(summary.totalPossiblePoints, 0)}
                            </div>
                          </td>
                        );
                      })}
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!editable || saving}
              onClick={() =>
                void saveDraft({
                  id: selectedMonth,
                  month: selectedMonth,
                  status: monthData?.status || 'draft',
                  goals,
                  foodCost: foodRows,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <Save size={15} /> {saving ? 'A guardar…' : 'Guardar e sincronizar'}
            </button>
          </div>

          {/* Ações Corretivas */}
          <section className="space-y-5 border-t border-slate-200 pt-6">
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">Ações Corretivas</h3>
              <p className="text-sm text-slate-500">
                Os temas em estado Próximo ou Não Atingido no último marco preenchido são sinalizados automaticamente.
              </p>
            </div>
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <Clock3 size={18} className="text-amber-600" />
                <h4 className="text-lg font-extrabold text-slate-900">Ações em aberto</h4>
              </div>
              <div className="space-y-4">
                {goalsNeedingCorrectiveAction.map(goal => {
                  const latest = latestCheckpointFor(goal);
                  const result = latest?.value;
                  const form = actionDrafts[goal.id] || { description: '', responsible: '', dueDate: '' };
                  const openActions = (goal.correctiveActions || []).filter(action => action.status !== 'Concluída');
                  return (
                    <article key={goal.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                            {goal.owner || 'Responsável por atribuir'}
                          </div>
                          <h5 className="mt-1 text-base font-extrabold text-slate-900">{goal.metric || 'Tema por definir'}</h5>
                          <p className="mt-1 text-sm text-slate-600">
                            Último resultado
                            {latest ? ` (${UNIT_MILESTONES.find(cp => cp.id === latest.id)?.label || latest.id})` : ''}:{' '}
                            <strong>{result?.result !== undefined && result.result !== '' ? result.result : result?.status || '—'}</strong> ·
                            Objetivo <strong>{goal.target || '—'}</strong>
                          </p>
                        </div>
                        {result?.status && <span className={statusTone(result.status)}>{result.status}</span>}
                      </div>

                      <div className="mt-4 space-y-2">
                        {openActions.map(action => (
                          <div
                            key={action.id}
                            className="grid gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 md:grid-cols-[1.5fr_1fr_.8fr_1fr_auto] md:items-center"
                          >
                            <textarea
                              disabled={!editable}
                              rows={2}
                              value={action.description}
                              onChange={e => patchCorrectiveAction(goal, action.id, { description: e.target.value })}
                              className="w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm disabled:bg-slate-100"
                              aria-label="Medida corretiva"
                            />
                            {renderOwnerSelect(
                              action.responsible,
                              responsible => patchCorrectiveAction(goal, action.id, { responsible }),
                              'Responsável pela medida',
                              !editable
                            )}
                            <input
                              disabled={!editable}
                              type="date"
                              value={action.dueDate}
                              onChange={e => patchCorrectiveAction(goal, action.id, { dueDate: e.target.value })}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm disabled:bg-slate-100"
                              aria-label="Prazo"
                            />
                            <select
                              disabled={!editable}
                              value={action.status}
                              onChange={e => patchCorrectiveAction(goal, action.id, { status: e.target.value as CorrectiveActionStatus })}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm disabled:bg-slate-100"
                            >
                              <option>Por iniciar</option>
                              <option>Em curso</option>
                              <option>Concluída</option>
                            </select>
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => removeCorrectiveAction(goal, action.id)}
                              className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                              aria-label="Remover medida"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        ))}
                        {openActions.length === 0 && (
                          <p className="text-xs text-slate-500">Ainda sem medidas em aberto para este tema.</p>
                        )}
                      </div>

                      <div className="mt-3 grid gap-2 rounded-xl border border-dashed border-slate-300 p-3 md:grid-cols-[1.5fr_1fr_.8fr_auto] md:items-end">
                        <label className="text-xs font-bold text-slate-500">
                          Nova medida corretiva
                          <textarea
                            disabled={!editable}
                            rows={2}
                            value={form.description}
                            onChange={e =>
                              setActionDrafts(prev => ({ ...prev, [goal.id]: { ...form, description: e.target.value } }))
                            }
                            placeholder="Descreva a ação a implementar neste mês"
                            className="mt-1 w-full resize-y rounded-lg border border-slate-200 px-2.5 py-2 text-sm disabled:bg-slate-100"
                          />
                        </label>
                        <label className="text-xs font-bold text-slate-500">
                          Responsável
                          <div className="mt-1">
                            {renderOwnerSelect(
                              form.responsible,
                              responsible => setActionDrafts(prev => ({ ...prev, [goal.id]: { ...form, responsible } })),
                              'Responsável pela nova medida',
                              !editable
                            )}
                          </div>
                        </label>
                        <label className="text-xs font-bold text-slate-500">
                          Prazo
                          <input
                            disabled={!editable}
                            type="date"
                            value={form.dueDate}
                            onChange={e =>
                              setActionDrafts(prev => ({ ...prev, [goal.id]: { ...form, dueDate: e.target.value } }))
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={!editable || !form.description.trim()}
                          onClick={() => addCorrectiveAction(goal)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-40"
                        >
                          <Plus size={14} /> Adicionar
                        </button>
                      </div>
                    </article>
                  );
                })}
                {goalsNeedingCorrectiveAction.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                    <ClipboardCheck className="mx-auto mb-2 text-slate-400" />
                    <p className="font-bold text-slate-700">Sem ações em aberto</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Os temas Próximo e Não Atingido, com base no último resultado do mês, aparecem automaticamente aqui.
                    </p>
                  </div>
                )}
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <History size={18} className="text-slate-500" />
                <h4 className="text-lg font-extrabold text-slate-900">Ações fechadas · Histórico</h4>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="min-w-[720px] w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="p-3">Tema</th>
                      <th className="p-3">Medida corretiva</th>
                      <th className="p-3">Responsável</th>
                      <th className="p-3">Prazo</th>
                      <th className="p-3">Concluída em</th>
                    </tr>
                  </thead>
                  <tbody>
                    {closedCorrectiveActions.map(({ goal, action }) => (
                      <tr key={action.id} className="border-t">
                        <td className="p-3 font-semibold">{goal.metric || '—'}</td>
                        <td className="p-3">{action.description}</td>
                        <td className="p-3">{action.responsible || '—'}</td>
                        <td className="p-3">
                          {action.dueDate ? new Date(`${action.dueDate}T12:00:00`).toLocaleDateString('pt-PT') : '—'}
                        </td>
                        <td className="p-3">
                          {action.completedAt ? new Date(action.completedAt).toLocaleDateString('pt-PT') : '—'}
                        </td>
                      </tr>
                    ))}
                    {closedCorrectiveActions.length === 0 && (
                      <EmptyRow colSpan={5} text="Ainda não há ações fechadas neste mês." />
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!editable || saving}
                onClick={() =>
                  void saveDraft({
                    id: selectedMonth,
                    month: selectedMonth,
                    status: monthData?.status || 'draft',
                    goals,
                    foodCost: foodRows,
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
              >
                <Save size={15} /> {saving ? 'A guardar…' : 'Guardar ações corretivas'}
              </button>
            </div>
          </section>
        </>
      )}

      {/* ==================== HISTÓRICO SUBMETIDO ==================== */}
      {activeSubTab === 'objectives_history' && (
        <>
          <div>
            <h3 className="text-xl font-extrabold text-slate-900">Histórico Submetido</h3>
            <p className="text-sm text-slate-500">Os meses submetidos na Visão Geral ficam arquivados para consulta.</p>
          </div>
          <div className="overflow-x-auto rounded-2xl border bg-white">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Mês</th>
                  <th className="p-3">Objetivos</th>
                  <th className="p-3">Responsáveis</th>
                  <th className="p-3">Submetido em</th>
                  <th className="p-3">Ação</th>
                </tr>
              </thead>
              <tbody>
                {submittedMonths.map(m => (
                  <tr key={m.month} className="border-t">
                    <td className="p-3 font-bold">{formatMonthLabel(m.month)}</td>
                    <td className="p-3">{m.goals.length}</td>
                    <td className="p-3">{Array.from(new Set(m.goals.map(g => g.owner).filter(Boolean))).join(', ') || '—'}</td>
                    <td className="p-3">{m.submittedAt ? new Date(m.submittedAt).toLocaleDateString('pt-PT') : '—'}</td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMonth(m.month);
                          showNotice(`A consultar ${formatMonthLabel(m.month)}.`, 2500);
                        }}
                        className="rounded-lg border px-3 py-1.5 text-xs font-bold hover:bg-slate-50"
                      >
                        Consultar
                      </button>
                    </td>
                  </tr>
                ))}
                {!submittedMonths.length && <EmptyRow colSpan={5} text="Ainda não há meses submetidos." />}
              </tbody>
            </table>
          </div>
          {monthData?.status === 'submitted' && (
            <div className="rounded-2xl border bg-white p-4">
              <h4 className="mb-3 font-extrabold">Consulta: {formatMonthLabel(selectedMonth)}</h4>
              <div className="overflow-x-auto">
                <table className="min-w-[760px] w-full text-sm">
                  <thead className="bg-slate-50 text-xs uppercase">
                    <tr>
                      <th className="p-2 text-left">Responsável</th>
                      <th className="p-2 text-left">Tema</th>
                      <th className="p-2">Objetivo</th>
                      {UNIT_MILESTONES.map(c => (
                        <th key={c.id} className="p-2">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {monthData.goals.map(g => (
                      <tr key={g.id} className="border-t">
                        <td className="p-2 font-semibold">{g.owner || '—'}</td>
                        <td className="p-2 font-bold">{g.metric}</td>
                        <td className="p-2 text-center tabular-nums">{g.target || '—'}</td>
                        {UNIT_MILESTONES.map(c => (
                          <td key={c.id} className="p-2 text-center tabular-nums">
                            {g.checkpoints[c.id]?.result ?? '—'}
                            <div className="mt-1">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${statusTone(g.checkpoints[c.id]?.status)}`}>
                                {g.checkpoints[c.id]?.status || '—'}
                              </span>
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== DESEMPENHO POR GERENTE ==================== */}
      {activeSubTab === 'objectives_manager_performance' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">Desempenho por Gerente</h3>
              <p className="text-sm text-slate-500">
                Consulte objetivos atribuídos, pontuação ponderada e classificações da equipa de gestão e da EQUIPA.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <label className="text-xs font-bold text-slate-500">
              Responsável / Equipa
              <select
                value={managerFilter}
                onChange={e => setManagerFilter(e.target.value)}
                className={`${inputClass} mt-1 min-w-52`}
              >
                <option value="">Todos (Equipa + Gerentes)</option>
                <option value="EQUIPA">★ EQUIPA</option>
                {activeManagerNames.map(n => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
                <option value="__UNASSIGNED__">Sem responsável</option>
              </select>
            </label>
            <label className="text-xs font-bold text-slate-500">
              De
              <input
                type="month"
                value={performanceFrom}
                onChange={e => setPerformanceFrom(e.target.value)}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="text-xs font-bold text-slate-500">
              Até
              <input
                type="month"
                value={performanceTo}
                onChange={e => setPerformanceTo(e.target.value)}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={includeDraftPerformance}
                onChange={e => setIncludeDraftPerformance(e.target.checked)}
                className="h-4 w-4 rounded accent-slate-900"
              />
              Incluir mês em curso (rascunhos)
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi
              label="Taxa Global"
              value={formatPercent(performanceSummary.pct)}
              subValue={`${formatPtNumber(performanceSummary.earned, 1)} / ${formatPtNumber(performanceSummary.possible, 0)} pts`}
              icon={<Target size={18} />}
            />
            {STATUS_OPTIONS.map(st => (
              <Kpi
                key={st}
                label={st}
                value={String(performanceSummary.counts[st])}
                subValue={`${performanceSummary.evaluated} avaliados`}
                icon={<TrendingUp size={18} />}
                className={statusCardTone(st)}
              />
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="min-w-[820px] w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Mês</th>
                  <th className="p-3">Responsável</th>
                  <th className="p-3">Tema</th>
                  <th className="p-3 text-right">Objetivo</th>
                  <th className="p-3 text-right">Resultado</th>
                  <th className="p-3 text-center">Classificação</th>
                  <th className="p-3 text-right">Pontos</th>
                </tr>
              </thead>
              <tbody>
                {performanceRows.map((row, idx) => (
                  <tr key={`${row.month}-${row.metric}-${idx}`} className="border-t border-slate-100">
                    <td className="p-3">
                      <div className="font-bold text-slate-900">{formatMonthLabel(row.month)}</div>
                      <div className="text-[11px] font-semibold text-slate-400">
                        {row.statusLabel} · {row.milestoneLabel}
                      </div>
                    </td>
                    <td className="p-3 font-bold text-slate-800">{row.owner}</td>
                    <td className="p-3 font-semibold text-slate-800">{row.metric}</td>
                    <td className="p-3 text-right tabular-nums text-slate-600">{row.targetDisplay}</td>
                    <td className="p-3 text-right tabular-nums font-bold text-slate-900">{row.resultDisplay}</td>
                    <td className="p-3 text-center">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusTone(row.status)}`}>
                        {row.status || 'Por validar'}
                      </span>
                    </td>
                    <td className="p-3 text-right tabular-nums font-extrabold text-slate-900">
                      {row.possible > 0 ? `${formatPtNumber(row.earned, 1)} / ${row.possible}` : 'Não conta'}
                    </td>
                  </tr>
                ))}
                {!performanceRows.length && <EmptyRow colSpan={7} text="Sem registos de objetivos neste período." />}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ==================== CUSTO COMIDA E PAPEL ==================== */}
      {activeSubTab === 'objectives_food_cost' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">Custo Comida e Papel</h3>
              <p className="text-sm text-slate-500">Estrutura baseada na tabela partilhada. Os campos calculados seguem as fórmulas da folha.</p>
            </div>
            <div className="flex gap-2">
              {monthPicker}
              <button
                type="button"
                onClick={addFoodRow}
                disabled={!editable || saving}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-3 py-2 text-sm font-extrabold text-slate-950 disabled:opacity-40"
              >
                <Plus size={16} /> Adicionar semana
              </button>
            </div>
          </div>
          {!editable && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
              Mês submetido: consulta apenas.
            </div>
          )}
          <div className="overflow-x-auto rounded-2xl border bg-white">
            <table className="min-w-[2200px] w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th rowSpan={2} className="border p-2">
                    Data
                  </th>
                  <th rowSpan={2} className="border p-2">
                    Vendas Produto
                  </th>
                  <th colSpan={14} className="border bg-amber-50 p-2">
                    FOOD
                  </th>
                  <th colSpan={14} className="border bg-sky-50 p-2">
                    PAPER
                  </th>
                </tr>
                <tr>
                  {[
                    'Stock Inicial',
                    'Compras',
                    'Transferências',
                    'Promos',
                    'Perdas',
                    'Refeições',
                    'Inventário Final',
                    'Food Teórico',
                    'S/Composição',
                    'Valor Estimado',
                    '% Estimado',
                    'Alimentos P&L',
                    '% Real P&L',
                    'Desvio',
                  ].map(h => (
                    <th key={`f${h}`} className="border p-2">
                      {h}
                    </th>
                  ))}
                  {[
                    'Stock Inicial',
                    'Compras',
                    'Transferências',
                    'Promos',
                    'Perdas',
                    'Refeições',
                    'Inventário Final',
                    'Paper Teórico',
                    'S/Composição',
                    'Valor Estimado',
                    '% Estimado',
                    'Papel P&L',
                    '% Real P&L',
                    'Desvio',
                  ].map(h => (
                    <th key={`p${h}`} className="border p-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {foodRows.map(row => (
                  <FoodCostTableRow
                    key={row.id}
                    row={row}
                    disabled={!editable}
                    onChange={patch => patchFood(row.id, patch)}
                  />
                ))}
                {!foodRows.length && (
                  <tr>
                    <td colSpan={30} className="p-8 text-center text-slate-500">
                      Ainda sem registos. Adicione uma linha para começar; os valores podem depois ser alimentados pelo relatório configurado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!editable || saving}
              onClick={() =>
                void saveDraft({
                  id: selectedMonth,
                  month: selectedMonth,
                  status: monthData?.status || 'draft',
                  goals: syncFoodCostToGoals(goals, foodRows),
                  foodCost: foodRows,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
            >
              <Save size={15} /> {saving ? 'A guardar…' : 'Guardar custo comida e papel'}
            </button>
          </div>
        </>
      )}

      {/* ==================== DEFINIÇÕES DE CLASSIFICAÇÃO ==================== */}
      {activeSubTab === 'objectives_settings' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">Definições de Classificação & Regras</h3>
              <p className="text-sm text-slate-500">
                As regras oficiais da unidade já vêm pré-configuradas para os KPIs padrão (Superado 100%, Atingido 75%, Próximo 50%, Não Atingido 0%). Personalize qualquer indicador abaixo se necessário.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4" aria-label="Legenda das classificações">
            <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusTone('Superado')}`}>Superado · 100%</span>
            <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusTone('Atingido')}`}>Atingido · 75%</span>
            <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusTone('Próximo')}`}>Próximo · 50%</span>
            <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusTone('Não Atingido')}`}>Não Atingido · 0%</span>
          </div>

          <div className="space-y-3">
            {criteriaMetrics.map((metric, i) => {
              const savedCustom = criterionForDraft(metric);
              const rule = resolveKpiRule(metric, savedCustom);
              const targetMatch = goals.find(g => normalizeMetricKey(g.metric) === normalizeMetricKey(metric));

              return (
                <article key={metric} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-500">KPI {i + 1}</div>
                      <h4 className="text-base font-extrabold text-slate-900">{metric}</h4>
                    </div>
                    <div className="flex items-center gap-2">
                      {savedCustom ? (
                        <button
                          type="button"
                          onClick={() => resetCriterionToDefault(metric)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <RotateCcw size={12} /> Repor regra padrão
                        </button>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800">
                          Regra padrão da unidade
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-5">
                    <label className="text-xs font-bold text-slate-500">
                      Modo
                      <select
                        value={rule.comparisonMode}
                        onChange={e =>
                          patchCriterionForMetric(metric, {
                            comparisonMode: e.target.value as 'target' | 'theoretical' | 'manual',
                          })
                        }
                        className={`${inputClass} mt-1 text-xs font-semibold`}
                      >
                        <option value="target">Objetivo do Mês</option>
                        <option value="theoretical">Real vs. Teórico</option>
                        <option value="manual">Seleção Manual</option>
                      </select>
                    </label>

                    <div className="text-xs font-bold text-slate-500">
                      Direção
                      <div className="mt-1 inline-flex w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
                        <button
                          type="button"
                          disabled={rule.comparisonMode === 'manual'}
                          onClick={() => patchCriterionForMetric(metric, { direction: 'lower' })}
                          className={`flex-1 py-2 text-xs font-extrabold transition-colors disabled:opacity-40 ${
                            rule.direction === 'lower' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          − Menor melhor
                        </button>
                        <button
                          type="button"
                          disabled={rule.comparisonMode === 'manual'}
                          onClick={() => patchCriterionForMetric(metric, { direction: 'higher' })}
                          className={`flex-1 border-l border-slate-200 py-2 text-xs font-extrabold transition-colors disabled:opacity-40 ${
                            rule.direction === 'higher' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          + Maior melhor
                        </button>
                      </div>
                    </div>

                    <label className="text-xs font-bold text-slate-500">
                      Margem Superado
                      <input
                        disabled={rule.comparisonMode === 'manual'}
                        min="0"
                        type="number"
                        step="0.01"
                        value={rule.superadoDelta}
                        onChange={e => patchCriterionForMetric(metric, { superadoDelta: Math.max(0, Number(e.target.value) || 0) })}
                        className={`${inputClass} mt-1 tabular-nums text-xs`}
                      />
                    </label>

                    <label className="text-xs font-bold text-slate-500">
                      Desvio Atingido
                      <input
                        disabled={rule.comparisonMode === 'manual'}
                        type="number"
                        step="0.01"
                        value={rule.atingidoOffset}
                        onChange={e => patchCriterionForMetric(metric, { atingidoOffset: Number(e.target.value) || 0 })}
                        className={`${inputClass} mt-1 tabular-nums text-xs`}
                      />
                    </label>

                    <label className="text-xs font-bold text-slate-500">
                      Tolerância Próximo
                      <input
                        disabled={rule.comparisonMode === 'manual'}
                        min="0"
                        type="number"
                        step="0.01"
                        value={rule.nearDelta}
                        onChange={e => patchCriterionForMetric(metric, { nearDelta: Math.max(0, Number(e.target.value) || 0) })}
                        className={`${inputClass} mt-1 tabular-nums text-xs`}
                      />
                    </label>
                  </div>

                  <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                    {describeKpiRuleText(metric, targetMatch?.target, savedCustom) ||
                      'Defina um objetivo numérico neste KPI para visualizar os intervalos exatos.'}
                  </div>
                </article>
              );
            })}

            {criteriaMetrics.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <Target className="mx-auto mb-2 text-slate-400" />
                <p className="font-bold text-slate-700">Ainda não há KPIs configurados</p>
                <p className="mt-1 text-sm text-slate-500">
                  Importe ou adicione temas na aba Objetivos para visualizar e ajustar as regras.
                </p>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving || criteriaMetrics.length === 0}
              onClick={() => void saveCriteria(criteriaDraft)}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
            >
              <Save size={15} /> {saving ? 'A guardar…' : 'Guardar definições'}
            </button>
          </div>
        </>
      )}

      {/* ==================== RELATÓRIOS ==================== */}
      {activeSubTab === 'objectives_reports' && (
        <>
          <div>
            <h3 className="text-xl font-extrabold text-slate-900">Relatórios</h3>
            <p className="text-sm text-slate-500">
              Cada ficheiro carregado cria uma linha nova em Custo Comida e Papel, no mês da data do relatório.
            </p>
          </div>
          <div className="rounded-3xl border-2 border-dashed border-slate-300 bg-white p-8 text-center">
            <Upload className="mx-auto mb-3 text-slate-500" size={28} />
            <p className="font-extrabold text-slate-800">Carregar relatório</p>
            <p className="mt-1 text-sm text-slate-500">
              Excel (.xls/.xlsx) ou CSV. São lidas as colunas monetárias Food e Paper, as Vendas Líquidas Produto e a data do relatório.
            </p>
            <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white">
              <FileSpreadsheet size={16} /> Selecionar ficheiros
              <input
                type="file"
                multiple
                accept=".xlsx,.xls,.csv,.pdf"
                className="sr-only"
                onChange={e => {
                  const files = Array.from(e.currentTarget.files || []) as File[];
                  e.currentTarget.value = '';
                  if (files.length) void handleReportFiles(files);
                }}
              />
            </label>
          </div>
        </>
      )}

      {/* Modals */}
      <ImportObjectivesModal
        isOpen={importModalOpen}
        initialMonth={selectedMonth}
        managerNames={activeManagerNames}
        existingOwnerMap={existingOwnerMap}
        onClose={() => setImportModalOpen(false)}
        onConfirmImport={handleConfirmImportedPrint}
      />

      <WhatsAppShareModal
        isOpen={shareModalOpen}
        restaurantName={restaurantName}
        monthLabel={formatMonthLabel(selectedMonth)}
        monthKeyStr={selectedMonth}
        initialPeriodId={focusedPeriodId || summaryCheckpoint.id}
        goals={goals}
        managerOptions={Array.from(
          new Set([...activeManagerNames, ...goals.map(g => g.owner).filter(o => Boolean(o) && o !== 'EQUIPA')])
        )}
        resolveCheckpoint={resolveCheckpoint}
        findCriterion={findCriterion}
        onClose={() => setShareModalOpen(false)}
      />
    </div>
  );
};

const Kpi: React.FC<{
  label: string;
  value: string;
  subValue?: string;
  icon: React.ReactNode;
  className?: string;
}> = ({ label, value, subValue, icon, className = 'border-slate-200 bg-white' }) => (
  <div className={`rounded-2xl border p-4 ${className}`}>
    <div className="flex items-center justify-between text-slate-500">
      <span className="text-xs font-bold uppercase">{label}</span>
      {icon}
    </div>
    <div className="mt-2 text-2xl font-black tabular-nums text-slate-900">{value}</div>
    {subValue && <div className="mt-0.5 text-xs font-semibold text-slate-600">{subValue}</div>}
  </div>
);

const EmptyRow: React.FC<{ colSpan: number; text: string }> = ({ colSpan, text }) => (
  <tr>
    <td colSpan={colSpan} className="p-8 text-center text-slate-500">
      {text}
    </td>
  </tr>
);

const foodCostEstimate = (row: FoodCostEntry) =>
  Number(row.foodTheoretical || 0) + Number(row.foodWithoutComposition || 0);
const foodCostActual = (row: FoodCostEntry) =>
  Number(row.foodOpening || 0) +
  Number(row.foodPurchases || 0) +
  Number(row.foodTransfers || 0) -
  Number(row.foodPromos || 0) -
  Number(row.foodLosses || 0) -
  Number(row.foodMeals || 0) -
  Number(row.foodFinalInventory || 0);
const paperCostEstimate = (row: FoodCostEntry) =>
  Number(row.paperTheoretical || 0) + Number(row.paperWithoutComposition || 0);
const paperCostActual = (row: FoodCostEntry) =>
  Number(row.paperOpening || 0) +
  Number(row.paperPurchases || 0) +
  Number(row.paperTransfers || 0) -
  Number(row.paperPromos || 0) -
  Number(row.paperLosses || 0) -
  Number(row.paperMeals || 0) -
  Number(row.paperFinalInventory || 0);

const weekIdForDate = (date: string) => {
  const day = Number(date.slice(8, 10));
  return day >= 1 ? `week-${Math.min(4, Math.ceil(day / 7))}` : '';
};
const costPercent = (part: number, total: number) => (total ? Math.round((part / total) * 10000) / 100 : undefined);

const FoodCostTableRow: React.FC<{
  row: FoodCostEntry;
  disabled: boolean;
  onChange: (patch: Partial<FoodCostEntry>) => void;
}> = ({ row, disabled, onChange }) => {
  const number = (key: keyof FoodCostEntry, value: string) =>
    onChange({ [key]: value === '' ? 0 : Number(value) } as Partial<FoodCostEntry>);
  const foodEstimate = foodCostEstimate(row);
  const foodActual = foodCostActual(row);
  const paperEstimate = paperCostEstimate(row);
  const paperActual = paperCostActual(row);
  const fKeys: (keyof FoodCostEntry)[] = [
    'foodOpening',
    'foodPurchases',
    'foodTransfers',
    'foodPromos',
    'foodLosses',
    'foodMeals',
    'foodFinalInventory',
    'foodTheoretical',
    'foodWithoutComposition',
  ];
  const pKeys: (keyof FoodCostEntry)[] = [
    'paperOpening',
    'paperPurchases',
    'paperTransfers',
    'paperPromos',
    'paperLosses',
    'paperMeals',
    'paperFinalInventory',
    'paperTheoretical',
    'paperWithoutComposition',
  ];
  const field = (key: keyof FoodCostEntry) => (
    <td key={key} className="border p-1">
      <input
        disabled={disabled}
        type="number"
        step="0.01"
        value={Number(row[key] || 0)}
        onChange={e => number(key, e.target.value)}
        className="w-24 rounded border border-slate-200 px-1.5 py-1 text-right disabled:bg-slate-50"
      />
    </td>
  );
  const computed = (value: number) => (
    <td className="border bg-slate-50 p-2 text-right font-semibold">{money(value)}</td>
  );
  const percent = (value: number) => (
    <td className="border bg-slate-50 p-2 text-right">
      {Number(row.productSales) ? `${((value / Number(row.productSales)) * 100).toFixed(2)}%` : '—'}
    </td>
  );
  return (
    <tr>
      <td className="border p-1">
        <input
          disabled={disabled}
          type="date"
          value={row.date}
          onChange={e => onChange({ date: e.target.value })}
          className="w-32 rounded border px-1.5 py-1"
        />
      </td>
      <td className="border p-1">
        <input
          disabled={disabled}
          type="number"
          step="0.01"
          value={row.productSales}
          onChange={e => number('productSales', e.target.value)}
          className="w-24 rounded border px-1.5 py-1 text-right"
        />
      </td>
      {fKeys.slice(0, 7).map(field)}
      {field('foodTheoretical')}
      {field('foodWithoutComposition')}
      {computed(foodEstimate)}
      {percent(foodEstimate)}
      {computed(foodActual)}
      {percent(foodActual)}
      {computed(foodEstimate - foodActual)}
      {pKeys.slice(0, 7).map(field)}
      {field('paperTheoretical')}
      {field('paperWithoutComposition')}
      {computed(paperEstimate)}
      {percent(paperEstimate)}
      {computed(paperActual)}
      {percent(paperActual)}
      {computed(paperEstimate - paperActual)}
    </tr>
  );
};

export default ObjectivesControl;
