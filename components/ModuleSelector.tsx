import React, { useEffect, useMemo, useState } from 'react';
import {
  AppSettings,
  Employee,
  DailySchedule,
  HistoryEntry,
  CofreCount,
  DepositRecord,
  ProsegurWeeklyDeposit,
  DeliveryRecord,
  CreditNoteRecord,
  MonthlyOperationalData,
  ManagerTaskChecklist,
  HappyMealCollection,
} from '../types';
import {
  getCofreCounts,
  getDeposits,
  getProsegurWeeklyDeposits,
  getDeliveries,
  getCredits,
  getMonthlyOps,
  getManagerChecklists,
  getPortalLinksConfig,
  getHappyMealCollections,
} from '../services/firebaseService';
import {
  Users,
  Wallet,
  FileSpreadsheet,
  ArrowRight,
  ArrowUpRight,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  LogOut,
  ClipboardCheck,
  Settings,
  CalendarDays,
  Bell,
  Sparkles,
  RefreshCw,
  Target,
  ShieldCheck,
  Globe,
  Check,
  RotateCcw,
  Bike,
  Clock,
  Gift,
} from 'lucide-react';

export type ModuleKey =
  | 'positioning'
  | 'finance'
  | 'billing'
  | 'manager_tasks'
  | 'agenda'
  | 'cleaning_plan'
  | 'safety'
  | 'objectives'
  | 'external_links'
  | 'happy_meal';

export type DepartmentId = 'operacoes' | 'qualidade' | 'manutencao_it' | 'pessoas';

export type GridModuleKey =
  | Exclude<ModuleKey, 'agenda' | 'external_links'>
  | 'delivery_control'
  | 'havi_connect'
  | 'schedule_changes';

const DEPARTMENTS: { id: DepartmentId; label: string }[] = [
  { id: 'operacoes', label: 'Operações' },
  { id: 'qualidade', label: 'Qualidade' },
  { id: 'manutencao_it', label: 'Manutenção & IT' },
  { id: 'pessoas', label: 'Pessoas' },
];

const DEFAULT_MODULE_ORDER: GridModuleKey[] = [
  'positioning',
  'finance',
  'billing',
  'objectives',
  'delivery_control',
  'schedule_changes',
  'cleaning_plan',
  'happy_meal',
  'havi_connect',
  'safety',
  'manager_tasks',
];

const DEFAULT_MODULE_DEPARTMENTS: Record<GridModuleKey, DepartmentId> = {
  positioning: 'operacoes',
  finance: 'operacoes',
  billing: 'operacoes',
  objectives: 'operacoes',
  delivery_control: 'operacoes',
  schedule_changes: 'operacoes',
  cleaning_plan: 'qualidade',
  happy_meal: 'qualidade',
  havi_connect: 'qualidade',
  safety: 'manutencao_it',
  manager_tasks: 'pessoas',
};

interface ModuleSelectorProps {
  restaurant: AppSettings;
  onSelectModule: (module: ModuleKey, subTab?: string) => void;
  onSaveModuleLayout?: (
    order: GridModuleKey[],
    departments: Record<string, DepartmentId>
  ) => Promise<void> | void;
  onLogout: () => void;
  onSettingsClick: () => void;
  todayEventsCount?: number;
  onOpenTodayReminders?: () => void;
  employees?: Employee[];
  schedules?: DailySchedule[];
  history?: HistoryEntry[];
}

const HAVI_CODE_MAP: Record<string, string> = {
  Congelados: 'A',
  Refrigerados: 'B',
  'Secos Comida': 'C',
  'Secos Papel': 'D',
  'Manutenção & Limpeza': 'E',
  'Manutenção Limpeza': 'E',
  'Marketing IPL': 'F',
  'Marketing Geral': 'G',
  'Produtos Frescos': 'H',
  'Manutenção & Limpeza Compras': 'I',
  'Manutenção Limpeza Compras': 'I',
  Condimentos: 'J',
  'Condimentos Cozinha': 'L',
  'Material Adm': 'M',
  Manuais: 'N',
  'Ferramentas Utensilios': 'O',
  'Ferramentas Utensílios': 'O',
  'Ferramentas & Utensílios': 'O',
  'Marketing Geral Custo': 'P',
  Fardas: 'R',
  'Distribuição de Marketing': 'S',
  'Bulk Alimentar': 'T',
  'Bulk Papel': 'U',
};

const getCatFromGroup = (groupOrCode: string): string => {
  if (!groupOrCode) return 'Outros';
  const trimmed = groupOrCode.trim();
  if (
    ['Comida', 'Papel', 'F. Operacionais', 'Material Adm', 'Happy Meal', 'Outros'].includes(
      trimmed
    )
  ) {
    return trimmed;
  }
  const code = HAVI_CODE_MAP[trimmed] || trimmed;
  if (['A', 'B', 'C', 'H', 'J', 'L', 'T'].includes(code)) return 'Comida';
  if (['D', 'U'].includes(code)) return 'Papel';
  if (['E', 'I', 'O'].includes(code)) return 'F. Operacionais';
  if (['M'].includes(code)) return 'Material Adm';
  if (['F'].includes(code)) return 'Happy Meal';
  return 'Outros';
};

export const ModuleSelector: React.FC<ModuleSelectorProps> = ({
  restaurant,
  onSelectModule,
  onSaveModuleLayout,
  onLogout,
  onSettingsClick,
  todayEventsCount = 0,
  onOpenTodayReminders,
  employees = [],
  schedules = [],
  history = [],
}) => {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [loadingKpis, setLoadingKpis] = useState(true);
  const [cofreCounts, setCofreCounts] = useState<CofreCount[]>([]);
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [weeklyProsegur, setWeeklyProsegur] = useState<ProsegurWeeklyDeposit[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [credits, setCredits] = useState<CreditNoteRecord[]>([]);
  const [monthlyOps, setMonthlyOps] = useState<MonthlyOperationalData | null>(null);
  const [checklists, setChecklists] = useState<ManagerTaskChecklist[]>([]);
  const [portalStats, setPortalStats] = useState<{ links: number; areas: number } | null>(null);
  const [happyMealCols, setHappyMealCols] = useState<HappyMealCollection[]>([]);

  const normalizeOrder = (raw?: string[]): GridModuleKey[] => {
    const valid = (raw || []).filter((k): k is GridModuleKey =>
      DEFAULT_MODULE_ORDER.includes(k as GridModuleKey)
    );
    const missing = DEFAULT_MODULE_ORDER.filter(k => !valid.includes(k));
    return [...valid, ...missing];
  };

  const normalizeDepartments = (
    raw?: Record<string, string>
  ): Record<GridModuleKey, DepartmentId> => {
    const validDeptIds = new Set<DepartmentId>(DEPARTMENTS.map(d => d.id));
    const result: Record<GridModuleKey, DepartmentId> = { ...DEFAULT_MODULE_DEPARTMENTS };
    if (raw) {
      DEFAULT_MODULE_ORDER.forEach(key => {
        const dept = raw[key] as DepartmentId | undefined;
        if (dept && validDeptIds.has(dept)) {
          result[key] = dept;
        }
      });
    }
    return result;
  };

  const [moduleOrder, setModuleOrder] = useState<GridModuleKey[]>(() => {
    if (restaurant.moduleOrder && restaurant.moduleOrder.length > 0) {
      return normalizeOrder(restaurant.moduleOrder);
    }
    try {
      const cached = localStorage.getItem(`app_module_order_${restaurant.restaurantId}`);
      if (cached) return normalizeOrder(JSON.parse(cached));
    } catch {
      // ignore storage error
    }
    return DEFAULT_MODULE_ORDER;
  });

  const [moduleDepartments, setModuleDepartments] = useState<Record<GridModuleKey, DepartmentId>>(
    () => {
      if (restaurant.moduleDepartments && Object.keys(restaurant.moduleDepartments).length > 0) {
        return normalizeDepartments(restaurant.moduleDepartments);
      }
      try {
        const cached = localStorage.getItem(`app_module_depts_${restaurant.restaurantId}`);
        if (cached) return normalizeDepartments(JSON.parse(cached));
      } catch {
        // ignore storage error
      }
      return DEFAULT_MODULE_DEPARTMENTS;
    }
  );

  const [isAdjustingOrder, setIsAdjustingOrder] = useState(false);
  const [draggedKey, setDraggedKey] = useState<GridModuleKey | null>(null);
  const [dragOverKey, setDragOverKey] = useState<GridModuleKey | null>(null);
  const [dragOverDept, setDragOverDept] = useState<DepartmentId | null>(null);

  useEffect(() => {
    if (restaurant.moduleOrder && restaurant.moduleOrder.length > 0) {
      setModuleOrder(normalizeOrder(restaurant.moduleOrder));
    }
    if (restaurant.moduleDepartments && Object.keys(restaurant.moduleDepartments).length > 0) {
      setModuleDepartments(normalizeDepartments(restaurant.moduleDepartments));
    }
  }, [restaurant.restaurantId, restaurant.moduleOrder, restaurant.moduleDepartments]);

  const applyLayout = (
    nextOrder: GridModuleKey[],
    nextDepts: Record<GridModuleKey, DepartmentId>
  ) => {
    const cleanOrder = normalizeOrder(nextOrder);
    const cleanDepts = normalizeDepartments(nextDepts);
    setModuleOrder(cleanOrder);
    setModuleDepartments(cleanDepts);
    try {
      localStorage.setItem(
        `app_module_order_${restaurant.restaurantId}`,
        JSON.stringify(cleanOrder)
      );
      localStorage.setItem(
        `app_module_depts_${restaurant.restaurantId}`,
        JSON.stringify(cleanDepts)
      );
    } catch {
      // ignore storage error
    }
    void onSaveModuleLayout?.(cleanOrder, cleanDepts);
  };

  const moveCardByStep = (key: GridModuleKey, delta: -1 | 1) => {
    const dept = moduleDepartments[key] || DEFAULT_MODULE_DEPARTMENTS[key];
    const deptKeys = moduleOrder.filter(
      k => (moduleDepartments[k] || DEFAULT_MODULE_DEPARTMENTS[k]) === dept
    );
    const pos = deptKeys.indexOf(key);
    const targetPos = pos + delta;
    if (pos < 0 || targetPos < 0 || targetPos >= deptKeys.length) return;
    const swapKey = deptKeys[targetPos];
    const idxA = moduleOrder.indexOf(key);
    const idxB = moduleOrder.indexOf(swapKey);
    if (idxA < 0 || idxB < 0) return;
    const next = [...moduleOrder];
    [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
    applyLayout(next, moduleDepartments);
  };

  const moveCardToDepartment = (key: GridModuleKey, targetDept: DepartmentId) => {
    const nextDepts = { ...moduleDepartments, [key]: targetDept };
    const withoutKey = moduleOrder.filter(k => k !== key);
    const nextOrder = [...withoutKey, key];
    applyLayout(nextOrder, nextDepts);
  };

  const handleDropOnCard = (targetKey: GridModuleKey) => {
    if (!draggedKey || draggedKey === targetKey) {
      setDraggedKey(null);
      setDragOverKey(null);
      setDragOverDept(null);
      return;
    }
    const targetDept = moduleDepartments[targetKey] || DEFAULT_MODULE_DEPARTMENTS[targetKey];
    const nextDepts = { ...moduleDepartments, [draggedKey]: targetDept };
    const nextOrder = [...moduleOrder];
    const fromIdx = nextOrder.indexOf(draggedKey);
    const toIdx = nextOrder.indexOf(targetKey);
    if (fromIdx < 0 || toIdx < 0) {
      setDraggedKey(null);
      setDragOverKey(null);
      setDragOverDept(null);
      return;
    }
    const [moved] = nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);
    setDraggedKey(null);
    setDragOverKey(null);
    setDragOverDept(null);
    applyLayout(nextOrder, nextDepts);
  };

  const handleDropOnDepartment = (targetDept: DepartmentId) => {
    if (!draggedKey) {
      setDragOverDept(null);
      return;
    }
    const dragged = draggedKey;
    setDraggedKey(null);
    setDragOverKey(null);
    setDragOverDept(null);
    moveCardToDepartment(dragged, targetDept);
  };

  useEffect(() => {
    let active = true;
    const fetchSummary = async () => {
      setLoadingKpis(true);
      try {
        const [cofre, deps, weekly, dels, creds, mOps, chks, portals, hmCols] = await Promise.all([
          getCofreCounts(restaurant.restaurantId).catch(() => []),
          getDeposits(restaurant.restaurantId).catch(() => []),
          getProsegurWeeklyDeposits(restaurant.restaurantId).catch(() => []),
          getDeliveries(restaurant.restaurantId).catch(() => []),
          getCredits(restaurant.restaurantId).catch(() => []),
          getMonthlyOps(restaurant.restaurantId, currentMonthStr).catch(() => null),
          getManagerChecklists(restaurant.restaurantId).catch(() => []),
          getPortalLinksConfig(restaurant.restaurantId).catch(() => null),
          getHappyMealCollections(restaurant.restaurantId).catch(() => []),
        ]);
        if (!active) return;
        setCofreCounts(cofre || []);
        setDeposits(deps || []);
        setWeeklyProsegur(weekly || []);
        setDeliveries(dels || []);
        setCredits(creds || []);
        setMonthlyOps(mOps);
        setChecklists(chks || []);
        setHappyMealCols(hmCols || []);
        if (portals) {
          setPortalStats({
            links: portals.links?.length || 0,
            areas: portals.areas?.length || 0,
          });
        } else {
          setPortalStats(null);
        }
      } finally {
        if (active) setLoadingKpis(false);
      }
    };
    fetchSummary();
    return () => {
      active = false;
    };
  }, [restaurant.restaurantId, currentMonthStr]);

  const formatEUR = (v: number) =>
    v.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

  // Live Operational & Financial Telemetry
  const telemetry = useMemo(() => {
    // 1. Safe & Treasury
    const byDate: Record<string, { ab?: CofreCount; ta?: CofreCount; fe?: CofreCount; closed?: boolean }> = {};
    cofreCounts.forEach(c => {
      if (!byDate[c.date]) byDate[c.date] = {};
      if (c.turn === 'Abertura') byDate[c.date].ab = c;
      if (c.turn === 'Tarde') byDate[c.date].ta = c;
      if (c.turn === 'Fecho') byDate[c.date].fe = c;
      if (c.isDayClosed) byDate[c.date].closed = true;
    });

    const todaySafe = byDate[todayStr] || {};
    const readyToCloseDays = Object.entries(byDate).filter(
      ([, d]) => !d.closed && d.ab?.isLocked && d.ta?.isLocked && d.fe?.isLocked
    ).length;

    const getDepCash = (dep?: DepositRecord): number => {
      if (!dep) return 0;
      if (!dep.rows) return (dep as any).amount || 0;
      return dep.rows.reduce((sum, row) => sum + (row.dinheiro || 0) + (row.sangria || 0), 0);
    };

    const openWeek = weeklyProsegur.find(w => !w.endDate && w.status !== 'Encerrado');
    let openProsegurTotal = 0;
    if (openWeek) {
      let dailySum = 0;
      for (let idx = 0; idx < 7; idx++) {
        const dt = new Date(openWeek.startDate + 'T12:00:00');
        dt.setDate(dt.getDate() + idx);
        const dStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const dayDeps = deposits.filter(d => d.date === dStr);
        const dayCash = dayDeps.reduce((s, d) => s + getDepCash(d), 0);
        const saved = openWeek.dailyDeposits?.find(d => d.dayIndex === idx)?.amount || 0;
        dailySum += dayCash > 0 ? dayCash : saved;
      }
      const coinSum = Number(openWeek.coinDepositsValue1 || 0) + Number(openWeek.coinDepositsValue2 || 0);
      openProsegurTotal = dailySum + coinSum;
    }

    // 2. Billing & HAVI vs MyStore Gross Variance
    const monthDeliveries = deliveries.filter(d => d.date?.startsWith(currentMonthStr));
    const monthCredits = credits.filter(c => c.date?.startsWith(currentMonthStr));

    let haviTotal = 0;
    const catNetDiffs: Record<string, number> = {
      Comida: 0,
      Papel: 0,
      'F. Operacionais': 0,
      'Material Adm': 0,
      'Happy Meal': 0,
      Outros: 0,
    };

    monthDeliveries.forEach(rec => {
      (rec.haviGroups || []).forEach(g => {
        haviTotal += g.total || 0;
      });
      Object.keys(catNetDiffs).forEach(cat => {
        const smsVal = rec.smsValues?.find(v => v.description === cat)?.amount || 0;
        const haviSub = rec.isManualInsertion
          ? (rec.manualHaviValues || {})[cat] || 0
          : (rec.haviGroups || [])
              .filter(g => getCatFromGroup(g.group || g.description) === cat)
              .reduce((s, g) => s + (g.total || 0), 0);
        const pDiff = (rec.priceDifferences || [])
          .filter(i => (i.category ? i.category === cat : getCatFromGroup(i.haviGroup || '') === cat))
          .reduce((s, i) => s + ((i.priceHavi || 0) - (i.priceSms || 0)), 0);
        const mDiff = (rec.missingProducts || [])
          .filter(m => getCatFromGroup(m.group) === cat)
          .reduce((s, m) => s + (m.priceHavi || 0), 0);
        catNetDiffs[cat] += haviSub - smsVal - pDiff - mDiff;
      });
    });

    monthCredits.forEach(c => {
      const valH = c.valueHavi ?? c.value ?? 0;
      const valS = c.valueMyStore ?? 0;
      haviTotal -= valH;
      const catH = getCatFromGroup(c.haviGroup || 'Outros');
      const catS = getCatFromGroup(c.myStoreGroup || 'Outros');
      catNetDiffs[catH] = (catNetDiffs[catH] || 0) - valH;
      catNetDiffs[catS] = (catNetDiffs[catS] || 0) + valS;
    });

    const netHaviDiff = Object.values(catNetDiffs).reduce((s, v) => s + v, 0);
    const grossHaviDiff = Object.values(catNetDiffs).reduce((s, v) => s + Math.abs(v), 0);

    // 3. Monthly P&L / Food & Paper Cost
    const vendasMes = monthlyOps?.vendasMes || 0;
    const foodPct =
      vendasMes > 0 && monthlyOps?.consumoComida
        ? (monthlyOps.consumoComida / vendasMes) * 100
        : null;
    const paperPct =
      vendasMes > 0 && monthlyOps?.consumoPapel
        ? (monthlyOps.consumoPapel / vendasMes) * 100
        : null;
    const missingSupplierInvoices = (monthlyOps?.otherSuppliers || []).filter(
      s => (s.myStoreValue || 0) > 0 && (!s.invoiceValue || s.invoiceValue === 0)
    ).length;

    // 4. Shifts & Checklists
    const todaySched = schedules.find(s => s.date === todayStr);
    const positionedToday = todaySched?.shifts?.ABERTURA
      ? new Set(Object.values(todaySched.shifts.ABERTURA).flat().filter(Boolean)).size
      : 0;
    const expiredDrafts = schedules.filter(s => {
      if (s.date >= todayStr) return false;
      const activeShifts = Object.keys(s.shifts || {}).filter(
        k => Object.keys((s.shifts as any)[k] || {}).length > 0
      );
      return activeShifts.some(sh => !(s.lockedShifts || []).includes(sh as any));
    }).length;

    const latestHistory = [...history].sort((a, b) => b.date.localeCompare(a.date))[0];
    const pendingChecklists = checklists.filter(c => !c.isApproved).length;

    return {
      todaySafe,
      readyToCloseDays,
      openProsegurTotal,
      haviTotal,
      netHaviDiff,
      grossHaviDiff,
      vendasMes,
      foodPct,
      paperPct,
      missingSupplierInvoices,
      positionedToday,
      expiredDrafts,
      latestHistory,
      pendingChecklists,
    };
  }, [cofreCounts, weeklyProsegur, deliveries, credits, monthlyOps, schedules, history, checklists, todayStr, currentMonthStr]);

  const formattedToday = now.toLocaleDateString('pt-PT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-[#F6F9F7] flex flex-col">
      {/* Top Executive Bar */}
      <header className="sticky top-0 z-30 bg-[#134E2E] border-b-4 border-[#FFC72C] text-white px-4 sm:px-8 h-16 flex justify-between items-center shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white p-0.5 flex items-center justify-center shadow-md shrink-0 overflow-hidden">
            <img
              src="/assets/aistudio/image_fd9e65f5.png"
              alt="McDonald's"
              className="w-full h-full object-contain scale-110"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-extrabold text-white truncate">
                {restaurant.restaurantName}
              </h1>
              <span className="hidden sm:inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#0B331E]/70 text-[#FFC72C] border border-[#FFC72C]/30">
                {restaurant.restaurantType}
              </span>
            </div>
            <p className="text-xs text-emerald-100/80 capitalize truncate">{formattedToday}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {todayEventsCount > 0 && onOpenTodayReminders && (
            <button
              onClick={onOpenTodayReminders}
              className="flex items-center gap-1.5 text-[#0B331E] bg-[#FFC72C] border border-[#E5B01B] hover:bg-[#E5B01B] transition-colors px-3 py-2 rounded-xl text-xs font-black cursor-pointer shadow-sm"
              title="Ver lembretes de hoje"
            >
              <Bell size={15} className="text-[#0B331E]" />
              <span className="hidden sm:inline">
                {todayEventsCount} {todayEventsCount === 1 ? 'Evento hoje' : 'Eventos hoje'}
              </span>
              <span className="sm:hidden">{todayEventsCount}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectModule('agenda')}
            className="flex items-center gap-2 text-white bg-[#0B331E]/60 hover:bg-[#1D6B42] hover:text-[#FFC72C] border border-[#1A5D38] transition-colors px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            title="Agenda Operacional Digital"
            aria-label="Abrir Agenda Operacional Digital"
          >
            <CalendarDays size={16} className="text-[#FFC72C]" />
            <span className="hidden sm:inline">Agenda</span>
          </button>
          <button
            onClick={onSettingsClick}
            className="flex items-center gap-2 text-white bg-[#0B331E]/60 hover:bg-[#1D6B42] hover:text-[#FFC72C] border border-[#1A5D38] transition-colors px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <Settings size={16} />
            <span className="hidden sm:inline">Equipa ({employees.length})</span>
          </button>
          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 text-emerald-100/90 hover:text-white hover:bg-red-600/80 transition-colors px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <LogOut size={16} />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </header>

      {/* Main Executive Cockpit */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-7 animate-fade-in">
        {/* Intro Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <span className="text-[11px] font-extrabold uppercase tracking-widest text-[#134E2E] inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#FFC72C]" />
              Controlo da Unidade
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B331E] tracking-tight mt-0.5">
              Menu Principal
            </h2>
          </div>
          {loadingKpis && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#134E2E]/70 font-medium">
              <RefreshCw size={13} className="animate-spin text-[#134E2E]" /> A atualizar indicadores...
            </span>
          )}
        </div>

        {/* Featured Centered Wide Rectangular Card: Links McD e Externos */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => onSelectModule('external_links')}
            className="group w-full max-w-4xl bg-white rounded-2xl px-6 py-4 border border-[#134E2E]/20 shadow-sm hover:shadow-lg hover:border-[#134E2E]/50 transition-all duration-200 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center transition-colors bg-emerald-50 text-[#134E2E] group-hover:bg-[#FFC72C] group-hover:text-[#0B331E] shrink-0">
                <Globe size={24} />
              </div>
              <div className="min-w-0">
                <h4 className="text-base sm:text-lg font-extrabold text-[#0B331E] tracking-tight">
                  Links McD e Externos
                </h4>
                <p className="text-xs text-slate-500 leading-snug mt-0.5">
                  Acessos diretos organizados por temas para portais do Grupo Imperial, McDonald&apos;s Portugal e plataformas externas.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 sm:pl-5 sm:border-l sm:border-[#134E2E]/10 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#134E2E]/10">
              <span className="text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                {portalStats
                  ? `${portalStats.links} portais · ${portalStats.areas} temas`
                  : 'Portais McD, Grupo & Externos'}
              </span>
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F3F8F5] group-hover:bg-[#134E2E] text-[#134E2E] group-hover:text-white text-xs font-extrabold transition-colors whitespace-nowrap shrink-0">
                Aceder <ArrowRight size={14} className="text-[#E5B01B] group-hover:text-[#FFC72C]" />
              </span>
            </div>
          </button>
        </div>

        {/* Modules Grouped by Store Departments */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#134E2E]/70">
              Departamentos da Loja
            </h3>

            <div className="flex items-center gap-2">
              {isAdjustingOrder && (
                <button
                  type="button"
                  onClick={() => applyLayout(DEFAULT_MODULE_ORDER, DEFAULT_MODULE_DEPARTMENTS)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 transition-colors cursor-pointer"
                >
                  <RotateCcw size={13} />
                  <span>Repor ordem</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsAdjustingOrder(v => !v);
                  setDraggedKey(null);
                  setDragOverKey(null);
                  setDragOverDept(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                  isAdjustingOrder
                    ? 'bg-[#134E2E] text-white hover:bg-[#0B331E] shadow-xs'
                    : 'bg-white border border-[#134E2E]/25 text-[#134E2E] hover:bg-[#F3F8F5]'
                }`}
              >
                {isAdjustingOrder ? <Check size={14} /> : <ArrowUpDown size={14} />}
                <span>{isAdjustingOrder ? 'Concluir posição' : 'Ajustar posição'}</span>
              </button>
            </div>
          </div>

          {isAdjustingOrder && (
            <div className="mb-6 px-4 py-2.5 rounded-xl bg-[#FFFBEB] border border-[#FFC72C] text-xs font-semibold text-[#0B331E] flex flex-wrap items-center justify-between gap-2">
              <span>
                Arraste os cartões, use as setas ou selecione o departamento para organizar a posição de cada módulo.
              </span>
            </div>
          )}

          {(() => {
            const cardDefinitions: Record<
              GridModuleKey,
              {
                key: GridModuleKey;
                title: string;
                desc: string;
                icon: any;
                accent: string;
                meta: string;
                externalHref?: string;
                imageSrc?: string;
              }
            > = {
              positioning: {
                key: 'positioning',
                title: 'Gestão Operacional & Turnos',
                desc: 'Planta 2D de posicionamento por posto, critérios de staffing, curva horária de vendas/GC e histórico.',
                icon: Users,
                accent: 'bg-blue-50 text-blue-700',
                meta:
                  telemetry.positionedToday > 0
                    ? `${telemetry.positionedToday} em turno hoje`
                    : 'Abrir posicionamento diário',
              },
              finance: {
                key: 'finance',
                title: 'Cofre & Depósitos',
                desc: 'Contagens de cofre (Abertura, Intermédio, Fecho), folhas de depósito, caixas surpresa, sangrias, Prosegur e despesas de caixa.',
                icon: Wallet,
                accent: 'bg-emerald-50 text-emerald-700',
                meta:
                  telemetry.readyToCloseDays > 0
                    ? `${telemetry.readyToCloseDays} dias prontos a encerrar`
                    : 'Cofre & Prosegur sincronizados',
              },
              billing: {
                key: 'billing',
                title: 'Havi & Food Cost',
                desc: 'Conferência automática de faturas PDF HAVI vs MyStore, notas de crédito, quebras e apuramento mensal de Food & Paper Cost.',
                icon: FileSpreadsheet,
                accent: 'bg-purple-50 text-purple-700',
                meta:
                  telemetry.haviTotal > 0
                    ? `HAVI Mês: ${formatEUR(telemetry.haviTotal)}`
                    : 'Descargas, NC e Resumo P&L',
              },
              manager_tasks: {
                key: 'manager_tasks',
                title: 'Tarefas & Checklists de Gerentes',
                desc: 'Acompanhamento semanal por departamento (Pessoas, Qualidade, Manutenção, Serviço), validação por supervisor e impressão oficial.',
                icon: ClipboardCheck,
                accent: 'bg-amber-50 text-amber-800',
                meta: `${checklists.length} checklists registadas`,
              },
              cleaning_plan: {
                key: 'cleaning_plan',
                title: 'Plano de Limpeza & Higiene',
                desc: 'Mapa semanal de higienização por turno, mapa do zelador, fluxograma de áreas por gerente e registo fotográfico.',
                icon: Sparkles,
                accent: 'bg-teal-50 text-teal-700',
                meta: 'Controlo semanal por área e turno',
              },
              happy_meal: {
                key: 'happy_meal',
                title: 'Controlo Happy Meal',
                desc: 'Inventário de coleções de brinquedos e livros, transferências Arrecadação ↔ Loja, contagens físicas e histórico de movimentos.',
                icon: Gift,
                accent: 'bg-yellow-50 text-amber-800',
                imageSrc: '/assets/aistudio/image_fa1ba163.png',
                meta: (() => {
                  const active = happyMealCols.filter(c => c.status === 'ativa');
                  const totalUnits = happyMealCols.reduce(
                    (sum, c) => sum + (c.stockArrecadacao || 0) + (c.stockLoja || 0),
                    0
                  );
                  if (active.length > 0) {
                    return `${active[0].name} · ${totalUnits.toLocaleString('pt-PT')} un`;
                  }
                  if (happyMealCols.length > 0) {
                    return `${happyMealCols.length} coleções · ${totalUnits.toLocaleString('pt-PT')} un`;
                  }
                  return 'Stock Arrecadação & Loja';
                })(),
              },
              safety: {
                key: 'safety',
                title: 'Prevenção e Segurança',
                desc: 'Livro de verificações de HST, extintores e iluminação de emergência com mapas, mala de primeiros socorros, lista de funcionários e sensibilização mensal.',
                icon: ShieldCheck,
                accent: 'bg-rose-50 text-rose-700',
                meta: 'Controlo de segurança e conformidade',
              },
              objectives: {
                key: 'objectives',
                title: 'Objetivos',
                desc: 'Visão geral, histórico, desempenho por gerente, custo comida e relatórios.',
                icon: Target,
                accent: 'bg-amber-50 text-amber-700',
                meta: 'Acompanhamento de objetivos',
              },
              delivery_control: {
                key: 'delivery_control',
                title: 'Controlo de Delivery',
                desc: 'Aplicação externa dedicada ao controlo operacional, registo de ocorrências e gestão de pedidos Delivery.',
                icon: Bike,
                accent: 'bg-orange-50 text-orange-700',
                meta: 'controlodlv.netlify.app',
                externalHref: 'https://controlodlv.netlify.app/',
                imageSrc: '/assets/aistudio/image_485f499a.png',
              },
              havi_connect: {
                key: 'havi_connect',
                title: 'HAVI Connect',
                desc: 'Portal oficial HAVI Connect para gestão de encomendas, qualidade de produto e acompanhamento logístico.',
                icon: Globe,
                accent: 'bg-emerald-50 text-[#134E2E]',
                meta: 'mcd-eu.haviconnect.com',
                externalHref: 'https://mcd-eu.haviconnect.com',
                imageSrc: '/assets/aistudio/Captura_de_ecra__2026-12-17__a_s_13.55.33_40096bb5.png',
              },
              schedule_changes: {
                key: 'schedule_changes',
                title: 'Pedidos de Alteração Horária',
                desc: 'Aplicação externa para consulta, aprovação e gestão de pedidos de alteração de horários, folgas e trocas.',
                icon: Clock,
                accent: 'bg-sky-50 text-sky-700',
                meta: 'alteracaohoraria.netlify.app',
                externalHref: 'https://alteracaohoraria.netlify.app/?tab=admin',
              },
            };

            return (
              <div className="space-y-9">
                {DEPARTMENTS.map(dept => {
                  const deptKeys = moduleOrder.filter(
                    k => (moduleDepartments[k] || DEFAULT_MODULE_DEPARTMENTS[k]) === dept.id
                  );

                  if (!isAdjustingOrder && deptKeys.length === 0) return null;

                  return (
                    <div
                      key={dept.id}
                      onDragOver={e => {
                        if (!isAdjustingOrder || !draggedKey) return;
                        e.preventDefault();
                        if (dragOverDept !== dept.id) setDragOverDept(dept.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverDept === dept.id) setDragOverDept(null);
                      }}
                      onDrop={e => {
                        if (!isAdjustingOrder || !draggedKey) return;
                        e.preventDefault();
                        handleDropOnDepartment(dept.id);
                      }}
                    >
                      {/* Department Title + Half-Width Underline Ending in Yellow */}
                      <div className="mb-4">
                        <h4 className="text-base sm:text-lg font-extrabold text-[#0B331E] tracking-tight leading-snug">
                          {dept.label}
                        </h4>
                        <div className="mt-1.5 w-2/3 sm:w-1/2 h-[3px] rounded-full overflow-hidden flex">
                          <div className="flex-1 bg-[#134E2E]" />
                          <div className="w-16 sm:w-24 bg-[#FFC72C] shrink-0" />
                        </div>
                      </div>

                      {deptKeys.length === 0 ? (
                        <div
                          className={`rounded-2xl border-2 border-dashed p-7 text-center text-xs font-semibold transition-colors ${
                            dragOverDept === dept.id
                              ? 'border-[#134E2E] bg-[#F3F8F5] text-[#0B331E]'
                              : 'border-slate-300 bg-white/60 text-slate-500'
                          }`}
                        >
                          Arraste um cartão para {dept.label} ou altere o departamento num cartão existente.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                          {deptKeys.map((modKey, idx) => {
                            const card = cardDefinitions[modKey];
                            if (!card) return null;
                            const Icon = card.icon;

                            if (isAdjustingOrder) {
                              const isDragging = draggedKey === card.key;
                              const isDragOver =
                                dragOverKey === card.key && draggedKey !== card.key;
                              const currentDept =
                                moduleDepartments[card.key] ||
                                DEFAULT_MODULE_DEPARTMENTS[card.key];

                              return (
                                <div
                                  key={card.key}
                                  draggable
                                  onDragStart={() => setDraggedKey(card.key)}
                                  onDragOver={e => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (dragOverKey !== card.key) setDragOverKey(card.key);
                                    if (dragOverDept !== null) setDragOverDept(null);
                                  }}
                                  onDragLeave={() => {
                                    if (dragOverKey === card.key) setDragOverKey(null);
                                  }}
                                  onDrop={e => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleDropOnCard(card.key);
                                  }}
                                  onDragEnd={() => {
                                    setDraggedKey(null);
                                    setDragOverKey(null);
                                    setDragOverDept(null);
                                  }}
                                  className={`bg-white rounded-2xl p-6 border-2 transition-all duration-150 text-left flex flex-col justify-between min-h-[210px] select-none cursor-grab active:cursor-grabbing ${
                                    isDragging
                                      ? 'opacity-45 border-[#134E2E]'
                                      : isDragOver
                                      ? 'border-[#134E2E] ring-4 ring-[#134E2E]/15 bg-[#F3F8F5]'
                                      : 'border-dashed border-[#134E2E]/35 shadow-sm'
                                  }`}
                                >
                                  <div>
                                    <div className="flex items-center justify-between gap-2 mb-3">
                                      <div className="flex items-center gap-2">
                                        <span className="p-2 rounded-lg bg-[#F3F8F5] text-[#134E2E]">
                                          <GripVertical size={18} />
                                        </span>
                                        <span className="font-mono text-xs font-extrabold text-[#134E2E] tabular-nums">
                                          Posição {idx + 1}
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => moveCardByStep(card.key, -1)}
                                          title="Mover para trás"
                                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-[#0B331E] hover:bg-[#F3F8F5] disabled:opacity-30 cursor-pointer"
                                        >
                                          <ChevronLeft size={16} />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx === deptKeys.length - 1}
                                          onClick={() => moveCardByStep(card.key, 1)}
                                          title="Mover para a frente"
                                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-[#0B331E] hover:bg-[#F3F8F5] disabled:opacity-30 cursor-pointer"
                                        >
                                          <ChevronRight size={16} />
                                        </button>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-3 mb-2">
                                      {card.imageSrc ? (
                                        <div className="h-10 rounded-xl bg-white border border-slate-200/80 px-2 py-1 flex items-center justify-center shrink-0 overflow-hidden">
                                          <img
                                            src={card.imageSrc}
                                            alt={card.title}
                                            className="h-full w-auto max-w-[90px] object-contain"
                                          />
                                        </div>
                                      ) : (
                                        <div
                                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.accent}`}
                                        >
                                          <Icon size={20} />
                                        </div>
                                      )}
                                      <h5 className="text-base font-extrabold text-[#0B331E] tracking-tight">
                                        {card.title}
                                      </h5>
                                    </div>
                                    <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">
                                      {card.desc}
                                    </p>
                                  </div>

                                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                                    <label
                                      htmlFor={`dept-select-${card.key}`}
                                      className="text-[11px] font-bold text-[#134E2E] shrink-0"
                                    >
                                      Departamento:
                                    </label>
                                    <select
                                      id={`dept-select-${card.key}`}
                                      value={currentDept}
                                      onChange={e =>
                                        moveCardToDepartment(
                                          card.key,
                                          e.target.value as DepartmentId
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg border border-[#134E2E]/25 bg-[#F3F8F5] text-xs font-bold text-[#0B331E] focus:outline-none focus:border-[#134E2E] cursor-pointer"
                                    >
                                      {DEPARTMENTS.map(d => (
                                        <option key={d.id} value={d.id}>
                                          {d.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              );
                            }

                            if (card.externalHref) {
                              return (
                                <a
                                  key={card.key}
                                  href={card.externalHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="group bg-white rounded-2xl p-6 border border-[#134E2E]/15 shadow-sm hover:shadow-lg hover:border-[#134E2E]/50 transition-all duration-200 text-left flex flex-col justify-between min-h-[210px] cursor-pointer"
                                >
                                  <div>
                                    <div className="flex items-center justify-between gap-3 mb-4">
                                      {card.imageSrc ? (
                                        <div className="h-12 min-w-12 rounded-xl bg-white border border-slate-200/80 px-1.5 py-1 flex items-center justify-center overflow-hidden group-hover:border-[#FFC72C] transition-colors">
                                          <img
                                            src={card.imageSrc}
                                            alt={card.title}
                                            className="h-full w-auto max-w-[120px] object-contain"
                                          />
                                        </div>
                                      ) : (
                                        <div
                                          className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${card.accent} group-hover:bg-[#FFC72C] group-hover:text-[#0B331E]`}
                                        >
                                          <Icon size={24} />
                                        </div>
                                      )}
                                      <span className="p-2 rounded-full text-[#134E2E]/30 group-hover:text-[#0B331E] group-hover:bg-[#FFC72C]/30 transition-colors">
                                        <ArrowUpRight size={18} />
                                      </span>
                                    </div>
                                    <h5 className="text-lg font-extrabold text-[#0B331E] tracking-tight mb-1.5">
                                      {card.title}
                                    </h5>
                                    <p className="text-xs text-slate-500 leading-relaxed">
                                      {card.desc}
                                    </p>
                                  </div>

                                  <div className="mt-5 pt-3.5 border-t border-[#134E2E]/10 flex items-center justify-between text-xs font-semibold text-slate-700">
                                    <span className="font-mono text-[11px] truncate">{card.meta}</span>
                                    <span className="inline-flex items-center gap-1 text-[#134E2E] font-extrabold group-hover:translate-x-0.5 transition-transform shrink-0">
                                      Abrir <ArrowUpRight size={14} className="text-[#E5B01B]" />
                                    </span>
                                  </div>
                                </a>
                              );
                            }

                            return (
                              <button
                                key={card.key}
                                type="button"
                                onClick={() => onSelectModule(card.key as ModuleKey)}
                                className="group bg-white rounded-2xl p-6 border border-[#134E2E]/15 shadow-sm hover:shadow-lg hover:border-[#134E2E]/50 transition-all duration-200 text-left flex flex-col justify-between min-h-[210px] cursor-pointer"
                              >
                                <div>
                                  <div className="flex items-center justify-between gap-3 mb-4">
                                    {card.imageSrc ? (
                                      <div className="w-12 h-12 rounded-xl bg-white border border-slate-200/80 p-1 flex items-center justify-center shrink-0 overflow-hidden group-hover:border-[#FFC72C] transition-colors">
                                        <img
                                          src={card.imageSrc}
                                          alt={card.title}
                                          className="w-full h-full object-contain"
                                        />
                                      </div>
                                    ) : (
                                      <div
                                        className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${card.accent} group-hover:bg-[#FFC72C] group-hover:text-[#0B331E]`}
                                      >
                                        <Icon size={24} />
                                      </div>
                                    )}
                                    <span className="p-2 rounded-full text-[#134E2E]/30 group-hover:text-[#0B331E] group-hover:bg-[#FFC72C]/30 transition-colors">
                                      <ArrowUpRight size={18} />
                                    </span>
                                  </div>
                                  <h5 className="text-lg font-extrabold text-[#0B331E] tracking-tight mb-1.5">
                                    {card.title}
                                  </h5>
                                  <p className="text-xs text-slate-500 leading-relaxed">
                                    {card.desc}
                                  </p>
                                </div>

                                <div className="mt-5 pt-3.5 border-t border-[#134E2E]/10 flex items-center justify-between text-xs font-semibold text-slate-700">
                                  <span className="tabular-nums truncate">{card.meta}</span>
                                  <span className="inline-flex items-center gap-1 text-[#134E2E] font-extrabold group-hover:translate-x-0.5 transition-transform shrink-0">
                                    Aceder <ArrowRight size={14} className="text-[#E5B01B]" />
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </section>

        <footer className="pt-4 pb-6 text-center text-xs text-[#134E2E]/60 font-medium">
          Controlos de Gestão v4.0 • Plataforma Operacional &amp; Financeira Unificada
        </footer>
      </main>
    </div>
  );
};
