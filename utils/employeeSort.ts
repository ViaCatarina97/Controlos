import { Employee, RoleType } from '../types';

/**
 * Extrai a parte numérica de um nº mecanográfico para ordenação numérica natural
 * (ex.: "353" < "689" < "1069"). Registos vazios ou sem dígitos devolvem `null`.
 */
export const parseMecanograficoNumber = (val?: string): number | null => {
  const trimmed = (val || '').trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D+/g, '');
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) ? num : null;
};

/**
 * Identifica se o cargo pertence à Equipa de Gestão
 * (Gerente de Loja ou Gerente).
 */
export const isManagementRole = (role: RoleType | string): boolean =>
  role === 'GERENTE_RESTAURANTE' || role === 'GERENTE';

/**
 * Compara dois colaboradores por nº mecanográfico numérico crescente
 * (registos sem número ficam no fim) e, em empate, por ordem alfabética (pt).
 */
export const compareByMecanograficoThenName = (a: Employee, b: Employee): number => {
  const numA = parseMecanograficoNumber(a.mecanografico);
  const numB = parseMecanograficoNumber(b.mecanografico);
  if (numA !== null && numB !== null) {
    if (numA !== numB) return numA - numB;
    const rawCmp = (a.mecanografico || '')
      .trim()
      .localeCompare((b.mecanografico || '').trim(), 'pt', { numeric: true });
    if (rawCmp !== 0) return rawCmp;
  } else if (numA !== null || numB !== null) {
    return numA !== null ? -1 : 1;
  }
  return a.name.localeCompare(b.name, 'pt', { sensitivity: 'base' });
};

/**
 * Compara dois elementos da Equipa de Gestão:
 * - Gerente de Loja (`GERENTE_RESTAURANTE`) fica sempre em 1º lugar.
 * - Rascunhos em edição (`isDraft`) mantêm-se no topo dentro do grupo.
 * - `hierarchyOrder` crescente (registos sem ordem definida ficam após os ordenados).
 * - Empates ou ausência de `hierarchyOrder` desempatam por nº mecanográfico numérico e nome.
 */
export const compareManagers = (a: Employee, b: Employee): number => {
  const isRestMgrA = a.role === 'GERENTE_RESTAURANTE';
  const isRestMgrB = b.role === 'GERENTE_RESTAURANTE';
  if (isRestMgrA !== isRestMgrB) return isRestMgrA ? -1 : 1;
  if (Boolean(a.isDraft) !== Boolean(b.isDraft)) return a.isDraft ? -1 : 1;
  const hasOrderA = typeof a.hierarchyOrder === 'number' && Number.isFinite(a.hierarchyOrder);
  const hasOrderB = typeof b.hierarchyOrder === 'number' && Number.isFinite(b.hierarchyOrder);
  if (hasOrderA && hasOrderB) {
    if (a.hierarchyOrder! !== b.hierarchyOrder!) {
      return a.hierarchyOrder! - b.hierarchyOrder!;
    }
  } else if (hasOrderA !== hasOrderB) {
    return hasOrderA ? -1 : 1;
  }
  return compareByMecanograficoThenName(a, b);
};

/**
 * Compara dois colaboradores fora da Equipa de Gestão:
 * rascunhos no topo, seguidos de nº mecanográfico numérico crescente e nome alfabético.
 */
export const compareStaff = (a: Employee, b: Employee): number => {
  if (Boolean(a.isDraft) !== Boolean(b.isDraft)) return a.isDraft ? -1 : 1;
  return compareByMecanograficoThenName(a, b);
};

/**
 * Ordena uma lista de colaboradores seguindo as regras das Definições da Unidade & Equipa:
 * 1. Equipa de Gestão (`GERENTE_RESTAURANTE` em 1º, depois `GERENTE` por `hierarchyOrder` crescente).
 * 2. Restantes colaboradores ordenados por nº mecanográfico numérico crescente (sem nº no fim, por nome).
 */
export const sortEmployeesByHierarchy = (list: Employee[]): Employee[] => {
  if (!Array.isArray(list) || list.length <= 1) return [...(list || [])];
  const managers: Employee[] = [];
  const staff: Employee[] = [];
  for (const emp of list) {
    if (isManagementRole(emp.role)) {
      managers.push(emp);
    } else {
      staff.push(emp);
    }
  }
  managers.sort(compareManagers);
  staff.sort(compareStaff);
  return [...managers, ...staff];
};
