import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Boxes,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  ClipboardPaste,
  Edit3,
  Gift,
  History,
  Loader2,
  Package,
  PackageCheck,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Undo2,
  Upload,
  Warehouse,
  X,
} from 'lucide-react';
import {
  Employee,
  HappyMealAudit,
  HappyMealAuditItem,
  HappyMealCalendarEntry,
  HappyMealCategory,
  HappyMealCollection,
  HappyMealMovement,
  HappyMealMovementType,
  HappyMealStatus,
} from '../types';
import {
  deleteHappyMealCalendarEntry,
  deleteHappyMealCollection,
  getHappyMealAudits,
  getHappyMealCalendarEntries,
  getHappyMealCollections,
  getHappyMealMovements,
  revertHappyMealLastMovement,
  saveHappyMealAuditAndReconcile,
  saveHappyMealCalendarEntriesBatch,
  saveHappyMealCalendarEntry,
  saveHappyMealCollection,
  saveHappyMealCollectionsBatch,
  saveHappyMealMovementBatch,
} from '../services/firebaseService';
import {
  ParsedCalendarDraft,
  parseHappyMealCalendarText,
  parseHaviHappyMealCalendarPdf,
} from '../utils/happyMealCalendarParser';
import { sortEmployeesByHierarchy } from '../utils/employeeSort';

interface HappyMealControlProps {
  restaurantId: string;
  restaurantName?: string;
  employees: Employee[];
  activeSubTab: string;
  onTabChange: (tab: string) => void;
}

type QuickActionType =
  | 'rececao'
  | 'transferencia_loja'
  | 'devolucao_arrecadacao'
  | 'venda_saida';

const todayISO = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const addDaysISO = (baseISO: string, days: number): string => {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
};

const formatDatePT = (isoDate: string): string => {
  if (!isoDate) return '—';
  const part = isoDate.slice(0, 10);
  const [y, m, d] = part.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
};

const formatDateTimePT = (isoTs: string): string => {
  if (!isoTs) return '—';
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return isoTs;
  return d.toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatDateTimeAtPT = (isoTs: string): string => {
  if (!isoTs) return '—';
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return isoTs;
  const datePart = d.toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('pt-PT', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} às ${timePart}`;
};

const daysUntilEnd = (endDate: string): number | null => {
  if (!endDate) return null;
  const today = todayISO();
  const [y1, m1, d1] = today.split('-').map(Number);
  const [y2, m2, d2] = endDate.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86400000);
};

const formatBoxesLabel = (units: number, unitsPerBox: number): string => {
  if (!unitsPerBox || unitsPerBox <= 0) return '0 cx';
  const boxes = units / unitsPerBox;
  if (Math.abs(boxes - Math.round(boxes)) < 0.01) {
    return `${Math.round(boxes)} cx`;
  }
  return `${boxes.toFixed(1)} cx`;
};

const STATUS_META: Record<
  HappyMealStatus,
  { label: string; badge: string }
> = {
  ativa: {
    label: 'Ativa',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  proxima: {
    label: 'Próxima',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  terminada: {
    label: 'Terminada',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

const CATEGORY_META: Record<
  HappyMealCategory,
  { label: string; icon: React.ComponentType<{ size?: number; className?: string }> }
> = {
  brinquedo: { label: 'Brinquedo', icon: Gift },
  livro: { label: 'Livro', icon: BookOpen },
  outro: { label: 'Outro', icon: Package },
};

const MOVEMENT_META: Record<
  HappyMealMovementType,
  { label: string; badge: string; prefix: string }
> = {
  rececao: {
    label: 'Receção de Encomenda',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    prefix: '+',
  },
  transferencia_loja: {
    label: 'Arrecadação → Loja',
    badge: 'bg-amber-50 text-amber-900 border-[#FFC72C]',
    prefix: '→',
  },
  devolucao_arrecadacao: {
    label: 'Devolução à Arrecadação',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
    prefix: '↩',
  },
  venda_saida: {
    label: 'Venda / Saída Loja',
    badge: 'bg-purple-50 text-purple-800 border-purple-200',
    prefix: '-',
  },
  ajuste_inventario: {
    label: 'Ajuste de Inventário',
    badge: 'bg-slate-100 text-slate-800 border-slate-300',
    prefix: '±',
  },
};

const createId = (prefix: string): string =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const HappyMealControl: React.FC<HappyMealControlProps> = ({
  restaurantId,
  restaurantName,
  employees,
  activeSubTab,
  onTabChange,
}) => {
  const activeManagers = useMemo(
    () =>
      sortEmployeesByHierarchy(
        employees.filter(
          e => e.isActive !== false && !e.isDraft && e.name?.trim() && e.role === 'GERENTE'
        )
      ),
    [employees]
  );

  const [collections, setCollections] = useState<HappyMealCollection[]>([]);
  const [movements, setMovements] = useState<HappyMealMovement[]>([]);
  const [audits, setAudits] = useState<HappyMealAudit[]>([]);
  const [calendarEntries, setCalendarEntries] = useState<HappyMealCalendarEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPrintPrompt, setShowPrintPrompt] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Tab 1: Overview state
  const [statusFilter, setStatusFilter] = useState<'todas' | HappyMealStatus>('todas');
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<HappyMealCollection | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<HappyMealCategory>('brinquedo');
  const [formStartDate, setFormStartDate] = useState(todayISO());
  const [formEndDate, setFormEndDate] = useState(addDaysISO(todayISO(), 28));
  const [formStatus, setFormStatus] = useState<HappyMealStatus>('ativa');
  const [formUnitsPerBox, setFormUnitsPerBox] = useState('150');
  const [formInitialStockArr, setFormInitialStockArr] = useState('0');
  const [formInitialResponsible, setFormInitialResponsible] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [confirmDeleteCollectionId, setConfirmDeleteCollectionId] = useState<string | null>(null);

  // End Campaign modal state
  const [closingCollection, setClosingCollection] = useState<HappyMealCollection | null>(null);
  const [closingLeftoverLoja, setClosingLeftoverLoja] = useState('0');
  const [closingResponsible, setClosingResponsible] = useState('');

  // Tab 2: Quick Movements state
  const [movAction, setMovAction] = useState<QuickActionType>('transferencia_loja');
  const [movCollectionId, setMovCollectionId] = useState('');
  const [movInputMode, setMovInputMode] = useState<'unidades' | 'caixas'>('caixas');
  const [movRawQty, setMovRawQty] = useState('1');
  const [movEmployee, setMovEmployee] = useState('');
  const [movNote, setMovNote] = useState('');

  // Tab 3: Inventory Audit state
  const [showZeroTerminatedInAudit, setShowZeroTerminatedInAudit] = useState(false);
  const [auditCounts, setAuditCounts] = useState<
    Record<string, { arrecadacao: string; loja: string }>
  >({});
  const [auditResponsible, setAuditResponsible] = useState('');
  const [auditNotes, setAuditNotes] = useState('');

  // Tab 4: History state
  const [histCollectionFilter, setHistCollectionFilter] = useState('todas');
  const [histTypeFilter, setHistTypeFilter] = useState<'todos' | HappyMealMovementType>('todos');
  const [histEmployeeFilter, setHistEmployeeFilter] = useState('todos');
  const [confirmRevertLast, setConfirmRevertLast] = useState(false);

  // Tab 5: Calendar & Orders state
  const currentYear = new Date().getFullYear();
  const [selectedCalendarYear, setSelectedCalendarYear] = useState<number>(currentYear);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const savedCalendarSnapshotRef = useRef<Record<string, string>>({});
  const [parsingPdf, setParsingPdf] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importDrafts, setImportDrafts] = useState<ParsedCalendarDraft[]>([]);
  const [importTargetYear, setImportTargetYear] = useState<number>(currentYear);
  const [pasteModeOpen, setPasteModeOpen] = useState(false);
  const [pasteRawText, setPasteRawText] = useState('');
  const [manualCalModalOpen, setManualCalModalOpen] = useState(false);
  const [manualToyName, setManualToyName] = useState('');
  const [manualBookName, setManualBookName] = useState('TBC');
  const [manualStartDate, setManualStartDate] = useState(todayISO());
  const [manualEndDate, setManualEndDate] = useState(addDaysISO(todayISO(), 27));
  const [manualWeeks, setManualWeeks] = useState('4');
  const [manualOrderedToys, setManualOrderedToys] = useState('0');
  const [manualOrderedBooks, setManualOrderedBooks] = useState('0');
  const [confirmDeleteCalId, setConfirmDeleteCalId] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
  };

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(timer);
  }, [feedback]);

  // Load restaurant data
  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      setLoading(true);
      try {
        const [cols, movs, auds, calEntries] = await Promise.all([
          getHappyMealCollections(restaurantId),
          getHappyMealMovements(restaurantId),
          getHappyMealAudits(restaurantId),
          getHappyMealCalendarEntries(restaurantId),
        ]);
        if (!active) return;
        setCollections(cols);
        setMovements(movs);
        setAudits(auds);
        setCalendarEntries(calEntries);
        const snap: Record<string, string> = {};
        calEntries.forEach(e => {
          snap[e.id] = JSON.stringify(e);
        });
        savedCalendarSnapshotRef.current = snap;
      } catch (err) {
        console.error('Erro ao carregar Controlo Happy Meal:', err);
        if (active) showToast('error', 'Não foi possível carregar os dados do módulo.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAll();
    return () => {
      active = false;
    };
  }, [restaurantId]);

  // Default selected collection & employee when data arrives
  useEffect(() => {
    if (!movCollectionId && collections.length > 0) {
      const preferred = collections.find(c => c.status === 'ativa') || collections[0];
      setMovCollectionId(preferred.id);
    }
  }, [collections, movCollectionId]);

  useEffect(() => {
    if (activeManagers.length > 0) {
      const validNames = new Set(activeManagers.map(m => m.name));
      setMovEmployee(prev => (prev && validNames.has(prev) ? prev : activeManagers[0].name));
      setAuditResponsible(prev => (prev && validNames.has(prev) ? prev : activeManagers[0].name));
      setFormInitialResponsible(prev =>
        prev && validNames.has(prev) ? prev : activeManagers[0].name
      );
      setClosingResponsible(prev => (prev && validNames.has(prev) ? prev : activeManagers[0].name));
    } else {
      setMovEmployee('');
      setAuditResponsible('');
      setFormInitialResponsible('');
      setClosingResponsible('');
    }
  }, [activeManagers]);

  // Seed/refresh audit inputs when entering inventory tab or when collections change
  const auditCollections = useMemo(
    () =>
      collections.filter(
        c =>
          showZeroTerminatedInAudit ||
          c.status === 'ativa' ||
          c.stockArrecadacao > 0 ||
          c.stockLoja > 0
      ),
    [collections, showZeroTerminatedInAudit]
  );

  useEffect(() => {
    setAuditCounts(prev => {
      const next: Record<string, { arrecadacao: string; loja: string }> = {};
      auditCollections.forEach(c => {
        next[c.id] = prev[c.id] || {
          arrecadacao: String(c.stockArrecadacao),
          loja: String(c.stockLoja),
        };
      });
      return next;
    });
  }, [auditCollections]);

  // KPIs
  const kpis = useMemo(() => {
    const totalArrecadacao = collections.reduce((acc, c) => acc + (c.stockArrecadacao || 0), 0);
    const totalLoja = collections.reduce((acc, c) => acc + (c.stockLoja || 0), 0);
    const activeCols = collections.filter(c => c.status === 'ativa');
    const expiringSoon = activeCols.filter(c => {
      const d = daysUntilEnd(c.endDate);
      return d !== null && d < 3;
    });
    return {
      totalArrecadacao,
      totalLoja,
      totalRestaurante: totalArrecadacao + totalLoja,
      activeCount: activeCols.length,
      activeNames: activeCols.map(c => c.name),
      expiringSoon,
    };
  }, [collections]);

  const filteredCollections = useMemo(() => {
    if (statusFilter === 'todas') return collections;
    return collections.filter(c => c.status === statusFilter);
  }, [collections, statusFilter]);

  const openNewCollectionModal = () => {
    const start = todayISO();
    setEditingCollection(null);
    setFormName('');
    setFormCategory('brinquedo');
    setFormStartDate(start);
    setFormEndDate(addDaysISO(start, 28));
    setFormStatus('ativa');
    setFormUnitsPerBox('150');
    setFormInitialStockArr('0');
    setFormInitialResponsible(activeManagers[0]?.name || '');
    setFormNotes('');
    setCollectionModalOpen(true);
  };

  const openEditCollectionModal = (col: HappyMealCollection) => {
    setEditingCollection(col);
    setFormName(col.name);
    setFormCategory(col.category);
    setFormStartDate(col.startDate);
    setFormEndDate(col.endDate);
    setFormStatus(col.status);
    setFormUnitsPerBox(String(col.unitsPerBox || 150));
    setFormInitialStockArr(String(col.stockArrecadacao));
    setFormNotes(col.notes || '');
    setCollectionModalOpen(true);
  };

  const handleSaveCollectionForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formName.trim();
    const unitsPerBox = Math.max(1, Math.round(Number(formUnitsPerBox) || 0));
    if (!trimmedName) {
      showToast('error', 'Indique o nome da coleção.');
      return;
    }
    if (!formStartDate || !formEndDate) {
      showToast('error', 'Indique as datas de início e fim.');
      return;
    }

    const initialUnits = editingCollection
      ? 0
      : Math.max(0, Math.round(Number(formInitialStockArr) || 0));
    if (!editingCollection && initialUnits > 0 && !formInitialResponsible.trim()) {
      showToast(
        'error',
        'Selecione o gerente responsável pela receção inicial.'
      );
      return;
    }

    setSaving(true);
    const nowIso = new Date().toISOString();
    try {
      if (editingCollection) {
        const updated: HappyMealCollection = {
          ...editingCollection,
          name: trimmedName,
          category: formCategory,
          startDate: formStartDate,
          endDate: formEndDate,
          status: formStatus,
          unitsPerBox,
          notes: formNotes.trim() || undefined,
          updatedAt: nowIso,
        };
        await saveHappyMealCollection(restaurantId, updated);
        setCollections(prev =>
          prev
            .map(c => (c.id === updated.id ? updated : c))
            .sort((a, b) => b.startDate.localeCompare(a.startDate))
        );
        setCollectionModalOpen(false);
        showToast('success', `Coleção "${updated.name}" atualizada.`);
      } else {
        const newCol: HappyMealCollection = {
          id: createId('hmcol'),
          name: trimmedName,
          category: formCategory,
          startDate: formStartDate,
          endDate: formEndDate,
          status: formStatus,
          unitsPerBox,
          stockArrecadacao: initialUnits,
          stockLoja: 0,
          notes: formNotes.trim() || undefined,
          updatedAt: nowIso,
        };

        if (initialUnits > 0) {
          const initMov: HappyMealMovement = {
            id: createId('hmmov'),
            collectionId: newCol.id,
            collectionName: newCol.name,
            type: 'rececao',
            quantity: initialUnits,
            zone: 'arrecadacao',
            employeeName: formInitialResponsible.trim(),
            date: nowIso,
            note: 'Stock inicial no registo da coleção',
            stockSnapshotAfter: { arrecadacao: initialUnits, loja: 0 },
            previousStock: { arrecadacao: 0, loja: 0 },
          };
          await saveHappyMealMovementBatch(restaurantId, newCol, [initMov]);
          setMovements(prev => [initMov, ...prev]);
        } else {
          await saveHappyMealCollection(restaurantId, newCol);
        }

        setCollections(prev =>
          [newCol, ...prev].sort((a, b) => b.startDate.localeCompare(a.startDate))
        );
        setMovCollectionId(newCol.id);
        setCollectionModalOpen(false);
        showToast('success', `Coleção "${newCol.name}" criada com sucesso.`);
        if (initialUnits > 0) {
          setShowPrintPrompt(true);
        }
      }
    } catch (err) {
      console.error('Erro ao guardar coleção:', err);
      showToast('error', 'Não foi possível guardar a coleção.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCollection = async (collectionId: string) => {
    setSaving(true);
    try {
      await deleteHappyMealCollection(restaurantId, collectionId);
      setCollections(prev => prev.filter(c => c.id !== collectionId));
      setConfirmDeleteCollectionId(null);
      showToast('success', 'Coleção removida.');
    } catch (err) {
      console.error('Erro ao remover coleção:', err);
      showToast('error', 'Não foi possível eliminar a coleção.');
    } finally {
      setSaving(false);
    }
  };

  const jumpToQuickMovement = (collectionId: string, action: QuickActionType) => {
    setMovCollectionId(collectionId);
    setMovAction(action);
    setMovInputMode('caixas');
    setMovRawQty('1');
    setMovNote('');
    onTabChange('hm_movements');
  };

  const openCloseCampaignModal = (col: HappyMealCollection) => {
    setClosingCollection(col);
    setClosingLeftoverLoja('0');
    setClosingResponsible(activeManagers[0]?.name || '');
  };

  const handleConfirmCloseCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingCollection) return;

    const leftover = Math.max(0, Math.round(Number(closingLeftoverLoja) || 0));
    if (leftover > closingCollection.stockLoja) {
      showToast(
        'error',
        `O valor devolvido (${leftover} un) não pode exceder o stock atual em Loja (${closingCollection.stockLoja} un).`
      );
      return;
    }

    if (!closingResponsible.trim()) {
      showToast('error', 'Selecione o gerente responsável pelo fecho da campanha.');
      return;
    }

    const responsible = closingResponsible.trim();
    const soldUnits = Math.max(0, closingCollection.stockLoja - leftover);
    const now = Date.now();
    const prevStock = {
      arrecadacao: closingCollection.stockArrecadacao,
      loja: closingCollection.stockLoja,
    };

    const newMovements: HappyMealMovement[] = [];
    let runningArr = prevStock.arrecadacao;
    let runningLoja = prevStock.loja;

    if (soldUnits > 0) {
      const nextLoja = runningLoja - soldUnits;
      newMovements.push({
        id: createId('hmmov'),
        collectionId: closingCollection.id,
        collectionName: closingCollection.name,
        type: 'venda_saida',
        quantity: soldUnits,
        zone: 'loja',
        employeeName: responsible,
        date: new Date(now).toISOString(),
        note: 'Fecho de campanha — consumo/vendas finais em Loja',
        stockSnapshotAfter: { arrecadacao: runningArr, loja: nextLoja },
        previousStock: { arrecadacao: runningArr, loja: runningLoja },
      });
      runningLoja = nextLoja;
    }

    if (leftover > 0) {
      const nextArr = runningArr + leftover;
      const nextLoja = runningLoja - leftover;
      newMovements.push({
        id: createId('hmmov'),
        collectionId: closingCollection.id,
        collectionName: closingCollection.name,
        type: 'devolucao_arrecadacao',
        quantity: leftover,
        zone: 'ambas',
        employeeName: responsible,
        date: new Date(now + 10).toISOString(),
        note: 'Fecho de campanha — sobra da Loja devolvida à Arrecadação',
        stockSnapshotAfter: { arrecadacao: nextArr, loja: nextLoja },
        previousStock: { arrecadacao: runningArr, loja: runningLoja },
      });
      runningArr = nextArr;
      runningLoja = nextLoja;
    }

    const updatedCol: HappyMealCollection = {
      ...closingCollection,
      status: 'terminada',
      stockArrecadacao: runningArr,
      stockLoja: runningLoja,
      updatedAt: new Date(now + 20).toISOString(),
    };

    setSaving(true);
    try {
      await saveHappyMealMovementBatch(restaurantId, updatedCol, newMovements);
      setCollections(prev => prev.map(c => (c.id === updatedCol.id ? updatedCol : c)));
      if (newMovements.length > 0) {
        setMovements(prev =>
          [...newMovements, ...prev].sort((a, b) => b.date.localeCompare(a.date))
        );
      }
      setClosingCollection(null);
      showToast(
        'success',
        `Campanha "${updatedCol.name}" encerrada (${soldUnits} un vendidas · ${leftover} un devolvidas à Arrecadação).`
      );
      if (leftover > 0) {
        setShowPrintPrompt(true);
      }
    } catch (err) {
      console.error('Erro ao encerrar campanha:', err);
      showToast('error', 'Não foi possível encerrar a campanha.');
    } finally {
      setSaving(false);
    }
  };

  // Tab 2 helpers
  const selectedMovCollection = useMemo(
    () => collections.find(c => c.id === movCollectionId) || null,
    [collections, movCollectionId]
  );

  const computedMovUnits = useMemo(() => {
    const raw = Number(movRawQty);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    if (movInputMode === 'caixas') {
      const upb = selectedMovCollection?.unitsPerBox || 150;
      return Math.round(raw * upb);
    }
    return Math.round(raw);
  }, [movRawQty, movInputMode, selectedMovCollection]);

  const handleSubmitQuickMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMovCollection) {
      showToast('error', 'Selecione uma coleção primeiro.');
      return;
    }
    if (computedMovUnits <= 0) {
      showToast('error', 'Introduza uma quantidade válida superior a zero.');
      return;
    }
    if (!movEmployee.trim()) {
      showToast('error', 'Selecione o gerente responsável pelo movimento.');
      return;
    }

    const prevArr = selectedMovCollection.stockArrecadacao;
    const prevLoja = selectedMovCollection.stockLoja;
    let nextArr = prevArr;
    let nextLoja = prevLoja;
    let zone: HappyMealMovement['zone'] = 'ambas';

    if (movAction === 'rececao') {
      nextArr = prevArr + computedMovUnits;
      zone = 'arrecadacao';
    } else if (movAction === 'transferencia_loja') {
      if (computedMovUnits > prevArr) {
        showToast(
          'error',
          `Stock insuficiente na Arrecadação (${prevArr} un disponíveis para ${computedMovUnits} un pedidas).`
        );
        return;
      }
      nextArr = prevArr - computedMovUnits;
      nextLoja = prevLoja + computedMovUnits;
      zone = 'ambas';
    } else if (movAction === 'devolucao_arrecadacao') {
      if (computedMovUnits > prevLoja) {
        showToast(
          'error',
          `Stock insuficiente na Loja (${prevLoja} un disponíveis para devolução).`
        );
        return;
      }
      nextLoja = prevLoja - computedMovUnits;
      nextArr = prevArr + computedMovUnits;
      zone = 'ambas';
    } else if (movAction === 'venda_saida') {
      if (computedMovUnits > prevLoja) {
        showToast(
          'error',
          `Stock insuficiente na Loja (${prevLoja} un disponíveis para registar saída).`
        );
        return;
      }
      nextLoja = prevLoja - computedMovUnits;
      zone = 'loja';
    }

    const nowIso = new Date().toISOString();
    const updatedCollection: HappyMealCollection = {
      ...selectedMovCollection,
      stockArrecadacao: nextArr,
      stockLoja: nextLoja,
      updatedAt: nowIso,
    };

    const newMovement: HappyMealMovement = {
      id: createId('hmmov'),
      collectionId: selectedMovCollection.id,
      collectionName: selectedMovCollection.name,
      type: movAction,
      quantity: computedMovUnits,
      boxes: movInputMode === 'caixas' ? Number(movRawQty) : undefined,
      zone,
      employeeName: movEmployee.trim(),
      date: nowIso,
      note: movNote.trim() || undefined,
      stockSnapshotAfter: { arrecadacao: nextArr, loja: nextLoja },
      previousStock: { arrecadacao: prevArr, loja: prevLoja },
    };

    setSaving(true);
    try {
      await saveHappyMealMovementBatch(restaurantId, updatedCollection, [newMovement]);
      setCollections(prev => prev.map(c => (c.id === updatedCollection.id ? updatedCollection : c)));
      setMovements(prev => [newMovement, ...prev]);
      setAuditCounts(prev => ({
        ...prev,
        [updatedCollection.id]: {
          arrecadacao: String(updatedCollection.stockArrecadacao),
          loja: String(updatedCollection.stockLoja),
        },
      }));
      setMovNote('');
      showToast(
        'success',
        `${MOVEMENT_META[movAction].label}: ${computedMovUnits} un registadas em "${updatedCollection.name}".`
      );
      if (
        movAction === 'rececao' ||
        movAction === 'transferencia_loja' ||
        movAction === 'devolucao_arrecadacao'
      ) {
        setShowPrintPrompt(true);
      }
    } catch (err) {
      console.error('Erro ao registar movimento:', err);
      showToast('error', 'Não foi possível guardar o movimento.');
    } finally {
      setSaving(false);
    }
  };

  // Tab 3: Validate & Reconcile Inventory Audit
  const auditPreviewSummary = useMemo(() => {
    let totalDiff = 0;
    let itemsWithDiff = 0;
    auditCollections.forEach(c => {
      const entry = auditCounts[c.id];
      const countedArr = Math.max(0, Math.round(Number(entry?.arrecadacao ?? c.stockArrecadacao) || 0));
      const countedLoja = Math.max(0, Math.round(Number(entry?.loja ?? c.stockLoja) || 0));
      const dArr = countedArr - c.stockArrecadacao;
      const dLoja = countedLoja - c.stockLoja;
      if (dArr !== 0 || dLoja !== 0) itemsWithDiff += 1;
      totalDiff += dArr + dLoja;
    });
    return { totalDiff, itemsWithDiff };
  }, [auditCollections, auditCounts]);

  const handleValidateAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (auditCollections.length === 0) {
      showToast('error', 'Não existem coleções para auditar.');
      return;
    }
    if (!auditResponsible.trim()) {
      showToast('error', 'Selecione o gerente responsável pela contagem física.');
      return;
    }

    const nowBase = Date.now();
    const auditItems: HappyMealAuditItem[] = [];
    const updatedCols: HappyMealCollection[] = [];
    const adjMovements: HappyMealMovement[] = [];
    let totalVariance = 0;

    auditCollections.forEach((col, idx) => {
      const entry = auditCounts[col.id];
      const countedArr = Math.max(
        0,
        Math.round(Number(entry?.arrecadacao ?? col.stockArrecadacao) || 0)
      );
      const countedLoja = Math.max(0, Math.round(Number(entry?.loja ?? col.stockLoja) || 0));
      const diffArr = countedArr - col.stockArrecadacao;
      const diffLoja = countedLoja - col.stockLoja;

      auditItems.push({
        collectionId: col.id,
        collectionName: col.name,
        theoreticalArrecadacao: col.stockArrecadacao,
        countedArrecadacao: countedArr,
        theoreticalLoja: col.stockLoja,
        countedLoja: countedLoja,
        diffArrecadacao: diffArr,
        diffLoja: diffLoja,
      });

      totalVariance += diffArr + diffLoja;

      if (diffArr !== 0 || diffLoja !== 0) {
        const ts = new Date(nowBase + idx * 10).toISOString();
        const updatedCol: HappyMealCollection = {
          ...col,
          stockArrecadacao: countedArr,
          stockLoja: countedLoja,
          updatedAt: ts,
        };
        updatedCols.push(updatedCol);

        const parts: string[] = [];
        if (diffArr !== 0) parts.push(`Arr: ${diffArr > 0 ? `+${diffArr}` : diffArr}`);
        if (diffLoja !== 0) parts.push(`Loja: ${diffLoja > 0 ? `+${diffLoja}` : diffLoja}`);
        const zone: HappyMealMovement['zone'] =
          diffArr !== 0 && diffLoja !== 0
            ? 'ambas'
            : diffArr !== 0
            ? 'arrecadacao'
            : 'loja';

        adjMovements.push({
          id: createId('hmmov'),
          collectionId: col.id,
          collectionName: col.name,
          type: 'ajuste_inventario',
          quantity: Math.abs(diffArr) + Math.abs(diffLoja),
          zone,
          employeeName: auditResponsible.trim(),
          date: ts,
          note: `Reconciliação inventário (${parts.join(' · ')})${
            auditNotes.trim() ? ` — ${auditNotes.trim()}` : ''
          }`,
          stockSnapshotAfter: { arrecadacao: countedArr, loja: countedLoja },
          previousStock: {
            arrecadacao: col.stockArrecadacao,
            loja: col.stockLoja,
          },
        });
      }
    });

    const newAudit: HappyMealAudit = {
      id: createId('hmaud'),
      date: new Date(nowBase + 500).toISOString(),
      auditorName: auditResponsible.trim(),
      items: auditItems,
      totalVariance,
      notes: auditNotes.trim() || undefined,
    };

    setSaving(true);
    try {
      await saveHappyMealAuditAndReconcile(restaurantId, newAudit, updatedCols, adjMovements);
      if (updatedCols.length > 0) {
        const updatedMap = new Map(updatedCols.map(c => [c.id, c]));
        setCollections(prev => prev.map(c => updatedMap.get(c.id) || c));
      }
      if (adjMovements.length > 0) {
        setMovements(prev =>
          [...adjMovements, ...prev].sort((a, b) => b.date.localeCompare(a.date))
        );
      }
      setAudits(prev => [newAudit, ...prev]);
      setAuditNotes('');
      showToast(
        'success',
        updatedCols.length > 0
          ? `Inventário reconciliado (${updatedCols.length} coleção(ões) ajustada(s)).`
          : 'Inventário validado sem desvios.'
      );
      const hasArrecadacaoAdjustment = adjMovements.some(
        m => m.zone === 'arrecadacao' || m.zone === 'ambas'
      );
      if (hasArrecadacaoAdjustment) {
        setShowPrintPrompt(true);
      }
    } catch (err) {
      console.error('Erro ao validar inventário:', err);
      showToast('error', 'Não foi possível validar o inventário.');
    } finally {
      setSaving(false);
    }
  };

  // Tab 5: History filtering & revert last movement
  const filteredMovements = useMemo(() => {
    return movements.filter(m => {
      if (histCollectionFilter !== 'todas' && m.collectionId !== histCollectionFilter) return false;
      if (histTypeFilter !== 'todos' && m.type !== histTypeFilter) return false;
      if (histEmployeeFilter !== 'todos' && m.employeeName !== histEmployeeFilter) return false;
      return true;
    });
  }, [movements, histCollectionFilter, histTypeFilter, histEmployeeFilter]);

  const latestMovement = movements[0] || null;

  const handleRevertLatestMovement = async () => {
    if (!latestMovement) return;
    const targetCol = collections.find(c => c.id === latestMovement.collectionId) || null;
    let restoredCol: HappyMealCollection | null = null;

    if (targetCol) {
      let nextArr = targetCol.stockArrecadacao;
      let nextLoja = targetCol.stockLoja;

      if (latestMovement.previousStock) {
        nextArr = latestMovement.previousStock.arrecadacao;
        nextLoja = latestMovement.previousStock.loja;
      } else {
        // Fallback inverse computation if previousStock was not saved
        if (latestMovement.type === 'rececao') {
          nextArr = Math.max(0, targetCol.stockArrecadacao - latestMovement.quantity);
        } else if (latestMovement.type === 'transferencia_loja') {
          nextArr = targetCol.stockArrecadacao + latestMovement.quantity;
          nextLoja = Math.max(0, targetCol.stockLoja - latestMovement.quantity);
        } else if (latestMovement.type === 'devolucao_arrecadacao') {
          nextArr = Math.max(0, targetCol.stockArrecadacao - latestMovement.quantity);
          nextLoja = targetCol.stockLoja + latestMovement.quantity;
        } else if (latestMovement.type === 'venda_saida') {
          nextLoja = targetCol.stockLoja + latestMovement.quantity;
        }
      }

      restoredCol = {
        ...targetCol,
        stockArrecadacao: nextArr,
        stockLoja: nextLoja,
        updatedAt: new Date().toISOString(),
      };
    }

    setSaving(true);
    try {
      await revertHappyMealLastMovement(restaurantId, latestMovement.id, restoredCol);
      if (restoredCol) {
        setCollections(prev => prev.map(c => (c.id === restoredCol!.id ? restoredCol! : c)));
        setAuditCounts(prev => ({
          ...prev,
          [restoredCol!.id]: {
            arrecadacao: String(restoredCol!.stockArrecadacao),
            loja: String(restoredCol!.stockLoja),
          },
        }));
      }
      setMovements(prev => prev.filter(m => m.id !== latestMovement.id));
      setConfirmRevertLast(false);
      showToast('success', 'Último movimento anulado e stock reposto.');
    } catch (err) {
      console.error('Erro ao anular último movimento:', err);
      showToast('error', 'Não foi possível anular o último movimento.');
    } finally {
      setSaving(false);
    }
  };

  // Compute latest movement that modified Arrecadação stock for the print stamp
  const lastArrecadacaoMovement = useMemo(() => {
    return (
      movements.find(m => {
        if (
          m.type === 'rececao' ||
          m.type === 'transferencia_loja' ||
          m.type === 'devolucao_arrecadacao'
        ) {
          return true;
        }
        if (m.type === 'ajuste_inventario') {
          if (m.previousStock) {
            return m.stockSnapshotAfter.arrecadacao !== m.previousStock.arrecadacao;
          }
          return m.zone === 'arrecadacao' || m.zone === 'ambas';
        }
        return false;
      }) || null
    );
  }, [movements]);

  const lastArrecadacaoSummary = useMemo(() => {
    if (!lastArrecadacaoMovement) return 'Sem alterações registadas na arrecadação';
    const m = lastArrecadacaoMovement;
    if (m.type === 'rececao') {
      return `Receção de Encomenda: +${m.quantity} un · ${m.collectionName}`;
    }
    if (m.type === 'transferencia_loja') {
      return `Levar para a Loja: -${m.quantity} un · ${m.collectionName}`;
    }
    if (m.type === 'devolucao_arrecadacao') {
      return `Devolução à Arrecadação: +${m.quantity} un · ${m.collectionName}`;
    }
    if (m.previousStock) {
      const delta = m.stockSnapshotAfter.arrecadacao - m.previousStock.arrecadacao;
      const signed = delta > 0 ? `+${delta}` : String(delta);
      return `Ajuste de Inventário: ${signed} un · ${m.collectionName}`;
    }
    return `Ajuste de Inventário · ${m.collectionName}`;
  }, [lastArrecadacaoMovement]);

  const printableCollections = useMemo(() => {
    const statusPriority: Record<HappyMealStatus, number> = {
      ativa: 0,
      proxima: 1,
      terminada: 2,
    };
    return collections
      .filter(c => c.stockArrecadacao > 0 || c.status === 'ativa')
      .sort((a, b) => {
        const pDiff = statusPriority[a.status] - statusPriority[b.status];
        if (pDiff !== 0) return pDiff;
        return (b.stockArrecadacao || 0) - (a.stockArrecadacao || 0);
      });
  }, [collections]);

  const printableTotalArrecadacao = useMemo(
    () => printableCollections.reduce((sum, c) => sum + (c.stockArrecadacao || 0), 0),
    [printableCollections]
  );

  const handleTriggerPrint = () => {
    setShowPrintPrompt(false);
    window.print();
  };

  // =========================================================================
  // TAB 1: CALENDÁRIO & ENCOMENDAS HELPERS
  // =========================================================================
  const availableCalendarYears = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear + 1, 2026, 2027]);
    calendarEntries.forEach(e => {
      if (e.year) years.add(e.year);
    });
    return Array.from(years).sort((a, b) => a - b);
  }, [calendarEntries, currentYear]);

  const yearCalendarEntries = useMemo(() => {
    return calendarEntries
      .filter(e => e.year === selectedCalendarYear)
      .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
  }, [calendarEntries, selectedCalendarYear]);

  const calendarYearSummary = useMemo(() => {
    const totalOrderedToys = yearCalendarEntries.reduce((s, e) => s + (e.orderedToys || 0), 0);
    const totalOrderedBooks = yearCalendarEntries.reduce((s, e) => s + (e.orderedBooks || 0), 0);
    return {
      campaigns: yearCalendarEntries.length,
      totalOrderedToys,
      totalOrderedBooks,
    };
  }, [yearCalendarEntries]);

  const computeStatusByDates = (startDate: string, endDate: string): HappyMealStatus => {
    const today = todayISO();
    if (today < startDate) return 'proxima';
    if (today > endDate) return 'terminada';
    return 'ativa';
  };

  const getReceivedForCalendarItem = (
    entry: HappyMealCalendarEntry,
    category: 'brinquedo' | 'livro'
  ): { matchedCol: HappyMealCollection | null; received: number } => {
    const rawName = (category === 'brinquedo' ? entry.toyCollection : entry.bookCollection)
      .trim()
      .toLowerCase();
    const matchedCol =
      collections.find(c => c.calendarEntryId === entry.id && c.category === category) ||
      (rawName && rawName !== 'tbc'
        ? collections.find(
            c => c.category === category && c.name.trim().toLowerCase() === rawName
          )
        : undefined) ||
      null;

    if (!matchedCol) return { matchedCol: null, received: 0 };
    const received = movements
      .filter(m => m.collectionId === matchedCol.id && m.type === 'rececao')
      .reduce((sum, m) => sum + (m.quantity || 0), 0);
    return { matchedCol, received };
  };

  const handleCalendarEntryChange = (
    entryId: string,
    patch: Partial<HappyMealCalendarEntry>
  ) => {
    setCalendarEntries(prev =>
      prev.map(e => (e.id === entryId ? { ...e, ...patch } : e))
    );
  };

  const commitCalendarEntrySave = async (entry: HappyMealCalendarEntry) => {
    const serialized = JSON.stringify(entry);
    if (savedCalendarSnapshotRef.current[entry.id] === serialized) return;
    const toSave: HappyMealCalendarEntry = {
      ...entry,
      toyCollection: entry.toyCollection.trim() || 'TBC',
      bookCollection: entry.bookCollection.trim() || 'TBC',
      orderedToys: Math.max(0, Math.round(Number(entry.orderedToys) || 0)),
      orderedBooks: Math.max(0, Math.round(Number(entry.orderedBooks) || 0)),
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveHappyMealCalendarEntry(restaurantId, toSave);
      savedCalendarSnapshotRef.current[toSave.id] = JSON.stringify(toSave);
      setCalendarEntries(prev => prev.map(e => (e.id === toSave.id ? toSave : e)));
    } catch (err) {
      console.error('Erro ao guardar linha do calendário:', err);
      showToast('error', 'Não foi possível guardar a alteração do calendário.');
    }
  };

  const handlePdfFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsingPdf(true);
    try {
      const drafts = await parseHaviHappyMealCalendarPdf(file, selectedCalendarYear);
      setImportDrafts(drafts);
      const majorityYear = drafts[0]?.year || selectedCalendarYear;
      setImportTargetYear(majorityYear);
      setPasteModeOpen(drafts.length === 0);
      setPasteRawText('');
      setImportModalOpen(true);
      if (drafts.length === 0) {
        showToast(
          'error',
          'Não foram detetadas datas automaticamente no PDF. Pode colar o texto da tabela ou adicionar linhas manualmente.'
        );
      }
    } catch (err) {
      console.error('Erro ao ler PDF HAVI:', err);
      showToast('error', 'Erro ao processar o ficheiro PDF.');
    } finally {
      setParsingPdf(false);
    }
  };

  const handleParsePastedCalendarText = () => {
    const parsed = parseHappyMealCalendarText(pasteRawText, importTargetYear);
    if (parsed.length === 0) {
      showToast(
        'error',
        'Não foi possível detetar linhas com datas (ex.: 30-01-2026 a 26-02-2026) no texto colado.'
      );
      return;
    }
    setImportDrafts(parsed);
    setPasteModeOpen(false);
  };

  const handleConfirmImportCalendar = async () => {
    const validDrafts = importDrafts.filter(
      d => d.startDate && d.endDate && (d.toyCollection.trim() || d.bookCollection.trim())
    );
    if (validDrafts.length === 0) {
      showToast('error', 'Adicione ou valide pelo menos uma campanha antes de importar.');
      return;
    }

    const nowIso = new Date().toISOString();
    const entriesToSave: HappyMealCalendarEntry[] = validDrafts.map(d => {
      const existingSameRange = calendarEntries.find(
        e => e.startDate === d.startDate && e.endDate === d.endDate
      );
      return {
        id: existingSameRange?.id || createId('hmcal'),
        year: Number(d.startDate.slice(0, 4)) || importTargetYear,
        toyCollection: d.toyCollection.trim() || 'TBC',
        bookCollection: d.bookCollection.trim() || 'TBC',
        startDate: d.startDate,
        endDate: d.endDate,
        weeks: Math.max(1, Math.round(Number(d.weeks) || 4)),
        orderedToys: existingSameRange?.orderedToys ?? Math.max(0, Math.round(Number(d.orderedToys) || 0)),
        orderedBooks:
          existingSameRange?.orderedBooks ?? Math.max(0, Math.round(Number(d.orderedBooks) || 0)),
        notes: d.notes || existingSameRange?.notes,
        updatedAt: nowIso,
      };
    });

    setSaving(true);
    try {
      await saveHappyMealCalendarEntriesBatch(restaurantId, entriesToSave);
      setCalendarEntries(prev => {
        const ids = new Set(entriesToSave.map(e => e.id));
        const next = [...prev.filter(e => !ids.has(e.id)), ...entriesToSave].sort((a, b) =>
          a.startDate.localeCompare(b.startDate)
        );
        const snap = { ...savedCalendarSnapshotRef.current };
        next.forEach(item => {
          snap[item.id] = JSON.stringify(item);
        });
        savedCalendarSnapshotRef.current = snap;
        return next;
      });
      setSelectedCalendarYear(importTargetYear);
      setImportModalOpen(false);
      showToast(
        'success',
        `${entriesToSave.length} campanha(s) importada(s) para o calendário de ${importTargetYear}.`
      );
    } catch (err) {
      console.error('Erro ao importar calendário:', err);
      showToast('error', 'Não foi possível guardar as campanhas importadas.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManualCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualStartDate || !manualEndDate) {
      showToast('error', 'Indique as datas de início e fim.');
      return;
    }
    const nowIso = new Date().toISOString();
    const newEntry: HappyMealCalendarEntry = {
      id: createId('hmcal'),
      year: Number(manualStartDate.slice(0, 4)) || selectedCalendarYear,
      toyCollection: manualToyName.trim() || 'TBC',
      bookCollection: manualBookName.trim() || 'TBC',
      startDate: manualStartDate,
      endDate: manualEndDate,
      weeks: Math.max(1, Math.round(Number(manualWeeks) || 4)),
      orderedToys: Math.max(0, Math.round(Number(manualOrderedToys) || 0)),
      orderedBooks: Math.max(0, Math.round(Number(manualOrderedBooks) || 0)),
      updatedAt: nowIso,
    };
    setSaving(true);
    try {
      await saveHappyMealCalendarEntry(restaurantId, newEntry);
      savedCalendarSnapshotRef.current[newEntry.id] = JSON.stringify(newEntry);
      setCalendarEntries(prev =>
        [...prev, newEntry].sort((a, b) => a.startDate.localeCompare(b.startDate))
      );
      setSelectedCalendarYear(newEntry.year);
      setManualCalModalOpen(false);
      showToast('success', `Campanha "${newEntry.toyCollection}" adicionada ao calendário.`);
    } catch (err) {
      console.error('Erro ao adicionar campanha manual:', err);
      showToast('error', 'Não foi possível guardar a campanha.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCalendarEntry = async (entryId: string) => {
    setSaving(true);
    try {
      await deleteHappyMealCalendarEntry(restaurantId, entryId);
      setCalendarEntries(prev => prev.filter(e => e.id !== entryId));
      delete savedCalendarSnapshotRef.current[entryId];
      setConfirmDeleteCalId(null);
      showToast('success', 'Campanha removida do calendário.');
    } catch (err) {
      console.error('Erro ao eliminar campanha do calendário:', err);
      showToast('error', 'Não foi possível eliminar a campanha.');
    } finally {
      setSaving(false);
    }
  };

  const syncCalendarEntriesToStock = async (targetEntries: HappyMealCalendarEntry[]) => {
    if (targetEntries.length === 0) {
      showToast('error', 'Não existem campanhas neste ano para sincronizar.');
      return;
    }

    const nowIso = new Date().toISOString();
    const workingCols = [...collections];
    const upserts: HappyMealCollection[] = [];
    let createdCount = 0;
    let updatedCount = 0;

    const upsertForItem = (
      entry: HappyMealCalendarEntry,
      category: 'brinquedo' | 'livro',
      rawName: string,
      orderedQty: number
    ) => {
      const cleanName = rawName.trim();
      if (!cleanName) return;
      if (category === 'livro' && cleanName.toLowerCase() === 'tbc') return;

      const computedStatus = computeStatusByDates(entry.startDate, entry.endDate);
      const normName = cleanName.toLowerCase();

      const existingIdx = workingCols.findIndex(
        c =>
          (c.calendarEntryId === entry.id && c.category === category) ||
          (normName !== 'tbc' &&
            c.category === category &&
            c.name.trim().toLowerCase() === normName)
      );

      if (existingIdx >= 0) {
        const existing = workingCols[existingIdx];
        const nextName =
          normName !== 'tbc' ? cleanName : existing.name;
        const updatedCol: HappyMealCollection = {
          ...existing,
          name: nextName,
          startDate: entry.startDate,
          endDate: entry.endDate,
          status: computedStatus,
          calendarEntryId: entry.id,
          orderedQuantity: orderedQty,
          updatedAt: nowIso,
        };
        workingCols[existingIdx] = updatedCol;
        const existingUpsertIdx = upserts.findIndex(u => u.id === updatedCol.id);
        if (existingUpsertIdx >= 0) upserts[existingUpsertIdx] = updatedCol;
        else upserts.push(updatedCol);
        updatedCount += 1;
      } else {
        const createdCol: HappyMealCollection = {
          id: createId('hmcol'),
          name: cleanName,
          category,
          startDate: entry.startDate,
          endDate: entry.endDate,
          status: computedStatus,
          unitsPerBox: 150,
          stockArrecadacao: 0,
          stockLoja: 0,
          calendarEntryId: entry.id,
          orderedQuantity: orderedQty,
          updatedAt: nowIso,
        };
        workingCols.push(createdCol);
        upserts.push(createdCol);
        createdCount += 1;
      }
    };

    targetEntries.forEach(entry => {
      upsertForItem(entry, 'brinquedo', entry.toyCollection, entry.orderedToys || 0);
      upsertForItem(entry, 'livro', entry.bookCollection, entry.orderedBooks || 0);
    });

    if (upserts.length === 0) {
      showToast('error', 'Nenhuma coleção elegível para sincronizar.');
      return;
    }

    setSaving(true);
    try {
      await saveHappyMealCollectionsBatch(restaurantId, upserts);
      setCollections(
        workingCols.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''))
      );
      showToast(
        'success',
        `Sincronização concluída: ${createdCount} coleção(ões) criada(s) e ${updatedCount} atualizada(s) em Stock & Coleções.`
      );
    } catch (err) {
      console.error('Erro ao sincronizar calendário com stock:', err);
      showToast('error', 'Não foi possível sincronizar o calendário com o stock.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-[#134E2E]">
        <Loader2 className="h-7 w-7 animate-spin text-[#FFC72C]" />
        <p className="text-xs font-bold uppercase tracking-wider text-[#0B331E]/70">
          A carregar inventário Happy Meal...
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-6 animate-fade-in print:hidden">
        {/* Fixed Module Header Strip with Print Action */}
        <div className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0B331E] text-[#FFC72C] flex items-center justify-center shrink-0">
              <Warehouse size={19} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[#0B331E] flex flex-wrap items-center gap-2">
                <span>Arrecadação Happy Meal:</span>
                <span className="px-2 py-0.5 rounded-md bg-[#F3F8F5] text-[#134E2E] border border-[#134E2E]/15 tabular-nums">
                  {kpis.totalArrecadacao.toLocaleString('pt-PT')} un
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                {lastArrecadacaoMovement
                  ? `Última alteração: ${formatDateTimeAtPT(lastArrecadacaoMovement.date)} · ${lastArrecadacaoMovement.employeeName}`
                  : 'Sem alterações registadas na arrecadação'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTriggerPrint}
            className="px-4 py-2.5 rounded-xl bg-[#0B331E] text-[#FFC72C] text-xs font-black hover:bg-[#134E2E] transition shadow-sm inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
          >
            <Printer size={15} />
            Imprimir Folha Arrecadação
          </button>
        </div>

        {/* Inline Feedback Toast */}
        {feedback && (
          <div
            className={`rounded-2xl px-4 py-3 border flex items-center justify-between gap-3 text-xs font-bold shadow-sm ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {feedback.type === 'success' ? (
                <CheckCircle2 size={17} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle size={17} className="text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X size={14} />
            </button>
          </div>
        )}

      {/* ===================================================================== */}
      {/* TAB 1: CALENDÁRIO & ENCOMENDAS                                        */}
      {/* ===================================================================== */}
      {activeSubTab === 'hm_calendar' && (
        <div className="space-y-5">
          {/* Hidden PDF file input */}
          <input
            ref={pdfInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handlePdfFileChange}
            className="hidden"
          />

          {/* Top Action Bar */}
          <div className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={parsingPdf}
                onClick={() => pdfInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-[#0B331E] text-[#FFC72C] text-xs font-black hover:bg-[#134E2E] transition shadow-sm inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {parsingPdf ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                Importar PDF HAVI
              </button>

              <button
                type="button"
                onClick={() => {
                  setManualToyName('');
                  setManualBookName('TBC');
                  setManualStartDate(`${selectedCalendarYear}-01-30`);
                  setManualEndDate(`${selectedCalendarYear}-02-26`);
                  setManualWeeks('4');
                  setManualOrderedToys('0');
                  setManualOrderedBooks('0');
                  setManualCalModalOpen(true);
                }}
                className="px-3.5 py-2.5 rounded-xl border border-[#134E2E]/20 bg-[#F3F8F5] text-[#0B331E] text-xs font-bold hover:bg-[#134E2E]/10 transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={15} />
                Adicionar Campanha Manual
              </button>

              <button
                type="button"
                disabled={saving || yearCalendarEntries.length === 0}
                onClick={() => syncCalendarEntriesToStock(yearCalendarEntries)}
                className="px-4 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] transition shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={14} className={saving ? 'animate-spin' : ''} />
                Sincronizar Calendário com Stock
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="hm-cal-year-select"
                className="text-xs font-extrabold text-[#0B331E]"
              >
                Ano:
              </label>
              <select
                id="hm-cal-year-select"
                value={selectedCalendarYear}
                onChange={e => setSelectedCalendarYear(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-[#134E2E]/25 bg-[#F6F9F7] text-xs font-black text-[#0B331E] tabular-nums"
              >
                {availableCalendarYears.map(y => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Year Orders Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl p-4 border border-[#134E2E]/15 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Campanhas {selectedCalendarYear}
                </span>
                <p className="text-xl font-black text-[#0B331E] tabular-nums mt-0.5">
                  {calendarYearSummary.campaigns}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-[#F3F8F5] text-[#134E2E]">
                <CalendarDays size={18} />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-[#134E2E]/15 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Encomendado Brinquedos
                </span>
                <p className="text-xl font-black text-[#0B331E] tabular-nums mt-0.5">
                  {calendarYearSummary.totalOrderedToys.toLocaleString('pt-PT')}{' '}
                  <span className="text-xs font-bold text-slate-500">un</span>
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-800">
                <Gift size={18} />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-[#134E2E]/15 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Encomendado Livros
                </span>
                <p className="text-xl font-black text-[#0B331E] tabular-nums mt-0.5">
                  {calendarYearSummary.totalOrderedBooks.toLocaleString('pt-PT')}{' '}
                  <span className="text-xs font-bold text-slate-500">un</span>
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-sky-50 text-sky-700">
                <BookOpen size={18} />
              </div>
            </div>
          </div>

          {/* Calendar Table */}
          <div className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm overflow-hidden">
            {yearCalendarEntries.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#F3F8F5] text-[#134E2E] flex items-center justify-center mx-auto">
                  <CalendarDays size={24} />
                </div>
                <h3 className="text-base font-extrabold text-[#0B331E]">
                  Sem calendário registado para {selectedCalendarYear}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Importe o PDF oficial do Calendário Happy Meal da HAVI ou adicione manualmente as campanhas do ano para controlar as quantidades encomendadas vs. recebidas.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => pdfInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B331E] text-[#FFC72C] text-xs font-black hover:bg-[#134E2E] cursor-pointer"
                  >
                    <Upload size={14} /> Importar PDF HAVI
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualCalModalOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] cursor-pointer"
                  >
                    <Plus size={14} /> Adicionar Campanha Manual
                  </button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[980px]">
                  <thead>
                    <tr className="bg-[#F6F9F7] border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Datas &amp; Semanas</th>
                      <th className="py-3 px-3">Coleção Brinquedos</th>
                      <th className="py-3 px-3">Encomenda Brinquedos</th>
                      <th className="py-3 px-3">Coleção Livros</th>
                      <th className="py-3 px-3">Encomenda Livros</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {yearCalendarEntries.map(entry => {
                      const periodStatus = computeStatusByDates(entry.startDate, entry.endDate);
                      const isCurrent = periodStatus === 'ativa';
                      const toyStats = getReceivedForCalendarItem(entry, 'brinquedo');
                      const bookStats = getReceivedForCalendarItem(entry, 'livro');

                      const toyPct =
                        entry.orderedToys > 0
                          ? Math.min(100, Math.round((toyStats.received / entry.orderedToys) * 100))
                          : 0;
                      const bookPct =
                        entry.orderedBooks > 0
                          ? Math.min(
                              100,
                              Math.round((bookStats.received / entry.orderedBooks) * 100)
                            )
                          : 0;

                      const isToyTbc = entry.toyCollection.trim().toUpperCase() === 'TBC';
                      const isBookTbc = entry.bookCollection.trim().toUpperCase() === 'TBC';

                      return (
                        <tr
                          key={entry.id}
                          className={
                            isCurrent
                              ? 'bg-emerald-50/55 hover:bg-emerald-50/80'
                              : 'hover:bg-slate-50/70'
                          }
                        >
                          {/* 1. Datas & Semanas */}
                          <td className="py-3.5 px-4 whitespace-nowrap align-top">
                            <div className="font-extrabold text-[#0B331E] tabular-nums">
                              {formatDatePT(entry.startDate)} a {formatDatePT(entry.endDate)}
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                                {entry.weeks} sem.
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border uppercase ${
                                  periodStatus === 'ativa'
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                    : periodStatus === 'proxima'
                                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                {periodStatus === 'ativa'
                                  ? 'Em Curso'
                                  : periodStatus === 'proxima'
                                  ? 'Próxima'
                                  : 'Terminada'}
                              </span>
                            </div>
                          </td>

                          {/* 2. Coleção Brinquedos */}
                          <td className="py-3.5 px-3 align-top">
                            <input
                              type="text"
                              value={entry.toyCollection}
                              onChange={e =>
                                handleCalendarEntryChange(entry.id, {
                                  toyCollection: e.target.value,
                                })
                              }
                              onBlur={() => commitCalendarEntrySave(entry)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.currentTarget.blur();
                                }
                              }}
                              className={`w-full min-w-[160px] px-2.5 py-1.5 rounded-lg border text-xs font-extrabold outline-none transition ${
                                isToyTbc
                                  ? 'border-amber-300 bg-amber-50/70 text-amber-900 focus:bg-white focus:border-[#134E2E]'
                                  : 'border-slate-200 bg-[#F6F9F7] text-[#0B331E] focus:bg-white focus:border-[#134E2E]'
                              }`}
                            />
                            {toyStats.matchedCol && (
                              <span className="inline-block mt-1 text-[10px] font-bold text-emerald-700">
                                Ligada ao stock ({toyStats.matchedCol.stockArrecadacao + toyStats.matchedCol.stockLoja} un atuais)
                              </span>
                            )}
                          </td>

                          {/* 3. Encomenda Brinquedos */}
                          <td className="py-3.5 px-3 align-top">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                value={entry.orderedToys}
                                onChange={e =>
                                  handleCalendarEntryChange(entry.id, {
                                    orderedToys: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                onBlur={() => commitCalendarEntrySave(entry)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') e.currentTarget.blur();
                                }}
                                className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-black text-[#0B331E] tabular-nums"
                              />
                              <span className="text-[11px] font-bold text-slate-400">un</span>
                            </div>
                            <div className="mt-1.5 space-y-1 min-w-[155px]">
                              <div className="flex items-center justify-between text-[10px] font-bold tabular-nums">
                                <span
                                  className={
                                    entry.orderedToys > 0 && toyStats.received >= entry.orderedToys
                                      ? 'text-emerald-700'
                                      : toyStats.received > 0
                                      ? 'text-amber-800'
                                      : 'text-slate-500'
                                  }
                                >
                                  Recebido: {toyStats.received.toLocaleString('pt-PT')} /{' '}
                                  {entry.orderedToys.toLocaleString('pt-PT')}
                                </span>
                                {entry.orderedToys > 0 && (
                                  <span className="text-slate-500">{toyPct}%</span>
                                )}
                              </div>
                              {entry.orderedToys > 0 && (
                                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      toyStats.received >= entry.orderedToys
                                        ? 'bg-emerald-600'
                                        : 'bg-[#FFC72C]'
                                    }`}
                                    style={{ width: `${toyPct}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          </td>

                          {/* 4. Coleção Livros */}
                          <td className="py-3.5 px-3 align-top">
                            <input
                              type="text"
                              value={entry.bookCollection}
                              onChange={e =>
                                handleCalendarEntryChange(entry.id, {
                                  bookCollection: e.target.value,
                                })
                              }
                              onBlur={() => commitCalendarEntrySave(entry)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                              }}
                              className={`w-full min-w-[160px] px-2.5 py-1.5 rounded-lg border text-xs font-extrabold outline-none transition ${
                                isBookTbc
                                  ? 'border-amber-300 bg-amber-50/70 text-amber-900 focus:bg-white focus:border-[#134E2E]'
                                  : 'border-slate-200 bg-[#F6F9F7] text-[#0B331E] focus:bg-white focus:border-[#134E2E]'
                              }`}
                            />
                            {bookStats.matchedCol && (
                              <span className="inline-block mt-1 text-[10px] font-bold text-emerald-700">
                                Ligada ao stock ({bookStats.matchedCol.stockArrecadacao + bookStats.matchedCol.stockLoja} un atuais)
                              </span>
                            )}
                          </td>

                          {/* 5. Encomenda Livros */}
                          <td className="py-3.5 px-3 align-top">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                value={entry.orderedBooks}
                                onChange={e =>
                                  handleCalendarEntryChange(entry.id, {
                                    orderedBooks: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                onBlur={() => commitCalendarEntrySave(entry)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') e.currentTarget.blur();
                                }}
                                className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-black text-[#0B331E] tabular-nums"
                              />
                              <span className="text-[11px] font-bold text-slate-400">un</span>
                            </div>
                            <div className="mt-1.5 space-y-1 min-w-[155px]">
                              <div className="flex items-center justify-between text-[10px] font-bold tabular-nums">
                                <span
                                  className={
                                    entry.orderedBooks > 0 &&
                                    bookStats.received >= entry.orderedBooks
                                      ? 'text-emerald-700'
                                      : bookStats.received > 0
                                      ? 'text-amber-800'
                                      : 'text-slate-500'
                                  }
                                >
                                  Recebido: {bookStats.received.toLocaleString('pt-PT')} /{' '}
                                  {entry.orderedBooks.toLocaleString('pt-PT')}
                                </span>
                                {entry.orderedBooks > 0 && (
                                  <span className="text-slate-500">{bookPct}%</span>
                                )}
                              </div>
                              {entry.orderedBooks > 0 && (
                                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      bookStats.received >= entry.orderedBooks
                                        ? 'bg-emerald-600'
                                        : 'bg-[#FFC72C]'
                                    }`}
                                    style={{ width: `${bookPct}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          </td>

                          {/* 6. Ações */}
                          <td className="py-3.5 px-4 text-right align-top whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => syncCalendarEntriesToStock([entry])}
                                title="Criar ou atualizar coleção em Stock & Coleções"
                                className="px-2.5 py-1.5 rounded-lg bg-[#134E2E] text-white text-[11px] font-bold hover:bg-[#0B331E] transition inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw size={12} className="text-[#FFC72C]" />
                                Stock
                              </button>

                              {confirmDeleteCalId === entry.id ? (
                                <div className="inline-flex items-center gap-1 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCalendarEntry(entry.id)}
                                    className="text-[10px] font-black text-rose-700 hover:underline cursor-pointer"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCalId(null)}
                                    className="text-[10px] font-bold text-slate-500 cursor-pointer"
                                  >
                                    ✕
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCalId(entry.id)}
                                  title="Eliminar campanha"
                                  className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: STOCK & COLEÇÕES                                               */}
      {/* ===================================================================== */}
      {activeSubTab === 'hm_overview' && (
        <div className="space-y-6">
          {/* Active Collection Expiry Warning */}
          {kpis.expiringSoon.length > 0 && (
            <div className="bg-amber-50 border border-[#FFC72C] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-[#FFC72C]/30 text-[#0B331E] shrink-0">
                  <AlertTriangle size={18} />
                </div>
                <div>
                  <h4 className="text-xs font-extrabold text-[#0B331E] uppercase tracking-wide">
                    Alerta de Fim de Campanha
                  </h4>
                  <p className="text-xs text-amber-900 mt-0.5">
                    {kpis.expiringSoon
                      .map(c => {
                        const d = daysUntilEnd(c.endDate);
                        if (d !== null && d < 0) {
                          return `${c.name} terminou há ${Math.abs(d)} dia(s) (${formatDatePT(c.endDate)})`;
                        }
                        if (d === 0) return `${c.name} termina hoje (${formatDatePT(c.endDate)})`;
                        return `${c.name} termina em ${d} dia(s) (${formatDatePT(c.endDate)})`;
                      })
                      .join(' · ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openCloseCampaignModal(kpis.expiringSoon[0])}
                className="px-3.5 py-2 rounded-xl bg-[#0B331E] text-[#FFC72C] text-xs font-extrabold hover:bg-[#134E2E] transition shrink-0 cursor-pointer"
              >
                Encerrar Campanha
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-5 border border-[#134E2E]/15 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Stock Arrecadação
                </span>
                <div className="p-2 rounded-xl bg-emerald-50 text-[#134E2E]">
                  <Warehouse size={17} />
                </div>
              </div>
              <p className="text-2xl font-black text-[#0B331E] tabular-nums">
                {kpis.totalArrecadacao.toLocaleString('pt-PT')}{' '}
                <span className="text-xs font-bold text-slate-500">un</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Reserva em armazém</p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-[#134E2E]/15 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Stock em Loja
                </span>
                <div className="p-2 rounded-xl bg-amber-50 text-amber-800">
                  <Store size={17} />
                </div>
              </div>
              <p className="text-2xl font-black text-[#0B331E] tabular-nums">
                {kpis.totalLoja.toLocaleString('pt-PT')}{' '}
                <span className="text-xs font-bold text-slate-500">un</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Disponível no serviço</p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-[#134E2E]/15 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Total Restaurante
                </span>
                <div className="p-2 rounded-xl bg-[#F3F8F5] text-[#0B331E]">
                  <Boxes size={17} />
                </div>
              </div>
              <p className="text-2xl font-black text-[#0B331E] tabular-nums">
                {kpis.totalRestaurante.toLocaleString('pt-PT')}{' '}
                <span className="text-xs font-bold text-slate-500">un</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Arrecadação + Loja</p>
            </div>

            <div className="bg-[#0B331E] rounded-2xl p-5 border border-[#134E2E] shadow-sm text-white">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-200/80">
                  Coleções Ativas
                </span>
                <div className="p-2 rounded-xl bg-[#FFC72C] text-[#0B331E]">
                  <Gift size={17} />
                </div>
              </div>
              <p className="text-2xl font-black text-[#FFC72C] tabular-nums">
                {kpis.activeCount}
              </p>
              <p className="text-[11px] text-emerald-100/85 mt-1 truncate">
                {kpis.activeNames.length > 0
                  ? kpis.activeNames.join(', ')
                  : 'Nenhuma campanha ativa'}
              </p>
            </div>
          </div>

          {/* Toolbar: Status Filter & New Collection */}
          <div className="bg-white rounded-2xl p-4 border border-[#134E2E]/15 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'todas', label: 'Todas' },
                  { id: 'ativa', label: 'Ativas' },
                  { id: 'proxima', label: 'Próximas' },
                  { id: 'terminada', label: 'Terminadas' },
                ] as const
              ).map(f => {
                const active = statusFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      active
                        ? 'bg-[#0B331E] text-[#FFC72C] shadow-xs'
                        : 'bg-[#F3F8F5] text-[#134E2E] hover:bg-[#134E2E]/10'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onTabChange('hm_movements')}
                className="px-3.5 py-2.5 rounded-xl border border-[#134E2E]/20 bg-[#F3F8F5] text-[#0B331E] text-xs font-bold hover:bg-[#134E2E]/10 transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeftRight size={15} />
                Movimento Rápido
              </button>
              <button
                type="button"
                onClick={openNewCollectionModal}
                className="px-4 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] transition shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={16} />
                Nova Coleção
              </button>
            </div>
          </div>

          {/* Collections Grid */}
          {filteredCollections.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-[#134E2E]/25 p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#F3F8F5] text-[#134E2E] flex items-center justify-center mx-auto">
                <Gift size={24} />
              </div>
              <h3 className="text-base font-extrabold text-[#0B331E]">
                Sem coleções nesta vista
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Registe a primeira coleção de brinquedos ou livros Happy Meal para controlar o stock entre Arrecadação e Loja.
              </p>
              <button
                type="button"
                onClick={openNewCollectionModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] cursor-pointer"
              >
                <Plus size={15} /> Nova Coleção
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredCollections.map(col => {
                const CategoryIcon = CATEGORY_META[col.category]?.icon || Package;
                const dLeft = daysUntilEnd(col.endDate);
                const isWarning = col.status === 'ativa' && dLeft !== null && dLeft < 3;
                const totalCol = (col.stockArrecadacao || 0) + (col.stockLoja || 0);

                return (
                  <div
                    key={col.id}
                    className={`bg-white rounded-2xl border shadow-sm p-5 flex flex-col justify-between gap-4 transition ${
                      isWarning
                        ? 'border-[#FFC72C] ring-1 ring-[#FFC72C]/40'
                        : 'border-[#134E2E]/15'
                    }`}
                  >
                    <div className="space-y-4">
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-[#F3F8F5] text-[#134E2E] flex items-center justify-center shrink-0">
                            <CategoryIcon size={21} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-extrabold text-[#0B331E] truncate">
                                {col.name}
                              </h3>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border uppercase ${
                                  STATUS_META[col.status].badge
                                }`}
                              >
                                {STATUS_META[col.status].label}
                              </span>
                              {isWarning && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                                  {dLeft !== null && dLeft < 0
                                    ? 'Prazo terminado'
                                    : dLeft === 0
                                    ? 'Termina hoje'
                                    : `Termina em ${dLeft}d`}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-1 tabular-nums">
                              <span>{CATEGORY_META[col.category].label}</span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1">
                                <Calendar size={12} />
                                {formatDatePT(col.startDate)} → {formatDatePT(col.endDate)}
                              </span>
                              <span>•</span>
                              <span>{col.unitsPerBox} un/cx</span>
                              {typeof col.orderedQuantity === 'number' && col.orderedQuantity > 0 && (
                                <>
                                  <span>•</span>
                                  <span className="font-bold text-[#134E2E]">
                                    Encomendado: {col.orderedQuantity.toLocaleString('pt-PT')} un
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditCollectionModal(col)}
                            title="Editar coleção"
                            className="p-2 rounded-lg text-slate-500 hover:bg-[#F3F8F5] hover:text-[#0B331E] cursor-pointer"
                          >
                            <Edit3 size={15} />
                          </button>
                          {confirmDeleteCollectionId === col.id ? (
                            <div className="flex items-center gap-1 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200">
                              <button
                                type="button"
                                onClick={() => handleDeleteCollection(col.id)}
                                className="text-[10px] font-black text-rose-700 hover:underline cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCollectionId(null)}
                                className="text-[10px] font-bold text-slate-500 cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCollectionId(col.id)}
                              title="Eliminar coleção"
                              className="p-2 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Side-by-side Zone Stocks */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl bg-[#F6F9F7] border border-[#134E2E]/15 p-3.5">
                          <div className="flex items-center justify-between text-[11px] font-bold text-[#134E2E] mb-1">
                            <span className="inline-flex items-center gap-1.5">
                              <Warehouse size={13} /> Arrecadação
                            </span>
                            <span className="text-slate-500 tabular-nums">
                              {formatBoxesLabel(col.stockArrecadacao, col.unitsPerBox)}
                            </span>
                          </div>
                          <p className="text-xl font-black text-[#0B331E] tabular-nums">
                            {col.stockArrecadacao.toLocaleString('pt-PT')}{' '}
                            <span className="text-xs font-bold text-slate-500">un</span>
                          </p>
                        </div>

                        <div className="rounded-xl bg-[#FFFDF4] border border-[#FFC72C]/60 p-3.5">
                          <div className="flex items-center justify-between text-[11px] font-bold text-amber-900 mb-1">
                            <span className="inline-flex items-center gap-1.5">
                              <Store size={13} /> Loja
                            </span>
                            <span className="text-amber-700/80 tabular-nums">
                              {formatBoxesLabel(col.stockLoja, col.unitsPerBox)}
                            </span>
                          </div>
                          <p className="text-xl font-black text-[#0B331E] tabular-nums">
                            {col.stockLoja.toLocaleString('pt-PT')}{' '}
                            <span className="text-xs font-bold text-slate-500">un</span>
                          </p>
                        </div>
                      </div>

                      {col.notes && (
                        <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                          {col.notes}
                        </p>
                      )}
                    </div>

                    {/* Quick Actions Footer */}
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                        Total: {totalCol.toLocaleString('pt-PT')} un
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => jumpToQuickMovement(col.id, 'transferencia_loja')}
                          className="px-3 py-1.5 rounded-lg bg-[#134E2E] text-white text-[11px] font-bold hover:bg-[#0B331E] transition inline-flex items-center gap-1 cursor-pointer"
                        >
                          Arrecadação <ArrowRight size={12} className="text-[#FFC72C]" /> Loja
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToQuickMovement(col.id, 'devolucao_arrecadacao')}
                          className="px-3 py-1.5 rounded-lg bg-[#F3F8F5] text-[#0B331E] border border-[#134E2E]/20 text-[11px] font-bold hover:bg-[#134E2E]/10 transition inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw size={12} /> Devolver à Arrecadação
                        </button>
                        {col.status !== 'terminada' && (
                          <button
                            type="button"
                            onClick={() => openCloseCampaignModal(col)}
                            className="px-3 py-1.5 rounded-lg bg-[#FFC72C] text-[#0B331E] text-[11px] font-black hover:bg-[#E5B01B] transition cursor-pointer"
                          >
                            Encerrar Campanha
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: MOVIMENTOS RÁPIDOS                                             */}
      {/* ===================================================================== */}
      {activeSubTab === 'hm_movements' && (
        <div className="space-y-6 max-w-4xl mx-auto">
          {/* 4 Big Mobile-Friendly Action Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(
              [
                {
                  id: 'rececao',
                  title: 'Receção de Encomenda',
                  subtitle: '+ Arrecadação',
                  icon: PackagePlus,
                  activeClass: 'bg-emerald-600 text-white border-emerald-700',
                  idleIconClass: 'bg-emerald-50 text-emerald-700',
                },
                {
                  id: 'transferencia_loja',
                  title: 'Levar para a Loja',
                  subtitle: 'Arrecadação → Loja',
                  icon: ArrowLeftRight,
                  activeClass: 'bg-[#0B331E] text-white border-[#0B331E]',
                  idleIconClass: 'bg-amber-50 text-amber-800',
                },
                {
                  id: 'devolucao_arrecadacao',
                  title: 'Devolver à Arrecadação',
                  subtitle: 'Loja → Arrecadação',
                  icon: RotateCcw,
                  activeClass: 'bg-sky-700 text-white border-sky-800',
                  idleIconClass: 'bg-sky-50 text-sky-700',
                },
                {
                  id: 'venda_saida',
                  title: 'Registar Vendas / Saídas',
                  subtitle: '- Loja',
                  icon: ShoppingBag,
                  activeClass: 'bg-purple-700 text-white border-purple-800',
                  idleIconClass: 'bg-purple-50 text-purple-700',
                },
              ] as const
            ).map(act => {
              const Icon = act.icon;
              const selected = movAction === act.id;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setMovAction(act.id)}
                  className={`p-4 rounded-2xl border text-left transition-all flex items-center gap-3 cursor-pointer shadow-sm ${
                    selected
                      ? `${act.activeClass} ring-2 ring-[#FFC72C]`
                      : 'bg-white border-[#134E2E]/15 hover:border-[#134E2E]/40 text-[#0B331E]'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      selected ? 'bg-white/15 text-[#FFC72C]' : act.idleIconClass
                    }`}
                  >
                    <Icon size={22} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold leading-tight">{act.title}</div>
                    <div
                      className={`text-[11px] font-bold mt-0.5 ${
                        selected ? 'text-emerald-100' : 'text-slate-500'
                      }`}
                    >
                      {act.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Fast Entry Form */}
          <form
            onSubmit={handleSubmitQuickMovement}
            className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0B331E]">
                  {MOVEMENT_META[movAction].label}
                </h3>
                <p className="text-xs text-slate-500">
                  Selecione a coleção, indique em caixas ou unidades e associe o responsável.
                </p>
              </div>
              {selectedMovCollection && (
                <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-[#F3F8F5] text-[#0B331E] border border-[#134E2E]/15">
                    Arr: {selectedMovCollection.stockArrecadacao} un
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] text-[#0B331E] border border-[#FFC72C]">
                    Loja: {selectedMovCollection.stockLoja} un
                  </span>
                </div>
              )}
            </div>

            {collections.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#F6F9F7] border border-dashed border-[#134E2E]/25 text-center space-y-2">
                <p className="text-xs font-bold text-[#0B331E]">
                  Ainda não existem coleções registadas.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onTabChange('hm_overview');
                    openNewCollectionModal();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black cursor-pointer"
                >
                  Criar Coleção
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-extrabold text-[#0B331E] mb-1.5">
                      Coleção
                    </label>
                    <select
                      value={movCollectionId}
                      onChange={e => setMovCollectionId(e.target.value)}
                      className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-sm font-bold text-[#0B331E]"
                    >
                      {collections.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({STATUS_META[c.status].label}) — Arr: {c.stockArrecadacao} | Loja: {c.stockLoja}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold text-[#0B331E] mb-1.5">
                      Gerente Responsável
                    </label>
                    <select
                      value={movEmployee}
                      onChange={e => setMovEmployee(e.target.value)}
                      required
                      disabled={activeManagers.length === 0}
                      className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-sm font-bold text-[#0B331E] disabled:opacity-60"
                    >
                      <option value="">
                        {activeManagers.length === 0
                          ? 'Sem gerentes ativos disponíveis...'
                          : 'Selecionar gerente responsável...'}
                      </option>
                      {activeManagers.map(emp => (
                        <option key={emp.id} value={emp.name}>
                          {emp.name}
                        </option>
                      ))}
                    </select>
                    {activeManagers.length === 0 && (
                      <p className="mt-1.5 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        Sem gerentes configurados. Adicione colaboradores ativos com o cargo{' '}
                        <strong>GERENTE</strong> nas Definições da Loja.
                      </p>
                    )}
                  </div>
                </div>

                {/* Quantity & Units/Boxes Toggle */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-extrabold text-[#0B331E]">
                        Quantidade
                      </label>
                      <div className="inline-flex rounded-xl bg-[#F3F8F5] p-1 border border-[#134E2E]/15">
                        <button
                          type="button"
                          onClick={() => setMovInputMode('caixas')}
                          className={`px-3 py-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
                            movInputMode === 'caixas'
                              ? 'bg-[#0B331E] text-[#FFC72C]'
                              : 'text-[#134E2E]'
                          }`}
                        >
                          Caixas
                        </button>
                        <button
                          type="button"
                          onClick={() => setMovInputMode('unidades')}
                          className={`px-3 py-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
                            movInputMode === 'unidades'
                              ? 'bg-[#0B331E] text-[#FFC72C]'
                              : 'text-[#134E2E]'
                          }`}
                        >
                          Unidades
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      min={movInputMode === 'caixas' ? 0.5 : 1}
                      step={movInputMode === 'caixas' ? '0.5' : '1'}
                      value={movRawQty}
                      onChange={e => setMovRawQty(e.target.value)}
                      required
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-lg font-black text-[#0B331E] tabular-nums"
                    />
                  </div>

                  <div className="rounded-xl bg-[#F3F8F5] border border-[#134E2E]/15 px-4 py-3 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                        Conversão Direta
                      </span>
                      <span className="text-xs font-bold text-[#134E2E] tabular-nums">
                        {movInputMode === 'caixas'
                          ? `${movRawQty || 0} cx × ${selectedMovCollection?.unitsPerBox || 150} un/cx`
                          : formatBoxesLabel(
                              computedMovUnits,
                              selectedMovCollection?.unitsPerBox || 150
                            )}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-black text-[#0B331E] tabular-nums">
                        {computedMovUnits.toLocaleString('pt-PT')}{' '}
                        <span className="text-xs font-bold text-slate-500">un</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Stock guard warning preview */}
                {selectedMovCollection &&
                  ((movAction === 'transferencia_loja' &&
                    computedMovUnits > selectedMovCollection.stockArrecadacao) ||
                    ((movAction === 'devolucao_arrecadacao' || movAction === 'venda_saida') &&
                      computedMovUnits > selectedMovCollection.stockLoja)) && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-bold text-rose-800 flex items-center gap-2">
                      <AlertTriangle size={16} className="shrink-0" />
                      <span>
                        {movAction === 'transferencia_loja'
                          ? `A quantidade pedida (${computedMovUnits} un) ultrapassa o stock na Arrecadação (${selectedMovCollection.stockArrecadacao} un).`
                          : `A quantidade pedida (${computedMovUnits} un) ultrapassa o stock em Loja (${selectedMovCollection.stockLoja} un).`}
                      </span>
                    </div>
                  )}

                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1.5">
                    Observação (opcional)
                  </label>
                  <input
                    type="text"
                    value={movNote}
                    onChange={e => setMovNote(e.target.value)}
                    placeholder="Ex.: Reposição turno da noite, guia HAVI nº..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-semibold text-[#0B331E]"
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={saving || computedMovUnits <= 0}
                    className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black uppercase tracking-wider hover:bg-[#E5B01B] transition shadow-md disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {saving ? <Loader2 size={15} className="animate-spin" /> : <PackageCheck size={16} />}
                    Registar Movimento
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: INVENTÁRIO & AUDITORIA                                         */}
      {/* ===================================================================== */}
      {activeSubTab === 'hm_inventory' && (
        <div className="space-y-6">
          <form
            onSubmit={handleValidateAudit}
            className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0B331E]">
                  Contagem Física & Reconciliação de Stock
                </h3>
                <p className="text-xs text-slate-500">
                  Introduza as quantidades contadas fisicamente na Arrecadação e em Loja para apurar desvios.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#134E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showZeroTerminatedInAudit}
                  onChange={e => setShowZeroTerminatedInAudit(e.target.checked)}
                  className="rounded border-slate-300 text-[#0B331E]"
                />
                Incluir terminadas a zero
              </label>
            </div>

            {auditCollections.length === 0 ? (
              <div className="p-8 text-center text-xs font-semibold text-slate-500 bg-[#F6F9F7] rounded-xl border border-dashed border-slate-200">
                Não existem coleções ativas ou com stock positivo para contar.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[680px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="py-3 pr-3">Coleção</th>
                      <th className="py-3 px-2 text-right">Arr. Teórico</th>
                      <th className="py-3 px-2 text-center">Arr. Contado</th>
                      <th className="py-3 px-2 text-right">Desvio Arr.</th>
                      <th className="py-3 px-2 text-right">Loja Teórico</th>
                      <th className="py-3 px-2 text-center">Loja Contado</th>
                      <th className="py-3 pl-2 text-right">Desvio Loja</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {auditCollections.map(col => {
                      const entry = auditCounts[col.id] || {
                        arrecadacao: String(col.stockArrecadacao),
                        loja: String(col.stockLoja),
                      };
                      const countedArr = Math.max(0, Math.round(Number(entry.arrecadacao) || 0));
                      const countedLoja = Math.max(0, Math.round(Number(entry.loja) || 0));
                      const diffArr = countedArr - col.stockArrecadacao;
                      const diffLoja = countedLoja - col.stockLoja;
                      const hasDiff = diffArr !== 0 || diffLoja !== 0;

                      return (
                        <tr
                          key={col.id}
                          className={
                            hasDiff ? 'bg-amber-50/45' : 'bg-emerald-50/25'
                          }
                        >
                          <td className="py-3.5 pr-3">
                            <div className="font-extrabold text-[#0B331E]">{col.name}</div>
                            <span
                              className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold border ${
                                STATUS_META[col.status].badge
                              }`}
                            >
                              {STATUS_META[col.status].label}
                            </span>
                          </td>

                          <td className="py-3.5 px-2 text-right font-bold text-slate-600 tabular-nums">
                            {col.stockArrecadacao} un
                          </td>
                          <td className="py-3.5 px-2 text-center">
                            <input
                              type="number"
                              min={0}
                              value={entry.arrecadacao}
                              onChange={e =>
                                setAuditCounts(prev => ({
                                  ...prev,
                                  [col.id]: { ...entry, arrecadacao: e.target.value },
                                }))
                              }
                              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-center font-black text-[#0B331E] tabular-nums focus:border-[#134E2E] outline-none"
                            />
                          </td>
                          <td className="py-3.5 px-2 text-right tabular-nums">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-black ${
                                diffArr === 0
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : diffArr > 0
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {diffArr > 0 ? `+${diffArr}` : diffArr} un
                            </span>
                          </td>

                          <td className="py-3.5 px-2 text-right font-bold text-slate-600 tabular-nums">
                            {col.stockLoja} un
                          </td>
                          <td className="py-3.5 px-2 text-center">
                            <input
                              type="number"
                              min={0}
                              value={entry.loja}
                              onChange={e =>
                                setAuditCounts(prev => ({
                                  ...prev,
                                  [col.id]: { ...entry, loja: e.target.value },
                                }))
                              }
                              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-center font-black text-[#0B331E] tabular-nums focus:border-[#134E2E] outline-none"
                            />
                          </td>
                          <td className="py-3.5 pl-2 text-right tabular-nums">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-black ${
                                diffLoja === 0
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : diffLoja > 0
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {diffLoja > 0 ? `+${diffLoja}` : diffLoja} un
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100 items-end">
              <div>
                <label className="block text-xs font-extrabold text-[#0B331E] mb-1.5">
                  Gerente Responsável
                </label>
                <select
                  value={auditResponsible}
                  onChange={e => setAuditResponsible(e.target.value)}
                  required
                  disabled={activeManagers.length === 0}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-bold text-[#0B331E] disabled:opacity-60"
                >
                  <option value="">
                    {activeManagers.length === 0
                      ? 'Sem gerentes ativos disponíveis...'
                      : 'Selecionar gerente responsável...'}
                  </option>
                  {activeManagers.map(emp => (
                    <option key={emp.id} value={emp.name}>
                      {emp.name}
                    </option>
                  ))}
                </select>
                {activeManagers.length === 0 && (
                  <p className="mt-1.5 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Configure colaboradores com o cargo <strong>GERENTE</strong> nas Definições da Loja.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-extrabold text-[#0B331E] mb-1.5">
                  Notas da Auditoria (opcional)
                </label>
                <input
                  type="text"
                  value={auditNotes}
                  onChange={e => setAuditNotes(e.target.value)}
                  placeholder="Ex.: Contagem semanal domingo fecho..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-semibold text-[#0B331E]"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3">
                <div className="text-right text-[11px] font-bold text-slate-600 tabular-nums">
                  <span>
                    {auditPreviewSummary.itemsWithDiff} com desvio ·{' '}
                    <strong
                      className={
                        auditPreviewSummary.totalDiff === 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }
                    >
                      {auditPreviewSummary.totalDiff > 0
                        ? `+${auditPreviewSummary.totalDiff}`
                        : auditPreviewSummary.totalDiff}{' '}
                      un
                    </strong>
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={saving || auditCollections.length === 0}
                  className="px-5 py-3 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] transition shadow-sm disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <ClipboardCheck size={16} />}
                  Validar & Reconciliar Inventário
                </button>
              </div>
            </div>
          </form>

          {/* Past Audits */}
          <div className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm p-5 sm:p-6 space-y-4">
            <h4 className="text-sm font-extrabold text-[#0B331E]">Auditorias Anteriores</h4>
            {audits.length === 0 ? (
              <p className="text-xs text-slate-500">
                Ainda não existem auditorias registadas para esta unidade.
              </p>
            ) : (
              <div className="space-y-3">
                {audits.map(audit => (
                  <div
                    key={audit.id}
                    className="rounded-xl border border-slate-200 p-4 bg-[#F6F9F7]/60 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-extrabold text-[#0B331E] tabular-nums">
                          {formatDateTimePT(audit.date)}
                        </span>
                        <span className="text-slate-400">•</span>
                        <span className="font-bold text-[#134E2E]">{audit.auditorName}</span>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-black tabular-nums ${
                          audit.totalVariance === 0
                            ? 'bg-emerald-100 text-emerald-800'
                            : audit.totalVariance > 0
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        Desvio total: {audit.totalVariance > 0 ? `+${audit.totalVariance}` : audit.totalVariance} un
                      </span>
                    </div>

                    {audit.notes && (
                      <p className="text-xs text-slate-600">{audit.notes}</p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {audit.items.map(it => (
                        <div
                          key={`${audit.id}_${it.collectionId}`}
                          className="bg-white rounded-lg border border-slate-200/80 px-3 py-2 text-[11px] flex items-center justify-between gap-2 tabular-nums"
                        >
                          <span className="font-bold text-[#0B331E] truncate">
                            {it.collectionName}
                          </span>
                          <span className="text-slate-600 shrink-0">
                            Arr {it.countedArrecadacao} ({it.diffArrecadacao > 0 ? `+${it.diffArrecadacao}` : it.diffArrecadacao}) · Loja {it.countedLoja} ({it.diffLoja > 0 ? `+${it.diffLoja}` : it.diffLoja})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: HISTÓRICO                                                      */}
      {/* ===================================================================== */}
      {activeSubTab === 'hm_history' && (
        <div className="space-y-5">
          {/* Filters & Undo Last Movement */}
          <div className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              <select
                value={histCollectionFilter}
                onChange={e => setHistCollectionFilter(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
              >
                <option value="todas">Todas as coleções</option>
                {collections.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={histTypeFilter}
                onChange={e => setHistTypeFilter(e.target.value as 'todos' | HappyMealMovementType)}
                className="px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
              >
                <option value="todos">Todos os movimentos</option>
                {Object.entries(MOVEMENT_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>

              <div>
                <select
                  value={histEmployeeFilter}
                  onChange={e => setHistEmployeeFilter(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
                >
                  <option value="todos">Todos os gerentes responsáveis</option>
                  {activeManagers.map(emp => (
                    <option key={emp.id} value={emp.name}>
                      {emp.name}
                    </option>
                  ))}
                </select>
                {activeManagers.length === 0 && (
                  <p className="mt-1 text-[10px] font-semibold text-amber-800">
                    Configure gerentes (cargo GERENTE) nas Definições da Loja.
                  </p>
                )}
              </div>
            </div>

            {latestMovement && (
              <div className="shrink-0">
                {confirmRevertLast ? (
                  <div className="flex flex-wrap items-center gap-2 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    <span className="text-[11px] font-bold text-rose-900">
                      Anular "{latestMovement.collectionName}" ({latestMovement.quantity} un)?
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleRevertLatestMovement}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black hover:bg-rose-700 cursor-pointer"
                    >
                      Confirmar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRevertLast(false)}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-600 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRevertLast(true)}
                    className="px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-extrabold hover:bg-rose-100 transition inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Undo2 size={14} />
                    Anular último movimento
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Movements Table/List */}
          <div className="bg-white rounded-2xl border border-[#134E2E]/15 shadow-sm overflow-hidden">
            {filteredMovements.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <History size={28} className="mx-auto text-slate-300" />
                <p className="text-xs font-bold text-slate-500">
                  Sem movimentos registados para os filtros selecionados.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-[#F6F9F7] border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Data / Hora</th>
                      <th className="py-3 px-3">Tipo</th>
                      <th className="py-3 px-3">Coleção</th>
                      <th className="py-3 px-3 text-right">Quantidade</th>
                      <th className="py-3 px-3">Gerente Responsável</th>
                      <th className="py-3 px-4 text-right">Stock Resultante</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredMovements.map(mov => {
                      const meta = MOVEMENT_META[mov.type];
                      return (
                        <tr key={mov.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDateTimePT(mov.date)}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-extrabold border ${meta.badge}`}
                            >
                              {meta.label}
                            </span>
                            {mov.note && (
                              <p className="text-[11px] text-slate-500 mt-1">{mov.note}</p>
                            )}
                          </td>
                          <td className="py-3 px-3 font-extrabold text-[#0B331E]">
                            {mov.collectionName}
                          </td>
                          <td className="py-3 px-3 text-right font-black text-[#0B331E] tabular-nums whitespace-nowrap">
                            {meta.prefix} {mov.quantity.toLocaleString('pt-PT')} un
                            {mov.boxes ? (
                              <span className="block text-[10px] font-semibold text-slate-500">
                                ({mov.boxes} cx)
                              </span>
                            ) : null}
                          </td>
                          <td className="py-3 px-3 font-bold text-[#134E2E]">
                            {mov.employeeName}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-slate-700 tabular-nums whitespace-nowrap">
                            Arr: {mov.stockSnapshotAfter.arrecadacao} | Loja: {mov.stockSnapshotAfter.loja}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}


      {/* ===================================================================== */}
      {/* MODAL: NOVA / EDITAR COLEÇÃO                                          */}
      {/* ===================================================================== */}
      {collectionModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B331E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#134E2E]/20 shadow-2xl max-w-lg w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#0B331E]">
                {editingCollection ? 'Editar Coleção' : 'Nova Coleção Happy Meal'}
              </h3>
              <button
                type="button"
                onClick={() => setCollectionModalOpen(false)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCollectionForm} className="space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                  Nome da Coleção
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  placeholder="Ex.: Pokémon 2026, Minecraft..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-sm font-bold text-[#0B331E]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Categoria
                  </label>
                  <select
                    value={formCategory}
                    onChange={e => setFormCategory(e.target.value as HappyMealCategory)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
                  >
                    <option value="brinquedo">Brinquedo</option>
                    <option value="livro">Livro</option>
                    <option value="outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Estado
                  </label>
                  <select
                    value={formStatus}
                    onChange={e => setFormStatus(e.target.value as HappyMealStatus)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
                  >
                    <option value="ativa">Ativa (em venda)</option>
                    <option value="proxima">Próxima (em arrecadação)</option>
                    <option value="terminada">Terminada</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Data de Início
                  </label>
                  <input
                    type="date"
                    required
                    value={formStartDate}
                    onChange={e => setFormStartDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Data de Fim
                  </label>
                  <input
                    type="date"
                    required
                    value={formEndDate}
                    onChange={e => setFormEndDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Unidades por Caixa
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formUnitsPerBox}
                    onChange={e => setFormUnitsPerBox(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-sm font-black text-[#0B331E] tabular-nums"
                  />
                </div>

                {!editingCollection && (
                  <div>
                    <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                      Stock Inicial Arrecadação (un)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formInitialStockArr}
                      onChange={e => setFormInitialStockArr(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-sm font-black text-[#0B331E] tabular-nums"
                    />
                  </div>
                )}
              </div>

              {!editingCollection && Number(formInitialStockArr) > 0 && (
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Gerente Responsável pela Receção Inicial
                  </label>
                  <select
                    value={formInitialResponsible}
                    onChange={e => setFormInitialResponsible(e.target.value)}
                    required
                    disabled={activeManagers.length === 0}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E] disabled:opacity-60"
                  >
                    <option value="">
                      {activeManagers.length === 0
                        ? 'Sem gerentes ativos disponíveis...'
                        : 'Selecionar gerente responsável...'}
                    </option>
                    {activeManagers.map(emp => (
                      <option key={emp.id} value={emp.name}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                  {activeManagers.length === 0 && (
                    <p className="mt-1.5 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      Configure colaboradores com o cargo <strong>GERENTE</strong> nas Definições da Loja.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                  Notas (opcional)
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={e => setFormNotes(e.target.value)}
                  placeholder="Ex.: Coleção de 8 modelos diferentes..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-semibold text-[#0B331E]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCollectionModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  {editingCollection ? 'Guardar Alterações' : 'Criar Coleção'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: ENCERRAR CAMPANHA                                              */}
      {/* ===================================================================== */}
      {closingCollection && (
        <div className="fixed inset-0 z-50 bg-[#0B331E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#134E2E]/20 shadow-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#FFFBEB] border border-[#FFC72C] text-[#0B331E]">
                  <Sparkles size={18} />
                </div>
                <h3 className="text-base font-extrabold text-[#0B331E]">
                  Encerrar Campanha
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setClosingCollection(null)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-xl bg-[#F6F9F7] border border-[#134E2E]/15 p-3.5 text-xs space-y-1">
              <div className="font-extrabold text-[#0B331E]">{closingCollection.name}</div>
              <div className="text-slate-600 tabular-nums">
                Stock teórico atual: <strong>Arr: {closingCollection.stockArrecadacao} un</strong> ·{' '}
                <strong>Loja: {closingCollection.stockLoja} un</strong>
              </div>
            </div>

            <form onSubmit={handleConfirmCloseCampaign} className="space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                  Unidades que sobraram na Loja (devolver à Arrecadação)
                </label>
                <input
                  type="number"
                  min={0}
                  max={closingCollection.stockLoja}
                  required
                  value={closingLeftoverLoja}
                  onChange={e => setClosingLeftoverLoja(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-base font-black text-[#0B331E] tabular-nums"
                />
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  Serão registadas{' '}
                  <strong className="text-[#0B331E]">
                    {Math.max(
                      0,
                      closingCollection.stockLoja -
                        Math.max(0, Math.round(Number(closingLeftoverLoja) || 0))
                    )}{' '}
                    un
                  </strong>{' '}
                  como vendidas/consumidas em Loja e{' '}
                  <strong className="text-[#134E2E]">
                    {Math.max(0, Math.round(Number(closingLeftoverLoja) || 0))} un
                  </strong>{' '}
                  devolvidas à Arrecadação.
                </p>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                  Gerente Responsável
                </label>
                <select
                  value={closingResponsible}
                  onChange={e => setClosingResponsible(e.target.value)}
                  required
                  disabled={activeManagers.length === 0}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E] disabled:opacity-60"
                >
                  <option value="">
                    {activeManagers.length === 0
                      ? 'Sem gerentes ativos disponíveis...'
                      : 'Selecionar gerente responsável...'}
                  </option>
                  {activeManagers.map(emp => (
                    <option key={emp.id} value={emp.name}>
                      {emp.name}
                    </option>
                  ))}
                </select>
                {activeManagers.length === 0 && (
                  <p className="mt-1.5 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Configure colaboradores com o cargo <strong>GERENTE</strong> nas Definições da Loja.
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClosingCollection(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#0B331E] text-[#FFC72C] text-xs font-black hover:bg-[#134E2E] shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  Confirmar Fecho
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL DE CONFIRMAÇÃO DE IMPRESSÃO APÓS ALTERAÇÃO NA ARRECADAÇÃO        */}
      {/* ===================================================================== */}
      {showPrintPrompt && (
        <div className="fixed inset-0 z-50 bg-[#0B331E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border-2 border-[#FFC72C] shadow-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#0B331E] text-[#FFC72C] flex items-center justify-center shrink-0">
                  <Printer size={20} />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0B331E]">
                    Folha da Arrecadação
                  </h3>
                  <p className="text-[11px] font-semibold text-emerald-700">
                    Atualização pronta a afixar
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPrintPrompt(false)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm font-semibold text-slate-700 leading-relaxed">
              Stock da Arrecadação atualizado com sucesso. Deseja imprimir a folha atualizada para afixar?
            </p>

            {lastArrecadacaoMovement && (
              <div className="rounded-xl bg-[#F6F9F7] border border-[#134E2E]/15 p-3 text-xs space-y-1">
                <div className="font-bold text-[#0B331E]">{lastArrecadacaoSummary}</div>
                <div className="text-slate-600 tabular-nums">
                  {formatDateTimeAtPT(lastArrecadacaoMovement.date)} · Gerente Responsável:{' '}
                  <strong>{lastArrecadacaoMovement.employeeName}</strong>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowPrintPrompt(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={handleTriggerPrint}
                className="px-5 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Printer size={15} />
                Imprimir Agora
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ===================================================================== */}
      {/* MODAL: PRÉ-VISUALIZAÇÃO DE IMPORTAÇÃO DO CALENDÁRIO HAVI              */}
      {/* ===================================================================== */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B331E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#134E2E]/20 shadow-2xl max-w-5xl w-full p-6 space-y-5 max-h-[92vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B331E]">
                  Pré-visualização — Calendário Happy Meal HAVI
                </h3>
                <p className="text-xs text-slate-500">
                  Reveja e corrija os nomes ou datas extraídas antes de confirmar a importação.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPasteModeOpen(v => !v)}
                  className="px-3 py-2 rounded-xl border border-[#134E2E]/20 bg-[#F3F8F5] text-[#0B331E] text-xs font-bold hover:bg-[#134E2E]/10 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardPaste size={14} />
                  {pasteModeOpen ? 'Ver Tabela' : 'Colar Texto / TSV'}
                </button>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {pasteModeOpen ? (
              <div className="space-y-3 flex-1 overflow-y-auto">
                <p className="text-xs font-semibold text-slate-600">
                  Cole as linhas copiadas do PDF ou Excel (cada linha com datas no formato DD-MM-YYYY a DD-MM-YYYY):
                </p>
                <textarea
                  rows={8}
                  value={pasteRawText}
                  onChange={e => setPasteRawText(e.target.value)}
                  placeholder="Ex.: Space with Crayola&#9;LPBD 9 - Vincent van Gogh&#9;30-01-2026 a 26-02-2026&#9;4"
                  className="w-full p-3.5 rounded-2xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-mono text-[#0B331E]"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleParsePastedCalendarText}
                    className="px-4 py-2.5 rounded-xl bg-[#0B331E] text-[#FFC72C] text-xs font-black hover:bg-[#134E2E] cursor-pointer"
                  >
                    Extrair Campanhas do Texto
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse min-w-[760px]">
                  <thead>
                    <tr className="bg-[#F6F9F7] border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 sticky top-0">
                      <th className="py-2.5 px-3">Coleção Happy Meal (Brinquedo)</th>
                      <th className="py-2.5 px-3">Coleção Livros</th>
                      <th className="py-2.5 px-3">Data Início</th>
                      <th className="py-2.5 px-3">Data Fim</th>
                      <th className="py-2.5 px-3 w-20 text-center">Sem.</th>
                      <th className="py-2.5 px-3 w-12" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {importDrafts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500 font-semibold">
                          Nenhuma linha para pré-visualizar. Adicione uma linha abaixo ou cole o texto da tabela.
                        </td>
                      </tr>
                    ) : (
                      importDrafts.map(draft => (
                        <tr key={draft.tempId}>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={draft.toyCollection}
                              onChange={e =>
                                setImportDrafts(prev =>
                                  prev.map(d =>
                                    d.tempId === draft.tempId
                                      ? { ...d, toyCollection: e.target.value }
                                      : d
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F6F9F7] focus:bg-white font-bold text-[#0B331E]"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={draft.bookCollection}
                              onChange={e =>
                                setImportDrafts(prev =>
                                  prev.map(d =>
                                    d.tempId === draft.tempId
                                      ? { ...d, bookCollection: e.target.value }
                                      : d
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F6F9F7] focus:bg-white font-bold text-[#0B331E]"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="date"
                              value={draft.startDate}
                              onChange={e =>
                                setImportDrafts(prev =>
                                  prev.map(d =>
                                    d.tempId === draft.tempId
                                      ? { ...d, startDate: e.target.value }
                                      : d
                                  )
                                )
                              }
                              className="px-2 py-1.5 rounded-lg border border-slate-200 bg-[#F6F9F7] font-bold text-[#0B331E]"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="date"
                              value={draft.endDate}
                              onChange={e =>
                                setImportDrafts(prev =>
                                  prev.map(d =>
                                    d.tempId === draft.tempId
                                      ? { ...d, endDate: e.target.value }
                                      : d
                                  )
                                )
                              }
                              className="px-2 py-1.5 rounded-lg border border-slate-200 bg-[#F6F9F7] font-bold text-[#0B331E]"
                            />
                          </td>
                          <td className="py-2 px-3 text-center">
                            <input
                              type="number"
                              min={1}
                              max={20}
                              value={draft.weeks}
                              onChange={e =>
                                setImportDrafts(prev =>
                                  prev.map(d =>
                                    d.tempId === draft.tempId
                                      ? { ...d, weeks: Math.max(1, Number(e.target.value) || 1) }
                                      : d
                                  )
                                )
                              }
                              className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 bg-[#F6F9F7] text-center font-black text-[#0B331E] tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setImportDrafts(prev =>
                                  prev.filter(d => d.tempId !== draft.tempId)
                                )
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 shrink-0">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPasteModeOpen(false);
                    setImportDrafts(prev => [
                      ...prev,
                      {
                        tempId: createId('draft'),
                        year: importTargetYear,
                        toyCollection: 'TBC',
                        bookCollection: 'TBC',
                        startDate: `${importTargetYear}-01-01`,
                        endDate: `${importTargetYear}-01-28`,
                        weeks: 4,
                        orderedToys: 0,
                        orderedBooks: 0,
                      },
                    ]);
                  }}
                  className="px-3 py-2 rounded-xl border border-[#134E2E]/20 bg-[#F3F8F5] text-[#0B331E] text-xs font-bold hover:bg-[#134E2E]/10 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={14} /> Adicionar Linha
                </button>
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B331E]">
                  <span>Ano:</span>
                  <input
                    type="number"
                    min={2024}
                    max={2035}
                    value={importTargetYear}
                    onChange={e => setImportTargetYear(Number(e.target.value) || currentYear)}
                    className="w-20 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-[#F6F9F7] font-black text-center tabular-nums"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={saving || importDrafts.length === 0}
                  onClick={handleConfirmImportCalendar}
                  className="px-5 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  Confirmar Importação ({importDrafts.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: ADICIONAR CAMPANHA MANUAL AO CALENDÁRIO                        */}
      {/* ===================================================================== */}
      {manualCalModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B331E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#134E2E]/20 shadow-2xl max-w-lg w-full p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#0B331E]">
                Adicionar Campanha Manual
              </h3>
              <button
                type="button"
                onClick={() => setManualCalModalOpen(false)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveManualCampaign} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Coleção Brinquedos
                  </label>
                  <input
                    type="text"
                    required
                    value={manualToyName}
                    onChange={e => setManualToyName(e.target.value)}
                    placeholder="Ex.: Space with Crayola"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-bold text-[#0B331E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Coleção Livros
                  </label>
                  <input
                    type="text"
                    value={manualBookName}
                    onChange={e => setManualBookName(e.target.value)}
                    placeholder="Ex.: LPBD 9 ou TBC"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] focus:bg-white focus:border-[#134E2E] outline-none text-xs font-bold text-[#0B331E]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Data Início
                  </label>
                  <input
                    type="date"
                    required
                    value={manualStartDate}
                    onChange={e => setManualStartDate(e.target.value)}
                    className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Data Fim
                  </label>
                  <input
                    type="date"
                    required
                    value={manualEndDate}
                    onChange={e => setManualEndDate(e.target.value)}
                    className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-bold text-[#0B331E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Semanas
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={manualWeeks}
                    onChange={e => setManualWeeks(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-xs font-black text-[#0B331E] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Encomenda Brinquedos (un)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={manualOrderedToys}
                    onChange={e => setManualOrderedToys(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-sm font-black text-[#0B331E] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#0B331E] mb-1">
                    Encomenda Livros (un)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={manualOrderedBooks}
                    onChange={e => setManualOrderedBooks(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F6F9F7] text-sm font-black text-[#0B331E] tabular-nums"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualCalModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#FFC72C] text-[#0B331E] text-xs font-black hover:bg-[#E5B01B] shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  Guardar Campanha
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>

    {/* ======================================================================= */}
    {/* FOLHA A4 DEDICADA À IMPRESSÃO (hidden print:block)                      */}
    {/* ======================================================================= */}
    <div className="hidden print:block bg-white text-black p-6 max-w-[210mm] mx-auto">
      {/* Cabeçalho */}
      <header className="border-b-2 border-black pb-4 mb-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-neutral-700">
            {restaurantName || restaurantId}
          </p>
          <h1 className="text-2xl font-black tracking-tight uppercase mt-1">
            CONTROLO DE STOCK — ARRECADAÇÃO HAPPY MEAL
          </h1>
        </div>
        <div className="text-right text-[11px] tabular-nums shrink-0">
          <div className="font-bold uppercase text-neutral-600">Emissão</div>
          <div className="font-extrabold">{formatDateTimeAtPT(new Date().toISOString())}</div>
        </div>
      </header>

      {/* Caixa de Carimbo / Responsabilidade */}
      <section className="border-2 border-black rounded-md p-4 mb-6 bg-neutral-50">
        <div className="text-[11px] font-black uppercase tracking-wider border-b border-black pb-1.5 mb-3">
          Registo de Atualização &amp; Responsabilidade Nominal
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs">
          <div>
            <span className="block text-[10px] font-bold uppercase text-neutral-600">
              Última Atualização
            </span>
            <span className="font-black text-sm tabular-nums">
              {lastArrecadacaoMovement
                ? formatDateTimeAtPT(lastArrecadacaoMovement.date)
                : 'Sem alterações registadas'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase text-neutral-600">
              Gerente Responsável
            </span>
            <span className="font-black text-sm">
              {lastArrecadacaoMovement?.employeeName || '—'}
            </span>
          </div>
          <div className="col-span-2">
            <span className="block text-[10px] font-bold uppercase text-neutral-600">
              Último Movimento
            </span>
            <span className="font-bold text-xs">{lastArrecadacaoSummary}</span>
          </div>
          <div className="col-span-2 pt-3 flex items-end gap-3">
            <span className="text-[11px] font-bold uppercase text-neutral-700 shrink-0">
              Rubrica:
            </span>
            <div className="flex-1 border-b border-black h-5" />
          </div>
        </div>
      </section>

      {/* Tabela de Stock Atual na Arrecadação */}
      <section className="mb-8">
        <h2 className="text-xs font-black uppercase tracking-wider mb-2">
          Stock Atual em Arrecadação
        </h2>
        <table className="w-full border-collapse border border-black text-xs">
          <thead>
            <tr className="bg-neutral-200 text-black">
              <th className="border border-black py-2 px-2.5 text-left font-black uppercase text-[10px]">
                Coleção
              </th>
              <th className="border border-black py-2 px-2 text-left font-black uppercase text-[10px]">
                Tipo
              </th>
              <th className="border border-black py-2 px-2 text-left font-black uppercase text-[10px]">
                Estado
              </th>
              <th className="border border-black py-2 px-2 text-right font-black uppercase text-[10px]">
                Caixas (aprox.)
              </th>
              <th className="border border-black py-2 px-2.5 text-right font-black uppercase text-[10px]">
                Total Unidades na Arrecadação
              </th>
              <th className="border border-black py-2 px-2.5 text-left font-black uppercase text-[10px]">
                Notas
              </th>
            </tr>
          </thead>
          <tbody>
            {printableCollections.length === 0 ? (
              <tr>
                <td colSpan={6} className="border border-black py-4 px-3 text-center font-semibold">
                  Sem coleções ativas ou com stock positivo na arrecadação.
                </td>
              </tr>
            ) : (
              printableCollections.map(col => (
                <tr key={col.id} className="break-inside-avoid">
                  <td className="border border-black py-2 px-2.5 font-extrabold">
                    {col.name}
                  </td>
                  <td className="border border-black py-2 px-2">
                    {CATEGORY_META[col.category].label}
                  </td>
                  <td className="border border-black py-2 px-2 font-semibold">
                    {STATUS_META[col.status].label}
                  </td>
                  <td className="border border-black py-2 px-2 text-right tabular-nums">
                    {formatBoxesLabel(col.stockArrecadacao, col.unitsPerBox)}
                  </td>
                  <td className="border border-black py-2 px-2.5 text-right font-black tabular-nums">
                    {col.stockArrecadacao.toLocaleString('pt-PT')} un
                  </td>
                  <td className="border border-black py-2 px-2.5 text-[11px]">
                    {col.notes || '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="bg-neutral-100">
              <td
                colSpan={4}
                className="border border-black py-2.5 px-2.5 text-right font-black uppercase text-[11px]"
              >
                Total Geral de Unidades na Arrecadação
              </td>
              <td className="border border-black py-2.5 px-2.5 text-right font-black text-sm tabular-nums">
                {printableTotalArrecadacao.toLocaleString('pt-PT')} un
              </td>
              <td className="border border-black py-2.5 px-2.5" />
            </tr>
          </tfoot>
        </table>
      </section>

      {/* Rodapé da Folha */}
      <footer className="border-t-2 border-black pt-3 text-[11px] font-bold text-center">
        Substituir a folha anterior na arrecadação sempre que houver entradas, saídas ou devoluções de stock.
      </footer>
    </div>
    </>
  );
};
