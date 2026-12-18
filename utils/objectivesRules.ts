import { ObjectiveCheckpoint, ObjectiveCriterion, ObjectiveGoal, ObjectiveResultStatus } from '../types';

export interface MilestoneOption {
  id: string;
  label: string;
  shortLabel: string;
}

export const UNIT_MILESTONES: MilestoneOption[] = [
  { id: 'week-1', label: 'Semana 1', shortLabel: 'Sem 1' },
  { id: 'week-2', label: 'Semana 2', shortLabel: 'Sem 2' },
  { id: 'fortnight', label: 'Quinzena', shortLabel: 'Quinzena' },
  { id: 'week-3', label: 'Semana 3', shortLabel: 'Sem 3' },
  { id: 'week-4', label: 'Semana 4', shortLabel: 'Sem 4' },
  { id: 'month', label: 'Mês', shortLabel: 'Mês' },
];

export const STATUS_OPTIONS: ObjectiveResultStatus[] = [
  'Superado',
  'Atingido',
  'Próximo',
  'Não Atingido',
];

export interface ResolvedKpiRule {
  direction: 'lower' | 'higher';
  superadoDelta: number;
  atingidoOffset: number;
  nearDelta: number;
  comparisonMode: 'target' | 'theoretical' | 'manual';
  isDefault: boolean;
}

export const normalizeMetricKey = (metric: string): string =>
  String(metric ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

const BUILTIN_RULES: Record<string, Omit<ResolvedKpiRule, 'isDefault'>> = {
  r2pdia: { direction: 'lower', superadoDelta: 10, atingidoOffset: 0, nearDelta: 10, comparisonMode: 'target' },
  r2php: { direction: 'lower', superadoDelta: 10, atingidoOffset: 0, nearDelta: 10, comparisonMode: 'target' },
  deliveryrtime: { direction: 'lower', superadoDelta: 0.5, atingidoOffset: 0, nearDelta: 1.0, comparisonMode: 'target' },
  deliveryttime: { direction: 'lower', superadoDelta: 2, atingidoOffset: 0, nearDelta: 3, comparisonMode: 'target' },
  deliveryexatidao: { direction: 'lower', superadoDelta: 0.3, atingidoOffset: 0, nearDelta: 0.3, comparisonMode: 'target' },
  deliverycsat: { direction: 'higher', superadoDelta: 0.2, atingidoOffset: 0, nearDelta: 0.2, comparisonMode: 'target' },
  csat: { direction: 'higher', superadoDelta: 0.2, atingidoOffset: 0, nearDelta: 0.2, comparisonMode: 'target' },
  mdo: { direction: 'lower', superadoDelta: 0.3, atingidoOffset: 0, nearDelta: 0.3, comparisonMode: 'target' },
  staffing: { direction: 'lower', superadoDelta: 5, atingidoOffset: 0, nearDelta: 5, comparisonMode: 'target' },
  projecoes: { direction: 'lower', superadoDelta: 5, atingidoOffset: 0, nearDelta: 7.5, comparisonMode: 'target' },
  projecao: { direction: 'lower', superadoDelta: 5, atingidoOffset: 0, nearDelta: 7.5, comparisonMode: 'target' },
  food: { direction: 'lower', superadoDelta: 0.10, atingidoOffset: 0.04, nearDelta: 0.15, comparisonMode: 'theoretical' },
  custocomida: { direction: 'lower', superadoDelta: 0.10, atingidoOffset: 0.04, nearDelta: 0.15, comparisonMode: 'theoretical' },
  paper: { direction: 'lower', superadoDelta: 0.05, atingidoOffset: 0.03, nearDelta: 0.10, comparisonMode: 'theoretical' },
  custopapel: { direction: 'lower', superadoDelta: 0.05, atingidoOffset: 0.03, nearDelta: 0.10, comparisonMode: 'theoretical' },
  perdas: { direction: 'lower', superadoDelta: 0.05, atingidoOffset: 0, nearDelta: 0.10, comparisonMode: 'target' },
  aols: { direction: 'higher', superadoDelta: 3, atingidoOffset: 0, nearDelta: 5, comparisonMode: 'target' },
  ops: { direction: 'lower', superadoDelta: 200, atingidoOffset: 0, nearDelta: 100, comparisonMode: 'target' },
  turnover: { direction: 'lower', superadoDelta: 0.5, atingidoOffset: 0, nearDelta: 1.0, comparisonMode: 'target' },
  ocmrest: { direction: 'higher', superadoDelta: 2, atingidoOffset: 0, nearDelta: 2, comparisonMode: 'target' },
  ocm: { direction: 'higher', superadoDelta: 2, atingidoOffset: 0, nearDelta: 2, comparisonMode: 'target' },
  qualitativo: { direction: 'higher', superadoDelta: 0, atingidoOffset: 0, nearDelta: 0, comparisonMode: 'manual' },
  extras: { direction: 'higher', superadoDelta: 0, atingidoOffset: 0, nearDelta: 0, comparisonMode: 'manual' },
};

export function getDefaultRuleForMetric(metric: string): ResolvedKpiRule {
  const key = normalizeMetricKey(metric);
  if (BUILTIN_RULES[key]) {
    return { ...BUILTIN_RULES[key], isDefault: true };
  }
  if (key.includes('food') || key.includes('comida')) {
    return { ...BUILTIN_RULES.food, isDefault: true };
  }
  if (key.includes('paper') || key.includes('papel')) {
    return { ...BUILTIN_RULES.paper, isDefault: true };
  }
  if (key.includes('qualitativo')) {
    return { ...BUILTIN_RULES.qualitativo, isDefault: true };
  }
  if (key.includes('extra')) {
    return { ...BUILTIN_RULES.extras, isDefault: true };
  }
  if (key.includes('csat')) {
    return { ...BUILTIN_RULES.deliverycsat, isDefault: true };
  }
  if (key.includes('aol')) {
    return { ...BUILTIN_RULES.aols, isDefault: true };
  }
  if (key.includes('ocm')) {
    return { ...BUILTIN_RULES.ocmrest, isDefault: true };
  }
  return {
    direction: 'lower',
    superadoDelta: 0,
    atingidoOffset: 0,
    nearDelta: 0,
    comparisonMode: 'target',
    isDefault: false,
  };
}

export function resolveKpiRule(metric: string, customCriterion?: ObjectiveCriterion): ResolvedKpiRule {
  const builtin = getDefaultRuleForMetric(metric);
  if (!customCriterion) return builtin;
  return {
    direction: customCriterion.direction || builtin.direction,
    superadoDelta: Number.isFinite(Number(customCriterion.superadoDelta))
      ? Math.max(0, Number(customCriterion.superadoDelta))
      : builtin.superadoDelta,
    atingidoOffset: customCriterion.atingidoOffset !== undefined && Number.isFinite(Number(customCriterion.atingidoOffset))
      ? Number(customCriterion.atingidoOffset)
      : builtin.atingidoOffset,
    nearDelta: Number.isFinite(Number(customCriterion.nearDelta))
      ? Math.max(0, Number(customCriterion.nearDelta))
      : builtin.nearDelta,
    comparisonMode: customCriterion.comparisonMode || builtin.comparisonMode,
    isDefault: false,
  };
}

export const isTheoreticalMetric = (metric: string, customCriterion?: ObjectiveCriterion): boolean =>
  resolveKpiRule(metric, customCriterion).comparisonMode === 'theoretical';

export const isManualMetric = (metric: string, customCriterion?: ObjectiveCriterion): boolean =>
  resolveKpiRule(metric, customCriterion).comparisonMode === 'manual';

export const roundPoints = (value: number): number => Math.round(value * 100) / 100;

export function calculateStatusPoints(
  status: ObjectiveResultStatus | '' | undefined,
  possiblePoints: number
): number {
  const available = Number(possiblePoints || 0);
  if (!status || available <= 0) return 0;
  if (status === 'Superado') return roundPoints(available);
  if (status === 'Atingido') return roundPoints(available * 0.75);
  if (status === 'Próximo') return roundPoints(available * 0.5);
  return 0;
}

const EPS = 1e-9;

export function classifyObjectiveCheckpoint(
  metric: string,
  checkpoint: ObjectiveCheckpoint | undefined,
  goalTarget: number | undefined,
  customCriterion?: ObjectiveCriterion
): ObjectiveResultStatus | '' {
  const rule = resolveKpiRule(metric, customCriterion);

  if (checkpoint?.manualStatusOverride || rule.comparisonMode === 'manual') {
    return checkpoint?.status || '';
  }

  const rawResult = checkpoint?.result;
  if (rawResult === undefined || rawResult === '' || !Number.isFinite(Number(rawResult))) {
    return '';
  }
  const value = Number(rawResult);

  let baseline: number | undefined;
  if (rule.comparisonMode === 'theoretical') {
    const theo = checkpoint?.theoretical !== undefined && checkpoint.theoretical !== ''
      ? Number(checkpoint.theoretical)
      : checkpoint?.target !== undefined
        ? Number(checkpoint.target)
        : goalTarget !== undefined && Number(goalTarget) !== 0
          ? Number(goalTarget)
          : undefined;
    baseline = theo;
  } else {
    const cpTarget = checkpoint?.target !== undefined ? Number(checkpoint.target) : undefined;
    baseline = cpTarget !== undefined && Number.isFinite(cpTarget)
      ? cpTarget
      : goalTarget !== undefined && Number.isFinite(Number(goalTarget))
        ? Number(goalTarget)
        : undefined;
  }

  if (baseline === undefined || !Number.isFinite(baseline)) {
    return checkpoint?.status || '';
  }

  const superado = Math.max(0, rule.superadoDelta);
  const atingidoOffset = rule.atingidoOffset || 0;
  const near = Math.max(0, rule.nearDelta);

  if (rule.direction === 'lower') {
    if (superado > 0 && value <= baseline - superado + EPS) return 'Superado';
    if (value <= baseline + atingidoOffset + EPS) return 'Atingido';
    if (value <= baseline + near + EPS) return 'Próximo';
    return 'Não Atingido';
  }

  if (superado > 0 && value >= baseline + superado - EPS) return 'Superado';
  if (value >= baseline - atingidoOffset - EPS) return 'Atingido';
  if (value >= baseline - near - EPS) return 'Próximo';
  return 'Não Atingido';
}

export interface GlobalTrafficLight {
  label: string;
  tier: 'superado' | 'atingido' | 'proximo' | 'nao-atingido' | 'pendente';
  badgeClass: string;
  cardClass: string;
  hexBg: string;
  hexText: string;
  hexBorder: string;
  dotColor: string;
}

export function getGlobalTrafficLight(percentage?: number): GlobalTrafficLight {
  if (percentage === undefined || !Number.isFinite(percentage)) {
    return {
      label: 'Sem avaliação',
      tier: 'pendente',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
      cardClass: 'border-slate-200 bg-white',
      hexBg: '#f1f5f9',
      hexText: '#475569',
      hexBorder: '#cbd5e1',
      dotColor: '#94a3b8',
    };
  }
  if (percentage >= 80) {
    return {
      label: 'Superado',
      tier: 'superado',
      badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
      cardClass: 'border-sky-300 bg-sky-50',
      hexBg: '#e0f2fe',
      hexText: '#075985',
      hexBorder: '#38bdf8',
      dotColor: '#0284c7',
    };
  }
  if (percentage >= 65) {
    return {
      label: 'Atingido',
      tier: 'atingido',
      badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      cardClass: 'border-emerald-300 bg-emerald-50',
      hexBg: '#dcfce7',
      hexText: '#166534',
      hexBorder: '#4ade80',
      dotColor: '#16a34a',
    };
  }
  if (percentage >= 50) {
    return {
      label: 'Próximo / Atenção',
      tier: 'proximo',
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
      cardClass: 'border-amber-300 bg-amber-50',
      hexBg: '#fef3c7',
      hexText: '#92400e',
      hexBorder: '#fbbf24',
      dotColor: '#d97706',
    };
  }
  return {
    label: 'Crítico / Não Atingido',
    tier: 'nao-atingido',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    cardClass: 'border-rose-300 bg-rose-50',
    hexBg: '#fee2e2',
    hexText: '#991b1b',
    hexBorder: '#f87171',
    dotColor: '#dc2626',
  };
}

export interface PeriodScoreSummary {
  earnedPoints: number;
  totalPossiblePoints: number;
  evaluatedPossiblePoints: number;
  percentage: number | undefined;
  evaluatedCount: number;
  totalCount: number;
  counts: Record<ObjectiveResultStatus, number>;
  trafficLight: GlobalTrafficLight;
}

export function getPeriodScoreSummary(
  goals: ObjectiveGoal[],
  resolveFn: (goal: ObjectiveGoal) => ObjectiveCheckpoint | undefined
): PeriodScoreSummary {
  const counts: Record<ObjectiveResultStatus, number> = {
    Superado: 0,
    Atingido: 0,
    Próximo: 0,
    'Não Atingido': 0,
  };

  let earnedPoints = 0;
  let totalPossiblePoints = 0;
  let evaluatedPossiblePoints = 0;
  let evaluatedCount = 0;

  goals.forEach(goal => {
    const possible = Math.max(0, Number(goal.possiblePoints || 0));
    totalPossiblePoints += possible;
    const cp = resolveFn(goal);
    const status = cp?.status;
    if (status) {
      counts[status] += 1;
      evaluatedCount += 1;
      evaluatedPossiblePoints += possible;
      earnedPoints += calculateStatusPoints(status, possible);
    }
  });

  const percentage =
    evaluatedCount > 0 && totalPossiblePoints > 0
      ? (earnedPoints / totalPossiblePoints) * 100
      : undefined;

  return {
    earnedPoints: roundPoints(earnedPoints),
    totalPossiblePoints: roundPoints(totalPossiblePoints),
    evaluatedPossiblePoints: roundPoints(evaluatedPossiblePoints),
    percentage,
    evaluatedCount,
    totalCount: goals.length,
    counts,
    trafficLight: getGlobalTrafficLight(percentage),
  };
}

export const formatPtNumber = (value: number | '' | undefined, maxDecimals = 2): string => {
  if (value === undefined || value === '' || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('pt-PT', { maximumFractionDigits: maxDecimals }).format(Number(value));
};

export function describeKpiRuleText(
  metric: string,
  target: number | undefined,
  customCriterion?: ObjectiveCriterion
): string {
  const rule = resolveKpiRule(metric, customCriterion);
  if (rule.comparisonMode === 'manual') {
    return 'Classificação manual direta (Superado / Atingido / Próximo / Não Atingido).';
  }
  const ref = rule.comparisonMode === 'theoretical'
    ? (target && Number(target) !== 0 ? Number(target) : 25)
    : Number(target || 0);
  const labelPrefix = rule.comparisonMode === 'theoretical' ? 'Teórico ref.' : 'Objetivo';
  if (rule.comparisonMode === 'target' && (!Number.isFinite(ref) || ref === 0)) {
    return '';
  }

  const fmt = (n: number) => formatPtNumber(n, 2);
  if (rule.direction === 'lower') {
    return [
      `${labelPrefix} ${fmt(ref)}:`,
      rule.superadoDelta > 0 ? `≤ ${fmt(ref - rule.superadoDelta)} Superado` : '',
      `≤ ${fmt(ref + (rule.atingidoOffset || 0))} Atingido`,
      `≤ ${fmt(ref + rule.nearDelta)} Próximo`,
      `> ${fmt(ref + rule.nearDelta)} Não Atingido`,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  return [
    `${labelPrefix} ${fmt(ref)}:`,
    rule.superadoDelta > 0 ? `≥ ${fmt(ref + rule.superadoDelta)} Superado` : '',
    `≥ ${fmt(ref - (rule.atingidoOffset || 0))} Atingido`,
    `≥ ${fmt(ref - rule.nearDelta)} Próximo`,
    `< ${fmt(ref - rule.nearDelta)} Não Atingido`,
  ]
    .filter(Boolean)
    .join(' · ');
}
