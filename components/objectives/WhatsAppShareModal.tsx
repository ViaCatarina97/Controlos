import React, { useMemo, useRef, useState } from 'react';
import { toBlob } from 'html-to-image';
import { X, Copy, Download, Share2, CheckCircle2, Loader2 } from 'lucide-react';
import { ObjectiveCheckpoint, ObjectiveCriterion, ObjectiveGoal, ObjectiveResultStatus } from '../../types';
import {
  UNIT_MILESTONES,
  formatPtNumber,
  getPeriodScoreSummary,
  isTheoreticalMetric,
  roundPoints,
  calculateStatusPoints,
} from '../../utils/objectivesRules';

interface WhatsAppShareModalProps {
  isOpen: boolean;
  restaurantName: string;
  monthLabel: string;
  monthKeyStr: string;
  initialPeriodId: string;
  goals: ObjectiveGoal[];
  managerOptions: string[];
  resolveCheckpoint: (goal: ObjectiveGoal, checkpointId: string) => ObjectiveCheckpoint | undefined;
  findCriterion: (metric: string) => ObjectiveCriterion | undefined;
  onClose: () => void;
}

const STATUS_DOT_COLOR: Record<ObjectiveResultStatus, string> = {
  Superado: '#0284c7',
  Atingido: '#16a34a',
  Próximo: '#d97706',
  'Não Atingido': '#dc2626',
};

const STATUS_PILL_STYLE: Record<ObjectiveResultStatus, { bg: string; text: string; border: string }> = {
  Superado: { bg: '#e0f2fe', text: '#075985', border: '#7dd3fc' },
  Atingido: { bg: '#dcfce7', text: '#166534', border: '#86efac' },
  Próximo: { bg: '#fef3c7', text: '#92400e', border: '#fcd34d' },
  'Não Atingido': { bg: '#fee2e2', text: '#991b1b', border: '#fca5a5' },
};

const WhatsAppShareModal: React.FC<WhatsAppShareModalProps> = ({
  isOpen,
  restaurantName,
  monthLabel,
  monthKeyStr,
  initialPeriodId,
  goals,
  managerOptions,
  resolveCheckpoint,
  findCriterion,
  onClose,
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<string>(initialPeriodId || 'week-1');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [busyAction, setBusyAction] = useState<'copy' | 'share' | null>(null);
  const [toast, setToast] = useState<string>('');
  const cardRef = useRef<HTMLDivElement>(null);

  const filteredGoals = useMemo(() => {
    if (ownerFilter === 'ALL') return goals;
    if (ownerFilter === 'UNASSIGNED') return goals.filter(g => !g.owner);
    return goals.filter(g => g.owner === ownerFilter);
  }, [goals, ownerFilter]);

  const resolveForSelectedPeriod = (goal: ObjectiveGoal): { cp: ObjectiveCheckpoint | undefined; periodLabel?: string } => {
    if (selectedPeriod !== 'summary') {
      return { cp: resolveCheckpoint(goal, selectedPeriod) };
    }
    const orderedIds = [...UNIT_MILESTONES].reverse().map(m => m.id);
    for (const pid of orderedIds) {
      const candidate = resolveCheckpoint(goal, pid);
      if (candidate && (candidate.status || (candidate.result !== undefined && candidate.result !== ''))) {
        const milestone = UNIT_MILESTONES.find(m => m.id === pid);
        return { cp: candidate, periodLabel: milestone?.shortLabel };
      }
    }
    return { cp: undefined };
  };

  const scoreSummary = useMemo(
    () => getPeriodScoreSummary(filteredGoals, goal => resolveForSelectedPeriod(goal).cp),
    [filteredGoals, selectedPeriod, goals]
  );

  if (!isOpen) return null;

  const periodTitle =
    selectedPeriod === 'summary'
      ? 'Resumo Geral (Último Marco)'
      : UNIT_MILESTONES.find(m => m.id === selectedPeriod)?.label || selectedPeriod;

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 4000);
  };

  const generatePngBlob = async (): Promise<Blob> => {
    if (!cardRef.current) throw new Error('Cartão não disponível.');
    const blob = await toBlob(cardRef.current, {
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      cacheBust: true,
    });
    if (!blob) throw new Error('Falha ao gerar imagem PNG.');
    return blob;
  };

  const handleCopyImage = async () => {
    setBusyAction('copy');
    try {
      const blob = await generatePngBlob();
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('Imagem copiada! Cole diretamente no WhatsApp (Ctrl+V).');
      } else {
        throw new Error('Clipboard API indisponível');
      }
    } catch {
      try {
        const blob = await generatePngBlob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `objetivos-${monthKeyStr}-${selectedPeriod}.png`;
        link.click();
        URL.revokeObjectURL(url);
        showToast('O browser não permitiu copiar para a área de transferência — o PNG foi descarregado.');
      } catch {
        showToast('Não foi possível gerar a imagem.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareOrDownload = async () => {
    setBusyAction('share');
    try {
      const blob = await generatePngBlob();
      const filename = `objetivos-${monthKeyStr}-${selectedPeriod}.png`;
      const file = new File([blob], filename, { type: 'image/png' });

      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `Objetivos ${monthLabel} · ${periodTitle}`,
          text: `${restaurantName} — ${monthLabel} (${periodTitle})`,
        });
        showToast('Imagem partilhada com sucesso.');
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
        showToast('PNG descarregado com sucesso!');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showToast('Não foi possível partilhar ou descarregar a imagem.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const updatedToday = new Date().toLocaleDateString('pt-PT');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whatsapp-share-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h3 id="whatsapp-share-title" className="text-lg font-extrabold text-slate-900">
              Partilhar Cartão Visual no WhatsApp
            </h3>
            <p className="text-xs text-slate-500">
              Escolha o período e filtre por todos os KPIs ou apenas por um responsável para feedback individual.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Filter & Action Toolbar */}
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-bold text-slate-600">
              Período
              <select
                value={selectedPeriod}
                onChange={e => setSelectedPeriod(e.target.value)}
                className="mt-1 block rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
              >
                {UNIT_MILESTONES.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="summary">Resumo Geral (Último Marco)</option>
              </select>
            </label>

            <label className="text-xs font-bold text-slate-600">
              Responsável / Equipa
              <select
                value={ownerFilter}
                onChange={e => setOwnerFilter(e.target.value)}
                className="mt-1 block min-w-44 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
              >
                <option value="ALL">Todos os KPIs</option>
                <option value="EQUIPA">Apenas EQUIPA</option>
                {managerOptions.map(name => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value="UNASSIGNED">Sem responsável</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCopyImage()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#1ebe5d] disabled:opacity-50"
            >
              {busyAction === 'copy' ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}
              Copiar Imagem (Ctrl+V no WhatsApp)
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleShareOrDownload()}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
            >
              {busyAction === 'share' ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <>
                  <Share2 size={14} className="sm:hidden" />
                  <Download size={14} className="hidden sm:inline" />
                </>
              )}
              Partilhar / Descarregar PNG
            </button>
          </div>
        </div>

        {toast && (
          <div className="flex items-center gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2.5 text-xs font-bold text-emerald-900">
            <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
            <span>{toast}</span>
          </div>
        )}

        {/* Scrollable Card Preview Area */}
        <div className="flex-1 overflow-auto bg-slate-200/75 p-4 sm:p-6">
          <div className="mx-auto w-full max-w-[780px] overflow-hidden rounded-2xl shadow-lg">
            {/* Exportable DOM Node (Forced light crisp colors for WhatsApp clarity) */}
            <div
              ref={cardRef}
              style={{
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
              }}
            >
              {/* Branded Header */}
              <div
                style={{
                  backgroundColor: '#0B331E',
                  color: '#ffffff',
                  padding: '20px 24px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: '#FFC72C',
                    }}
                  >
                    Acompanhamento de Objetivos · {restaurantName || 'Restaurante'}
                  </div>
                  <div
                    style={{
                      marginTop: '4px',
                      fontSize: '22px',
                      fontWeight: 900,
                      letterSpacing: '-0.02em',
                      color: '#ffffff',
                    }}
                  >
                    {monthLabel} · {periodTitle}
                  </div>
                  {ownerFilter !== 'ALL' && (
                    <div
                      style={{
                        marginTop: '4px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#cbd5e1',
                      }}
                    >
                      Filtro: {ownerFilter === 'UNASSIGNED' ? 'Sem responsável' : ownerFilter}
                    </div>
                  )}
                </div>

                {/* Big Global Score Badge */}
                <div
                  style={{
                    backgroundColor: scoreSummary.trafficLight.hexBg,
                    color: scoreSummary.trafficLight.hexText,
                    border: `2px solid ${scoreSummary.trafficLight.hexBorder}`,
                    borderRadius: '14px',
                    padding: '10px 16px',
                    textAlign: 'right',
                    minWidth: '170px',
                  }}
                >
                  <div style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    Pontuação Global
                  </div>
                  <div style={{ fontSize: '26px', fontWeight: 900, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                    {scoreSummary.percentage !== undefined ? `${scoreSummary.percentage.toFixed(1).replace('.', ',')}%` : '—'}
                  </div>
                  <div style={{ marginTop: '2px', fontSize: '11px', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                    {formatPtNumber(scoreSummary.earnedPoints, 1)} / {formatPtNumber(scoreSummary.totalPossiblePoints, 0)} pts ·{' '}
                    {scoreSummary.trafficLight.label}
                  </div>
                </div>
              </div>

              {/* Gold accent bar */}
              <div style={{ height: '5px', backgroundColor: '#FFC72C', width: '100%' }} />

              {/* Compact High-Contrast Table */}
              <div style={{ padding: '16px 20px' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '12px',
                  }}
                >
                  <thead>
                    <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '8px 8px', textAlign: 'left', fontWeight: 800, fontSize: '10px', textTransform: 'uppercase' }}>
                        Responsável
                      </th>
                      <th style={{ padding: '8px 8px', textAlign: 'left', fontWeight: 800, fontSize: '10px', textTransform: 'uppercase' }}>
                        Tema
                      </th>
                      <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 800, fontSize: '10px', textTransform: 'uppercase' }}>
                        Objetivo
                      </th>
                      <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 800, fontSize: '10px', textTransform: 'uppercase' }}>
                        Resultado
                      </th>
                      <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 800, fontSize: '10px', textTransform: 'uppercase' }}>
                        Estado
                      </th>
                      <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 800, fontSize: '10px', textTransform: 'uppercase' }}>
                        Pontos
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGoals.map((goal, idx) => {
                      const { cp, periodLabel } = resolveForSelectedPeriod(goal);
                      const criterion = findCriterion(goal.metric);
                      const usesTheo = isTheoreticalMetric(goal.metric, criterion);
                      const objectiveVal = usesTheo
                        ? cp?.theoretical !== undefined && cp.theoretical !== ''
                          ? Number(cp.theoretical)
                          : cp?.target !== undefined
                            ? Number(cp.target)
                            : Number(goal.target || 0)
                        : Number(cp?.target ?? goal.target ?? 0);

                      const status = cp?.status;
                      const possible = Number(goal.possiblePoints || 0);
                      const earned = status ? calculateStatusPoints(status, possible) : 0;
                      const pill = status ? STATUS_PILL_STYLE[status] : null;
                      const dot = status ? STATUS_DOT_COLOR[status] : '#94a3b8';

                      return (
                        <tr
                          key={goal.id}
                          style={{
                            borderBottom: '1px solid #e2e8f0',
                            backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff',
                          }}
                        >
                          <td style={{ padding: '8px', fontWeight: 700, color: goal.owner === 'EQUIPA' ? '#0B331E' : '#334155' }}>
                            {goal.owner || 'Sem resp.'}
                          </td>
                          <td style={{ padding: '8px', fontWeight: 800, color: '#0f172a' }}>
                            {goal.metric}
                            {periodLabel && (
                              <span style={{ marginLeft: '6px', fontSize: '10px', fontWeight: 700, color: '#64748b' }}>
                                ({periodLabel})
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#475569' }}>
                            {objectiveVal ? (
                              <>
                                {usesTheo && <span style={{ fontSize: '10px', color: '#64748b', marginRight: '3px' }}>Teór.</span>}
                                {formatPtNumber(objectiveVal, 2)}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: '#0f172a' }}>
                            {cp?.result !== undefined && cp.result !== '' ? formatPtNumber(cp.result, 2) : '—'}
                          </td>
                          <td style={{ padding: '8px', textAlign: 'center' }}>
                            {status && pill ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '3px 8px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  backgroundColor: pill.bg,
                                  color: pill.text,
                                  border: `1px solid ${pill.border}`,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <span style={{ width: '7px', height: '7px', borderRadius: '999px', backgroundColor: dot }} />
                                {status}
                              </span>
                            ) : (
                              <span style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8' }}>—</span>
                            )}
                          </td>
                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: '#1e293b' }}>
                            {possible > 0 ? (
                              status ? (
                                `${formatPtNumber(roundPoints(earned), 1)} / ${formatPtNumber(possible, 0)}`
                              ) : (
                                `0 / ${formatPtNumber(possible, 0)}`
                              )
                            ) : (
                              <span style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>Não conta</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredGoals.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>
                          Sem KPIs para apresentar neste filtro.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Footer */}
              <div
                style={{
                  backgroundColor: '#f8fafc',
                  borderTop: '1px solid #e2e8f0',
                  padding: '12px 20px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#334155',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                  <span style={{ color: '#075985' }}>{scoreSummary.counts.Superado} Superados</span>
                  <span>·</span>
                  <span style={{ color: '#166534' }}>{scoreSummary.counts.Atingido} Atingidos</span>
                  <span>·</span>
                  <span style={{ color: '#92400e' }}>{scoreSummary.counts.Próximo} Próximos</span>
                  <span>·</span>
                  <span style={{ color: '#991b1b' }}>{scoreSummary.counts['Não Atingido']} Não Atingidos</span>
                </div>
                <div style={{ color: '#64748b' }}>Atualizado em {updatedToday}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WhatsAppShareModal;
