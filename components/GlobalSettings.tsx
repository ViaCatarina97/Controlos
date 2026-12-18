import React, { useState, useMemo } from 'react';
import { Employee, RoleType } from '../types';
import { ROLE_COLORS, ROLE_LABELS } from '../constants';
import {
  compareManagers,
  compareStaff,
  isManagementRole,
} from '../utils/employeeSort';
import {
  Trash2,
  Users,
  ArrowLeft,
  Search,
  Plus,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
  Info,
  Lock,
} from 'lucide-react';

interface GlobalSettingsProps {
  employees: Employee[];
  setEmployees: React.Dispatch<React.SetStateAction<Employee[]>>;
  onBack: () => void;
}

export const GlobalSettings: React.FC<GlobalSettingsProps> = ({
  employees,
  setEmployees,
  onBack,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | RoleType>('ALL');
  const [draggedManagerId, setDraggedManagerId] = useState<string | null>(null);
  const [dragOverManagerId, setDragOverManagerId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingMec, setEditingMec] = useState<{ id: string; value: string } | null>(null);
  const [editingName, setEditingName] = useState<{ id: string; value: string } | null>(null);

  const commitMecanografico = (empId: string, rawVal: string) => {
    setEditingMec(prev => (prev?.id === empId ? null : prev));
    setEmployees(prev => {
      const target = prev.find(e => e.id === empId);
      if (!target || (target.mecanografico || '') === rawVal) return prev;
      return prev.map(ev => (ev.id === empId ? { ...ev, mecanografico: rawVal } : ev));
    });
  };

  const commitName = (empId: string, rawVal: string) => {
    setEditingName(prev => (prev?.id === empId ? null : prev));
    setEmployees(prev => {
      const target = prev.find(e => e.id === empId);
      if (!target) return prev;
      const hasRealName =
        rawVal.trim().length > 0 &&
        rawVal.trim().toLocaleLowerCase('pt-PT') !== 'novo colaborador';
      const nextDraft = hasRealName ? false : target.isDraft ?? true;
      if (target.name === rawVal && target.isDraft === nextDraft) return prev;
      return prev.map(ev =>
        ev.id === empId ? { ...ev, name: rawVal, isDraft: nextDraft } : ev
      );
    });
  };

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: employees.length };
    employees.forEach(e => {
      counts[e.role] = (counts[e.role] || 0) + 1;
    });
    return counts;
  }, [employees]);

  const orderedAllManagers = useMemo(() => {
    return employees.filter(e => isManagementRole(e.role)).sort(compareManagers);
  }, [employees]);

  const fixedTopCount = useMemo(
    () => orderedAllManagers.filter(m => m.role === 'GERENTE_RESTAURANTE').length,
    [orderedAllManagers]
  );

  const managerPositionMap = useMemo(() => {
    const map = new Map<string, number>();
    orderedAllManagers.forEach((m, idx) => map.set(m.id, idx + 1));
    return map;
  }, [orderedAllManagers]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearchActive = normalizedQuery.length > 0;
  const canReorderManagers = !isSearchActive;

  const matchesSearch = (e: Employee): boolean => {
    if (!normalizedQuery) return true;
    return (
      e.name.toLowerCase().includes(normalizedQuery) ||
      (e.mecanografico || '').toLowerCase().includes(normalizedQuery)
    );
  };

  const isManagementFilter = roleFilter === 'GERENTE' || roleFilter === 'GERENTE_RESTAURANTE';

  const filteredManagers = useMemo(() => {
    if (roleFilter !== 'ALL' && !isManagementFilter) return [];
    return orderedAllManagers.filter(e => {
      if (roleFilter === 'GERENTE_RESTAURANTE' && e.role !== 'GERENTE_RESTAURANTE') return false;
      return matchesSearch(e);
    });
  }, [orderedAllManagers, roleFilter, isManagementFilter, normalizedQuery]);

  const filteredStaff = useMemo(() => {
    if (isManagementFilter) return [];
    return employees
      .filter(e => {
        if (isManagementRole(e.role)) return false;
        if (roleFilter !== 'ALL' && e.role !== roleFilter) return false;
        return matchesSearch(e);
      })
      .sort(compareStaff);
  }, [employees, roleFilter, isManagementFilter, normalizedQuery]);

  const showManagersSection = roleFilter === 'ALL' || isManagementFilter;
  const showStaffSection = roleFilter === 'ALL' || !isManagementFilter;

  const commitManagerOrder = (nextOrderedManagers: Employee[]) => {
    const normalized = [...nextOrderedManagers].sort((a, b) => {
      const isRestA = a.role === 'GERENTE_RESTAURANTE';
      const isRestB = b.role === 'GERENTE_RESTAURANTE';
      if (isRestA !== isRestB) return isRestA ? -1 : 1;
      return 0;
    });
    const orderMap = new Map<string, number>();
    normalized.forEach((m, idx) => {
      orderMap.set(m.id, idx + 1);
    });
    setEmployees(prev =>
      prev.map(emp => {
        if (!isManagementRole(emp.role)) return emp;
        const nextOrder = orderMap.get(emp.id);
        if (nextOrder === undefined || emp.hierarchyOrder === nextOrder) return emp;
        return { ...emp, hierarchyOrder: nextOrder };
      })
    );
  };

  const moveManagerByDelta = (managerId: string, delta: -1 | 1) => {
    if (!canReorderManagers) return;
    const fromIdx = orderedAllManagers.findIndex(m => m.id === managerId);
    if (fromIdx < 0) return;
    if (orderedAllManagers[fromIdx].role === 'GERENTE_RESTAURANTE') return;
    const toIdx = fromIdx + delta;
    if (toIdx < fixedTopCount || toIdx >= orderedAllManagers.length) return;
    const nextList = [...orderedAllManagers];
    const [moved] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, moved);
    commitManagerOrder(nextList);
  };

  const moveManagerToTarget = (sourceId: string, targetId: string) => {
    if (!canReorderManagers || sourceId === targetId) return;
    const fromIdx = orderedAllManagers.findIndex(m => m.id === sourceId);
    const rawToIdx = orderedAllManagers.findIndex(m => m.id === targetId);
    if (fromIdx < 0 || rawToIdx < 0) return;
    if (orderedAllManagers[fromIdx].role === 'GERENTE_RESTAURANTE') return;
    const toIdx = Math.max(fixedTopCount, rawToIdx);
    if (fromIdx === toIdx) return;
    const nextList = [...orderedAllManagers];
    const [moved] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, moved);
    commitManagerOrder(nextList);
  };

  const handleRoleChange = (empId: string, nextRole: RoleType) => {
    setEmployees(prev => {
      const target = prev.find(e => e.id === empId);
      if (!target || target.role === nextRole) return prev;

      const updatedList = prev.map(ev => {
        if (ev.id !== empId) return ev;
        if (!isManagementRole(nextRole)) {
          const { hierarchyOrder: _removed, ...rest } = ev;
          return { ...rest, role: nextRole };
        }
        if (nextRole === 'GERENTE_RESTAURANTE') {
          return { ...ev, role: nextRole, hierarchyOrder: 0 };
        }
        return { ...ev, role: nextRole, hierarchyOrder: Number.MAX_SAFE_INTEGER };
      });

      const normalizedManagers = updatedList
        .filter(e => isManagementRole(e.role))
        .sort(compareManagers);
      const orderMap = new Map<string, number>();
      normalizedManagers.forEach((m, idx) => orderMap.set(m.id, idx + 1));

      return updatedList.map(ev =>
        isManagementRole(ev.role) ? { ...ev, hierarchyOrder: orderMap.get(ev.id) } : ev
      );
    });
  };

  const handleDeleteEmployee = (empId: string) => {
    setEmployees(prev => {
      const target = prev.find(e => e.id === empId);
      const remaining = prev.filter(e => e.id !== empId);
      if (!target || !isManagementRole(target.role)) return remaining;

      const remainingManagers = remaining
        .filter(e => isManagementRole(e.role))
        .sort(compareManagers);
      const orderMap = new Map<string, number>();
      remainingManagers.forEach((m, idx) => orderMap.set(m.id, idx + 1));

      return remaining.map(ev =>
        isManagementRole(ev.role) ? { ...ev, hierarchyOrder: orderMap.get(ev.id) } : ev
      );
    });
    setConfirmDeleteId(null);
  };

  return (
    <div className="min-h-screen bg-[#F6F9F7] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#134E2E] border-b-4 border-[#FFC72C] text-white px-4 sm:px-8 h-16 flex justify-between items-center shadow-md print:hidden">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 bg-[#0B331E]/60 hover:bg-[#1D6B42] rounded-xl transition-colors text-[#FFC72C] border border-[#1A5D38]"
            title="Voltar"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="w-9 h-9 rounded-xl bg-white p-0.5 hidden sm:flex items-center justify-center overflow-hidden shadow-sm shrink-0">
            <img
              src="/assets/aistudio/image_fd9e65f5.png"
              alt="McDonald's"
              className="w-full h-full object-contain scale-110"
            />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
              Definições da Unidade &amp; Equipa
            </h1>
            <p className="text-xs text-emerald-100/80 hidden sm:block">
              Gestão centralizada de colaboradores, nº mecanográfico e cargos operacionais
            </p>
          </div>
        </div>
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-[#0B331E] bg-[#FFC72C] hover:bg-[#E5B01B] transition-colors px-3.5 py-2 rounded-xl font-black text-xs shadow-sm"
        >
          Voltar ao Menu Principal
        </button>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-8 space-y-6 animate-fade-in">
        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { key: 'ALL', label: 'Total Equipa', count: roleCounts.ALL || 0 },
            {
              key: 'GERENTE',
              label: 'Gerentes',
              count: (roleCounts.GERENTE || 0) + (roleCounts.GERENTE_RESTAURANTE || 0),
            },
            { key: 'TREINADOR', label: 'Treinadores', count: roleCounts.TREINADOR || 0 },
            { key: 'RP', label: 'Relações Públicas', count: roleCounts.RP || 0 },
            { key: 'FUNCIONÁRIO', label: 'Funcionários', count: roleCounts['FUNCIONÁRIO'] || 0 },
          ].map(card => {
            const active = roleFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setRoleFilter(card.key as any)}
                className={`text-left p-4 rounded-2xl border transition-all ${
                  active
                    ? 'bg-[#134E2E] text-white border-[#134E2E] shadow-sm ring-2 ring-[#FFC72C]'
                    : 'bg-white text-[#0B331E] border-[#134E2E]/15 hover:border-[#134E2E]/40'
                }`}
              >
                <span
                  className={`text-[11px] font-semibold block ${
                    active ? 'text-[#FFC72C]' : 'text-slate-500'
                  }`}
                >
                  {card.label}
                </span>
                <span className="text-2xl font-extrabold tabular-nums mt-1 block">{card.count}</span>
              </button>
            );
          })}
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden p-4 sm:p-6 space-y-6">
          <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4">
            <div className="relative flex-1 max-w-md">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                placeholder="Pesquisar colaborador por nome ou nº mecanográfico..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:bg-white focus:border-slate-900"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                if (roleFilter === 'GERENTE') setRoleFilter('ALL');
                setEmployees(prev => [
                  {
                    id: crypto.randomUUID(),
                    name: 'Novo Colaborador',
                    role: 'FUNCIONÁRIO',
                    isActive: true,
                    mecanografico: '',
                    isDraft: true,
                  },
                  ...prev,
                ]);
              }}
              className="bg-slate-900 text-white px-5 py-2.5 rounded-xl font-bold hover:bg-slate-800 transition-all shadow-sm flex items-center justify-center gap-2 text-xs shrink-0"
            >
              <Plus size={16} /> Adicionar Colaborador
            </button>
          </div>

          {/* SECÇÃO 1 (TOPO): EQUIPA DE GESTÃO (role === 'GERENTE') */}
          {showManagersSection && (
            <section className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#0B331E] text-[#FFC72C] flex items-center justify-center shrink-0">
                    <ShieldCheck size={17} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-extrabold text-[#0B331E] tracking-tight">
                        Equipa de Gestão
                      </h2>
                      <span className="px-2 py-0.5 rounded-md bg-[#F3F8F5] text-[#134E2E] border border-[#134E2E]/15 text-[11px] font-black tabular-nums">
                        {filteredManagers.length}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Gerente de Loja ocupa sempre o 1º lugar; os restantes gerentes podem ser reordenados conforme a progressão
                    </p>
                  </div>
                </div>

                {isSearchActive && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                    <Info size={13} className="shrink-0 text-amber-700" />
                    Reordenação desativada durante a pesquisa
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#134E2E]/20">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F3F8F5] border-b border-[#134E2E]/15 text-[#0B331E]/80 font-bold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-3 w-36">Hierarquia</th>
                      <th className="py-3 px-4 w-36">Nº Mecanog.</th>
                      <th className="py-3 px-4">Nome do Gerente</th>
                      <th className="py-3 px-4 w-60">Cargo / Função</th>
                      <th className="py-3 px-4 w-24 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredManagers.map(emp => {
                      const isRestaurantManager = emp.role === 'GERENTE_RESTAURANTE';
                      const rank = isRestaurantManager ? 1 : managerPositionMap.get(emp.id) || 1;
                      const fullIdx = orderedAllManagers.findIndex(m => m.id === emp.id);
                      const rowDraggable = canReorderManagers && !isRestaurantManager;
                      const isFirst = isRestaurantManager || fullIdx <= fixedTopCount;
                      const isLast =
                        isRestaurantManager || fullIdx === orderedAllManagers.length - 1;
                      const isDragOver =
                        !isRestaurantManager &&
                        dragOverManagerId === emp.id &&
                        draggedManagerId !== emp.id;

                      return (
                        <tr
                          key={emp.id}
                          draggable={rowDraggable}
                          onDragStart={e => {
                            if (!rowDraggable) return;
                            setDraggedManagerId(emp.id);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', emp.id);
                          }}
                          onDragOver={e => {
                            if (!rowDraggable || !draggedManagerId) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverManagerId !== emp.id) {
                              setDragOverManagerId(emp.id);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverManagerId === emp.id) {
                              setDragOverManagerId(null);
                            }
                          }}
                          onDrop={e => {
                            e.preventDefault();
                            if (!rowDraggable) return;
                            const sourceId =
                              draggedManagerId || e.dataTransfer.getData('text/plain');
                            if (sourceId) {
                              moveManagerToTarget(sourceId, emp.id);
                            }
                            setDraggedManagerId(null);
                            setDragOverManagerId(null);
                          }}
                          onDragEnd={() => {
                            setDraggedManagerId(null);
                            setDragOverManagerId(null);
                          }}
                          className={`transition-colors group ${
                            isDragOver
                              ? 'bg-amber-50/90 ring-2 ring-inset ring-[#FFC72C]'
                              : draggedManagerId === emp.id
                              ? 'opacity-50 bg-slate-50'
                              : isRestaurantManager
                              ? 'bg-[#FFFBEB]/60 hover:bg-[#FFFBEB]'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {isRestaurantManager ? (
                                <span
                                  className="p-1 rounded-md text-amber-700"
                                  title="Gerente de Loja é sempre o nº 1 da hierarquia"
                                >
                                  <Lock size={14} />
                                </span>
                              ) : (
                                <span
                                  className={`p-1 rounded-md text-slate-400 ${
                                    rowDraggable
                                      ? 'cursor-grab active:cursor-grabbing hover:bg-slate-100 hover:text-[#0B331E]'
                                      : 'opacity-35 cursor-not-allowed'
                                  }`}
                                  title={
                                    rowDraggable
                                      ? 'Arrastar para reordenar'
                                      : 'Limpe a pesquisa para reordenar'
                                  }
                                >
                                  <GripVertical size={15} />
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center justify-center min-w-[2rem] px-1.5 py-0.5 rounded-md font-black text-[11px] tabular-nums ${
                                  isRestaurantManager
                                    ? 'bg-[#FFC72C] text-[#0B331E]'
                                    : 'bg-[#0B331E] text-[#FFC72C]'
                                }`}
                              >
                                {rank}º
                              </span>
                              <div className="inline-flex items-center gap-0.5 ml-0.5">
                                <button
                                  type="button"
                                  disabled={!rowDraggable || isFirst}
                                  onClick={() => moveManagerByDelta(emp.id, -1)}
                                  title={
                                    isRestaurantManager
                                      ? 'Posição fixa no nº 1'
                                      : 'Subir na hierarquia'
                                  }
                                  className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-[#F3F8F5] hover:text-[#0B331E] hover:border-[#134E2E]/30 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                >
                                  <ArrowUp size={13} />
                                </button>
                                <button
                                  type="button"
                                  disabled={!rowDraggable || isLast}
                                  onClick={() => moveManagerByDelta(emp.id, 1)}
                                  title={
                                    isRestaurantManager
                                      ? 'Posição fixa no nº 1'
                                      : 'Descer na hierarquia'
                                  }
                                  className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-[#F3F8F5] hover:text-[#0B331E] hover:border-[#134E2E]/30 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                >
                                  <ArrowDown size={13} />
                                </button>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <input
                              type="text"
                              placeholder="Nº"
                              value={
                                editingMec?.id === emp.id
                                  ? editingMec.value
                                  : emp.mecanografico || ''
                              }
                              onFocus={() =>
                                setEditingMec({ id: emp.id, value: emp.mecanografico || '' })
                              }
                              onChange={e =>
                                setEditingMec({ id: emp.id, value: e.target.value })
                              }
                              onBlur={e => commitMecanografico(emp.id, e.currentTarget.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                              }}
                              className="w-full font-mono tabular-nums font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 focus:bg-white outline-none"
                            />
                          </td>
                          <td className="py-2.5 px-4">
                            <input
                              type="text"
                              value={editingName?.id === emp.id ? editingName.value : emp.name}
                              onFocus={() => setEditingName({ id: emp.id, value: emp.name })}
                              onChange={e =>
                                setEditingName({ id: emp.id, value: e.target.value })
                              }
                              onBlur={e => commitName(emp.id, e.currentTarget.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                              }}
                              className="w-full font-semibold text-slate-900 bg-transparent hover:bg-slate-50 border border-transparent hover:border-slate-200 focus:border-slate-900 focus:bg-white rounded-lg px-3 py-1.5 outline-none transition-colors"
                            />
                          </td>
                          <td className="py-2.5 px-4">
                            <select
                              value={emp.role}
                              onChange={e =>
                                handleRoleChange(emp.id, e.target.value as RoleType)
                              }
                              className={`w-full font-semibold text-xs px-3 py-1.5 rounded-lg border bg-white focus:border-slate-900 outline-none text-slate-800 ${ROLE_COLORS[emp.role]}`}
                            >
                              {Object.entries(ROLE_LABELS).map(([k, l]) => (
                                <option key={k} value={k}>
                                  {l}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            {confirmDeleteId === emp.id ? (
                              <div className="inline-flex items-center gap-1 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEmployee(emp.id)}
                                  className="text-[10px] font-black text-rose-700 hover:underline"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-[10px] font-bold text-slate-500"
                                >
                                  ✕
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(emp.id)}
                                className="text-slate-300 group-hover:text-slate-400 hover:!text-rose-600 p-1.5 hover:bg-rose-50 rounded-lg transition-all"
                                title="Remover Colaborador"
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredManagers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-8 text-center font-medium text-slate-400">
                          {isSearchActive
                            ? 'Nenhum gerente corresponde à pesquisa.'
                            : 'Ainda não existem colaboradores com o cargo Gerente.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* SECÇÃO 2 (INFERIOR): EQUIPA DE COLABORADORES (ORDEM POR Nº MECANOGRÁFICO) */}
          {showStaffSection && (
            <section className="space-y-3">
              <div className="flex items-center gap-2.5 px-1">
                <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Users size={17} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-extrabold text-slate-900 tracking-tight">
                      Equipa de Colaboradores
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-black tabular-nums">
                      {filteredStaff.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Ordenação automática crescente por Nº Mecanográfico (registos sem número no fim por ordem alfabética)
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-4 w-36">Nº Mecanog.</th>
                      <th className="py-3 px-4">Nome do Colaborador</th>
                      <th className="py-3 px-4 w-60">Cargo / Função</th>
                      <th className="py-3 px-4 w-24 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredStaff.map(emp => (
                      <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors group">
                        <td className="py-2.5 px-4">
                          <input
                            type="text"
                            placeholder="Nº"
                            value={
                              editingMec?.id === emp.id
                                ? editingMec.value
                                : emp.mecanografico || ''
                            }
                            onFocus={() =>
                              setEditingMec({ id: emp.id, value: emp.mecanografico || '' })
                            }
                            onChange={e =>
                              setEditingMec({ id: emp.id, value: e.target.value })
                            }
                            onBlur={e => commitMecanografico(emp.id, e.currentTarget.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            className="w-full font-mono tabular-nums font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 focus:bg-white outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text"
                            value={editingName?.id === emp.id ? editingName.value : emp.name}
                            onFocus={() => setEditingName({ id: emp.id, value: emp.name })}
                            onChange={e =>
                              setEditingName({ id: emp.id, value: e.target.value })
                            }
                            onBlur={e => commitName(emp.id, e.currentTarget.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            className="w-full font-semibold text-slate-900 bg-transparent hover:bg-slate-50 border border-transparent hover:border-slate-200 focus:border-slate-900 focus:bg-white rounded-lg px-3 py-1.5 outline-none transition-colors"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <select
                            value={emp.role}
                            onChange={e =>
                              handleRoleChange(emp.id, e.target.value as RoleType)
                            }
                            className={`w-full font-semibold text-xs px-3 py-1.5 rounded-lg border bg-white focus:border-slate-900 outline-none text-slate-800 ${ROLE_COLORS[emp.role]}`}
                          >
                            {Object.entries(ROLE_LABELS).map(([k, l]) => (
                              <option key={k} value={k}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {confirmDeleteId === emp.id ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200">
                              <button
                                type="button"
                                onClick={() => handleDeleteEmployee(emp.id)}
                                className="text-[10px] font-black text-rose-700 hover:underline"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[10px] font-bold text-slate-500"
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(emp.id)}
                              className="text-slate-300 group-hover:text-slate-400 hover:!text-rose-600 p-1.5 hover:bg-rose-50 rounded-lg transition-all"
                              title="Remover Colaborador"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredStaff.length === 0 && (
                      <tr>
                        <td colSpan={4} className="p-8 text-center font-medium text-slate-400">
                          Nenhum colaborador corresponde aos filtros selecionados.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};

