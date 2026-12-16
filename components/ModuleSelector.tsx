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
  | 'external_links';

const DEFAULT_MODULE_ORDER: ModuleKey[] = [
  'positioning',
  'finance',
  'billing',
  'manager_tasks',
  'agenda',
  'cleaning_plan',
  'safety',
  'objectives',
  'external_links',
];

interface ModuleSelectorProps {
  restaurant: AppSettings;
  onSelectModule: (module: ModuleKey, subTab?: string) => void;
  onSaveModuleOrder?: (order: ModuleKey[]) => Promise<void> | void;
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
  onSaveModuleOrder,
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

  const normalizeOrder = (raw?: string[]): ModuleKey[] => {
    const valid = (raw || []).filter((k): k is ModuleKey =>
      DEFAULT_MODULE_ORDER.includes(k as ModuleKey)
    );
    const missing = DEFAULT_MODULE_ORDER.filter(k => !valid.includes(k));
    return [...valid, ...missing];
  };

  const [moduleOrder, setModuleOrder] = useState<ModuleKey[]>(() => {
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
  const [isAdjustingOrder, setIsAdjustingOrder] = useState(false);
  const [draggedKey, setDraggedKey] = useState<ModuleKey | null>(null);
  const [dragOverKey, setDragOverKey] = useState<ModuleKey | null>(null);

  useEffect(() => {
    if (restaurant.moduleOrder && restaurant.moduleOrder.length > 0) {
      setModuleOrder(normalizeOrder(restaurant.moduleOrder));
    }
  }, [restaurant.restaurantId, restaurant.moduleOrder]);

  const applyNewOrder = (nextOrder: ModuleKey[]) => {
    const clean = normalizeOrder(nextOrder);
    setModuleOrder(clean);
    try {
      localStorage.setItem(`app_module_order_${restaurant.restaurantId}`, JSON.stringify(clean));
    } catch {
      // ignore storage error
    }
    void onSaveModuleOrder?.(clean);
  };

  const moveCardByStep = (key: ModuleKey, delta: -1 | 1) => {
    const idx = moduleOrder.indexOf(key);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= moduleOrder.length) return;
    const next = [...moduleOrder];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    applyNewOrder(next);
  };

  const handleDropOnCard = (targetKey: ModuleKey) => {
    if (!draggedKey || draggedKey === targetKey) {
      setDraggedKey(null);
      setDragOverKey(null);
      return;
    }
    const next = [...moduleOrder];
    const fromIdx = next.indexOf(draggedKey);
    const toIdx = next.indexOf(targetKey);
    if (fromIdx < 0 || toIdx < 0) {
      setDraggedKey(null);
      setDragOverKey(null);
      return;
    }
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDraggedKey(null);
    setDragOverKey(null);
    applyNewOrder(next);
  };

  useEffect(() => {
    let active = true;
    const fetchSummary = async () => {
      setLoadingKpis(true);
      try {
        const [cofre, deps, weekly, dels, creds, mOps, chks, portals] = await Promise.all([
          getCofreCounts(restaurant.restaurantId).catch(() => []),
          getDeposits(restaurant.restaurantId).catch(() => []),
          getProsegurWeeklyDeposits(restaurant.restaurantId).catch(() => []),
          getDeliveries(restaurant.restaurantId).catch(() => []),
          getCredits(restaurant.restaurantId).catch(() => []),
          getMonthlyOps(restaurant.restaurantId, currentMonthStr).catch(() => null),
          getManagerChecklists(restaurant.restaurantId).catch(() => []),
          getPortalLinksConfig(restaurant.restaurantId).catch(() => null),
        ]);
        if (!active) return;
        setCofreCounts(cofre || []);
        setDeposits(deps || []);
        setWeeklyProsegur(weekly || []);
        setDeliveries(dels || []);
        setCredits(creds || []);
        setMonthlyOps(mOps);
        setChecklists(chks || []);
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
              Torre de Controlo da Unidade
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B331E] tracking-tight mt-0.5">
              Visão Executiva &amp; Módulos para Menu Principal
            </h2>
          </div>
          {loadingKpis && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#134E2E]/70 font-medium">
              <RefreshCw size={13} className="animate-spin text-[#134E2E]" /> A atualizar indicadores...
            </span>
          )}
        </div>

        {/* Modules Grid */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#134E2E]/70">
              Módulos Operacionais &amp; Financeiros
            </h3>

            <div className="flex items-center gap-2">
              {isAdjustingOrder && (
                <button
                  type="button"
                  onClick={() => applyNewOrder(DEFAULT_MODULE_ORDER)}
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
            <div className="mb-4 px-4 py-2.5 rounded-xl bg-[#FFFBEB] border border-[#FFC72C] text-xs font-semibold text-[#0B331E] flex flex-wrap items-center justify-between gap-2">
              <span>
                Arraste os cartões ou utilize as setas para definir a ordem em que aparecem neste painel.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {(() => {
              const cardDefinitions: Record<
                ModuleKey,
                {
                  key: ModuleKey;
                  title: string;
                  desc: string;
                  icon: any;
                  accent: string;
                  meta: string;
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
                  title: 'Tesouraria, Cofre & Depósitos',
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
                  title: 'Mercadorias, HAVI & Food Cost',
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
                agenda: {
                  key: 'agenda',
                  title: 'Agenda Operacional Digital',
                  desc: 'Calendário partilhado de auditorias, reuniões de gerência, aniversários de equipa, visitas e alertas automáticos.',
                  icon: CalendarDays,
                  accent: 'bg-indigo-50 text-indigo-700',
                  meta:
                    todayEventsCount > 0
                      ? `${todayEventsCount} lembrete(s) ativo(s) hoje`
                      : 'Sem eventos pendentes hoje',
                },
                cleaning_plan: {
                  key: 'cleaning_plan',
                  title: 'Plano de Limpeza & Higiene',
                  desc: 'Mapa semanal de higienização por turno, mapa do zelador, fluxograma de áreas por gerente e registo fotográfico.',
                  icon: Sparkles,
                  accent: 'bg-teal-50 text-teal-700',
                  meta: 'Controlo semanal por área e turno',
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
                external_links: {
                  key: 'external_links',
                  title: 'Links McD e Externos',
                  desc: "Acessos diretos organizados por temas para portais do Grupo Imperial, McDonald's Portugal e plataformas externas.",
                  icon: Globe,
                  accent: 'bg-emerald-50 text-[#134E2E]',
                  meta: portalStats
                    ? `${portalStats.links} portais em ${portalStats.areas} temas`
                    : 'Portais McD, Grupo & Externos',
                },
              };

              return moduleOrder.map((modKey, idx) => {
                const card = cardDefinitions[modKey];
                if (!card) return null;
                const Icon = card.icon;

                if (isAdjustingOrder) {
                  const isDragging = draggedKey === card.key;
                  const isDragOver = dragOverKey === card.key && draggedKey !== card.key;
                  return (
                    <div
                      key={card.key}
                      draggable
                      onDragStart={() => setDraggedKey(card.key)}
                      onDragOver={e => {
                        e.preventDefault();
                        if (dragOverKey !== card.key) setDragOverKey(card.key);
                      }}
                      onDragLeave={() => {
                        if (dragOverKey === card.key) setDragOverKey(null);
                      }}
                      onDrop={e => {
                        e.preventDefault();
                        handleDropOnCard(card.key);
                      }}
                      onDragEnd={() => {
                        setDraggedKey(null);
                        setDragOverKey(null);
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
                        <div className="flex items-center justify-between gap-2 mb-4">
                          <div className="flex items-center gap-2.5">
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
                              disabled={idx === moduleOrder.length - 1}
                              onClick={() => moveCardByStep(card.key, 1)}
                              title="Mover para a frente"
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-[#0B331E] hover:bg-[#F3F8F5] disabled:opacity-30 cursor-pointer"
                            >
                              <ChevronRight size={16} />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 mb-2">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.accent}`}
                          >
                            <Icon size={20} />
                          </div>
                          <h4 className="text-base font-extrabold text-[#0B331E] tracking-tight">
                            {card.title}
                          </h4>
                        </div>
                        <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">
                          {card.desc}
                        </p>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] font-bold text-[#134E2E]">
                        Arraste ou use as setas para reposicionar
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => onSelectModule(card.key)}
                    className="group bg-white rounded-2xl p-6 border border-[#134E2E]/15 shadow-sm hover:shadow-lg hover:border-[#134E2E]/50 transition-all duration-200 text-left flex flex-col justify-between min-h-[210px] cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3 mb-4">
                        <div
                          className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${card.accent} group-hover:bg-[#FFC72C] group-hover:text-[#0B331E]`}
                        >
                          <Icon size={24} />
                        </div>
                        <span className="p-2 rounded-full text-[#134E2E]/30 group-hover:text-[#0B331E] group-hover:bg-[#FFC72C]/30 transition-colors">
                          <ArrowUpRight size={18} />
                        </span>
                      </div>
                      <h4 className="text-lg font-extrabold text-[#0B331E] tracking-tight mb-1.5">
                        {card.title}
                      </h4>
                      <p className="text-xs text-slate-500 leading-relaxed">{card.desc}</p>
                    </div>

                    <div className="mt-5 pt-3.5 border-t border-[#134E2E]/10 flex items-center justify-between text-xs font-semibold text-slate-700">
                      <span className="tabular-nums truncate">{card.meta}</span>
                      <span className="inline-flex items-center gap-1 text-[#134E2E] font-extrabold group-hover:translate-x-0.5 transition-transform shrink-0">
                        Aceder <ArrowRight size={14} className="text-[#E5B01B]" />
                      </span>
                    </div>
                  </button>
                );
              });
            })()}
          </div>
        </section>

        <footer className="pt-4 pb-6 text-center text-xs text-[#134E2E]/60 font-medium">
          Controlos de Gestão v4.0 • Plataforma Operacional &amp; Financeira Unificada
        </footer>
      </main>
    </div>
  );
};
