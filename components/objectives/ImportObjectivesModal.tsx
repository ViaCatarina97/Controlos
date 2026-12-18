import React, { useEffect, useState } from 'react';
import { X, Upload, ClipboardPaste, Loader2, Plus, Trash2, Check, AlertCircle, Image as ImageIcon } from 'lucide-react';
import { processObjectivesPrintImage } from '../../services/geminiService';
import { normalizeMetricKey } from '../../utils/objectivesRules';

export interface ReviewedImportedObjective {
  id: string;
  tema: string;
  owner: string;
  objetivo: string;
  pontosPossiveis: string;
}

interface ImportObjectivesModalProps {
  isOpen: boolean;
  initialMonth: string;
  managerNames: string[];
  existingOwnerMap: Record<string, string>;
  onClose: () => void;
  onConfirmImport: (payload: {
    targetMonth: string;
    rows: { tema: string; owner: string; objetivo: number; pontosPossiveis: number }[];
  }) => Promise<void> | void;
}

const newRowId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const ImportObjectivesModal: React.FC<ImportObjectivesModalProps> = ({
  isOpen,
  initialMonth,
  managerNames,
  existingOwnerMap,
  onClose,
  onConfirmImport,
}) => {
  const [targetMonth, setTargetMonth] = useState(initialMonth);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [rows, setRows] = useState<ReviewedImportedObjective[]>([]);
  const [hasAnalyzed, setHasAnalyzed] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTargetMonth(initialMonth);
      setErrorMsg('');
    }
  }, [isOpen, initialMonth]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const resolveOwnerForMetric = (tema: string) => {
    const key = normalizeMetricKey(tema);
    return existingOwnerMap[key] ?? '';
  };

  const handleImageFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Selecione ou cole uma imagem PNG/JPG válida.');
      return;
    }
    setErrorMsg('');
    setAnalyzing(true);
    setHasAnalyzed(false);
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });

    try {
      const result = await processObjectivesPrintImage(file);
      const mapped: ReviewedImportedObjective[] = result.rows.map(r => ({
        id: newRowId(),
        tema: r.tema,
        owner: resolveOwnerForMetric(r.tema),
        objetivo: r.objetivo !== null && r.objetivo !== undefined ? String(r.objetivo) : '',
        pontosPossiveis: String(r.pontosPossiveis ?? 0),
      }));
      setRows(mapped);
      setHasAnalyzed(true);
      if (mapped.length === 0) {
        setErrorMsg('Não foram detetadas linhas da tabela na imagem. Pode adicionar manualmente abaixo ou tentar outro recorte.');
      }
    } catch (err: any) {
      const msg = err?.message === 'AUTH_REQUIRED'
        ? 'A leitura automática por imagem não está configurada no servidor. Pode introduzir os KPIs manualmente na tabela abaixo.'
        : err?.message || 'Não foi possível analisar o print. Tente recortar apenas a tabela ou adicione as linhas manualmente.';
      setErrorMsg(msg);
      setHasAnalyzed(true);
    } finally {
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            void handleImageFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isOpen, existingOwnerMap]);

  if (!isOpen) return null;

  const updateRow = (id: string, patch: Partial<ReviewedImportedObjective>) => {
    setRows(prev => prev.map(row => (row.id === id ? { ...row, ...patch } : row)));
  };

  const addEmptyRow = () => {
    setHasAnalyzed(true);
    setRows(prev => [...prev, { id: newRowId(), tema: '', owner: '', objetivo: '', pontosPossiveis: '0' }]);
  };

  const removeRow = (id: string) => {
    setRows(prev => prev.filter(row => row.id !== id));
  };

  const handleConfirm = async () => {
    const validRows = rows
      .map(r => ({
        tema: r.tema.trim(),
        owner: r.owner,
        objetivo: r.objetivo.trim() === '' ? 0 : Number(r.objetivo.replace(',', '.')),
        pontosPossiveis: r.pontosPossiveis.trim() === '' ? 0 : Math.max(0, Number(r.pontosPossiveis.replace(',', '.')) || 0),
      }))
      .filter(r => r.tema !== '');

    if (validRows.length === 0) {
      setErrorMsg('Adicione ou confirme pelo menos um tema antes de guardar.');
      return;
    }

    setSaving(true);
    try {
      await onConfirmImport({ targetMonth, rows: validRows });
      onClose();
    } catch {
      setErrorMsg('Erro ao aplicar os objetivos importados.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-objectives-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div>
            <h3 id="import-objectives-title" className="text-lg font-extrabold text-slate-900">
              Importar Print de Objetivos do Portal
            </h3>
            <p className="text-xs text-slate-500">
              Carregue uma imagem PNG/JPG ou prima <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">Ctrl+V</kbd> com o print da tabela &ldquo;Objetivos do mês&rdquo;.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            aria-label="Fechar janela de importação"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
            {/* Upload / Paste Dropzone */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  {analyzing ? <Loader2 size={20} className="animate-spin" /> : <ClipboardPaste size={20} />}
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-800">
                    {analyzing ? 'A extrair tabela do print…' : 'Cole com Ctrl+V ou selecione a imagem'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Colunas lidas: TEMA, OBJETIVO (&mdash; fica vazio) e PONTOS POSSÍVEIS (não conta fica 0).
                  </p>
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800">
                <Upload size={14} /> Carregar imagem
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={e => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (file) void handleImageFile(file);
                  }}
                />
              </label>
            </div>

            {/* Target month selector */}
            <label className="block text-xs font-bold text-slate-600">
              Mês de destino
              <input
                type="month"
                value={targetMonth}
                onChange={e => setTargetMonth(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
              />
            </label>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {previewUrl && (
            <details className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <summary className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                <ImageIcon size={14} /> Pré-visualizar print carregado
              </summary>
              <img
                src={previewUrl}
                alt="Print da tabela de objetivos"
                className="mt-2 max-h-56 w-auto rounded-lg border border-slate-200 object-contain"
              />
            </details>
          )}

          {/* Review Table */}
          {(hasAnalyzed || rows.length > 0) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-slate-900">
                  Revisão dos KPIs Extraídos ({rows.length})
                </h4>
                <button
                  type="button"
                  onClick={addEmptyRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Plus size={14} /> Adicionar linha
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[640px] border-collapse text-xs">
                  <thead className="bg-slate-50 text-left uppercase text-slate-500">
                    <tr>
                      <th className="p-2.5 font-bold">Tema / KPI</th>
                      <th className="p-2.5 font-bold">Responsável</th>
                      <th className="w-32 p-2.5 text-right font-bold">Objetivo</th>
                      <th className="w-32 p-2.5 text-right font-bold">Pontos Possíveis</th>
                      <th className="w-14 p-2.5 text-center font-bold">Remover</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(row => (
                      <tr key={row.id} className="border-t border-slate-100">
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.tema}
                            onChange={e => updateRow(row.id, { tema: e.target.value })}
                            placeholder="Nome do KPI"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-900"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={row.owner}
                            onChange={e => updateRow(row.id, { owner: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-slate-800"
                          >
                            <option value="">Sem responsável</option>
                            <option value="EQUIPA">EQUIPA</option>
                            {managerNames.map(name => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.objetivo}
                            onChange={e => updateRow(row.id, { objetivo: e.target.value })}
                            placeholder="—"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-slate-900"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.pontosPossiveis}
                            onChange={e => updateRow(row.id, { pontosPossiveis: e.target.value })}
                            placeholder="0"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-slate-900"
                          />
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(row.id)}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                            aria-label={`Remover ${row.tema || 'linha'}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <span className="text-xs text-slate-500">
            Os objetivos existentes neste mês são atualizados pelos temas correspondentes.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={analyzing || saving || rows.length === 0}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? 'A aplicar…' : 'Confirmar e Aplicar ao Mês'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImportObjectivesModal;
