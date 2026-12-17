import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PortalArea, PortalLinkItem, PortalLinksConfig } from '../types';
import { getPortalLinksConfig, savePortalLinksConfig } from '../services/firebaseService';

interface ExternalLinksControlProps {
  restaurantId: string;
}

export const DEFAULT_PORTAL_AREAS: PortalArea[] = [
  { id: 'grupo_imperial', name: 'Grupo Imperial' },
  { id: 'mcd_portugal', name: "McDonald's Portugal" },
  { id: 'externos', name: 'Externos' },
];

export const DEFAULT_PORTAL_LINKS: PortalLinkItem[] = [
  {
    id: 'portal_intranet_drive',
    name: 'Intranet & Drive Grupo Imperial',
    url: 'https://drive.google.com',
    areaId: 'grupo_imperial',
  },
  {
    id: 'portal_mapa_caixa',
    name: 'Mapa de Controlo & Caixa',
    url: 'https://sheets.google.com',
    areaId: 'grupo_imperial',
  },
  {
    id: 'portal_campus_mcd',
    name: "Portal Campus / Normas McDonald's",
    url: 'https://docs.google.com',
    areaId: 'mcd_portugal',
  },
  {
    id: 'portal_gestao_mcd_pt',
    name: "Gestão Operacional McDonald's PT",
    url: 'https://sheets.google.com',
    areaId: 'mcd_portugal',
  },
  {
    id: 'portal_havi',
    name: 'Portal HAVI Logistics',
    url: 'https://www.havi.com',
    areaId: 'externos',
  },
  {
    id: 'portal_prosegur',
    name: 'Portal Prosegur',
    url: 'https://www.prosegur.pt',
    areaId: 'externos',
  },
];

export function createDefaultPortalConfig(): PortalLinksConfig {
  return {
    id: 'config',
    areas: DEFAULT_PORTAL_AREAS.map(a => ({ ...a })),
    links: DEFAULT_PORTAL_LINKS.map(l => ({ ...l })),
    updatedAt: new Date().toISOString(),
  };
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '#';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function extractHostLabel(rawUrl: string): string {
  try {
    const parsed = new URL(normalizeUrl(rawUrl));
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl;
  }
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxSide = 160;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const output =
          file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/svg+xml'
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.85);
        resolve(output);
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

const PortalIconBox: React.FC<{
  name: string;
  imageUrl?: string;
  size?: 'sm' | 'lg';
}> = ({ name, imageUrl, size = 'lg' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const initial = (name || 'P').trim().charAt(0).toUpperCase() || 'P';
  const boxCls =
    size === 'sm'
      ? 'w-10 h-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center shrink-0 overflow-hidden'
      : 'w-20 h-20 rounded-2xl border border-slate-200/90 bg-white flex items-center justify-center shrink-0 overflow-hidden';

  if (imageUrl && !imgFailed) {
    return (
      <div className={boxCls}>
        <img
          src={imageUrl}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-1.5"
        />
      </div>
    );
  }

  return (
    <div className={boxCls}>
      <span
        className={`font-extrabold text-[#134E2E] select-none ${
          size === 'sm' ? 'text-base' : 'text-2xl'
        }`}
      >
        {initial}
      </span>
    </div>
  );
};

export const ExternalLinksControl: React.FC<ExternalLinksControlProps> = ({ restaurantId }) => {
  const [config, setConfig] = useState<PortalLinksConfig>(() => createDefaultPortalConfig());
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [activeAreaFilter, setActiveAreaFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Config Drawer
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [configTab, setConfigTab] = useState<'portals' | 'photos' | 'order'>('portals');

  // Add / Edit Portal Form
  const [editingPortalId, setEditingPortalId] = useState<string | null>(null);
  const [portalName, setPortalName] = useState('');
  const [portalUrl, setPortalUrl] = useState('');
  const [portalAreaId, setPortalAreaId] = useState<string>('grupo_imperial');
  const [portalImageUrl, setPortalImageUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Create / Rename Area
  const [newAreaName, setNewAreaName] = useState('');
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [editingAreaDraft, setEditingAreaDraft] = useState('');

  // Confirmations (no window.confirm)
  const [confirmDeletePortalId, setConfirmDeletePortalId] = useState<string | null>(null);
  const [confirmResetDefaults, setConfirmResetDefaults] = useState(false);
  const [copiedPortalId, setCopiedPortalId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoRowInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const copyTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const handleCopyUrl = async (portalId: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(textarea);
      }
    }
    setCopiedPortalId(portalId);
    if (copyTimeoutRef.current) {
      window.clearTimeout(copyTimeoutRef.current);
    }
    copyTimeoutRef.current = window.setTimeout(() => {
      setCopiedPortalId(prev => (prev === portalId ? null : prev));
    }, 1800);
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoading(true);
      try {
        const stored = await getPortalLinksConfig(restaurantId);
        if (!active) return;
        if (stored && Array.isArray(stored.areas) && Array.isArray(stored.links)) {
          setConfig(stored);
          if (stored.areas.length > 0) {
            setPortalAreaId(stored.areas[0].id);
          }
        } else {
          const fallback = createDefaultPortalConfig();
          setConfig(fallback);
          setPortalAreaId(fallback.areas[0].id);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [restaurantId]);

  const persistConfig = async (next: PortalLinksConfig) => {
    const stamped: PortalLinksConfig = {
      ...next,
      id: 'config',
      updatedAt: new Date().toISOString(),
    };
    setConfig(stamped);
    setIsSaving(true);
    try {
      await savePortalLinksConfig(restaurantId, stamped);
    } finally {
      setIsSaving(false);
    }
  };

  const resetPortalForm = (defaultAreaId?: string) => {
    setEditingPortalId(null);
    setPortalName('');
    setPortalUrl('');
    setPortalImageUrl('');
    setPortalAreaId(defaultAreaId || config.areas[0]?.id || 'grupo_imperial');
    setFormError(null);
  };

  const openConfigureNew = (areaId?: string) => {
    resetPortalForm(areaId);
    setConfigTab('portals');
    setIsConfigOpen(true);
  };

  const openConfigurePortal = (portal: PortalLinkItem) => {
    setEditingPortalId(portal.id);
    setPortalName(portal.name);
    setPortalUrl(portal.url);
    setPortalAreaId(portal.areaId);
    setPortalImageUrl(portal.imageUrl || '');
    setFormError(null);
    setConfigTab('portals');
    setIsConfigOpen(true);
  };

  const handleUploadFormPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setPortalImageUrl(compressed);
    } catch {
      setFormError('Não foi possível processar a imagem selecionada.');
    }
  };

  const handleUploadPortalPhotoInTab = async (
    portalId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      const nextLinks = config.links.map(item =>
        item.id === portalId
          ? { ...item, imageUrl: compressed, updatedAt: new Date().toISOString() }
          : item
      );
      await persistConfig({ ...config, links: nextLinks });
    } catch {
      // ignore error
    }
  };

  const handleSavePortal = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = portalName.trim();
    const trimmedUrl = portalUrl.trim();
    if (!trimmedName) {
      setFormError('Indique o nome do portal.');
      return;
    }
    if (!trimmedUrl) {
      setFormError('Indique o URL do portal.');
      return;
    }
    const normalized = normalizeUrl(trimmedUrl);
    const targetAreaId = config.areas.some(a => a.id === portalAreaId)
      ? portalAreaId
      : config.areas[0]?.id || 'externos';

    const nowIso = new Date().toISOString();
    let nextLinks: PortalLinkItem[];
    if (editingPortalId) {
      nextLinks = config.links.map(item =>
        item.id === editingPortalId
          ? {
              ...item,
              name: trimmedName,
              url: normalized,
              areaId: targetAreaId,
              imageUrl: portalImageUrl.trim() || undefined,
              updatedAt: nowIso,
            }
          : item
      );
    } else {
      const newItem: PortalLinkItem = {
        id: `portal_${crypto.randomUUID().slice(0, 8)}`,
        name: trimmedName,
        url: normalized,
        areaId: targetAreaId,
        imageUrl: portalImageUrl.trim() || undefined,
        updatedAt: nowIso,
      };
      nextLinks = [...config.links, newItem];
    }

    await persistConfig({ ...config, links: nextLinks });
    resetPortalForm(targetAreaId);
  };

  const handleDeletePortal = async (portalId: string) => {
    const nextLinks = config.links.filter(l => l.id !== portalId);
    setConfirmDeletePortalId(null);
    if (editingPortalId === portalId) {
      resetPortalForm();
    }
    await persistConfig({ ...config, links: nextLinks });
  };

  const handleCreateArea = async () => {
    const name = newAreaName.trim();
    if (!name) return;
    const exists = config.areas.some(
      a => a.name.toLocaleLowerCase('pt-PT') === name.toLocaleLowerCase('pt-PT')
    );
    if (exists) return;
    const id =
      name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || `area_${Date.now()}`;
    const uniqueId = config.areas.some(a => a.id === id) ? `${id}_${Date.now()}` : id;
    const nextAreas = [...config.areas, { id: uniqueId, name }];
    setNewAreaName('');
    setPortalAreaId(uniqueId);
    await persistConfig({ ...config, areas: nextAreas });
  };

  const handleRenameArea = async (areaId: string) => {
    const name = editingAreaDraft.trim();
    if (!name) {
      setEditingAreaId(null);
      return;
    }
    const nextAreas = config.areas.map(a => (a.id === areaId ? { ...a, name } : a));
    setEditingAreaId(null);
    await persistConfig({ ...config, areas: nextAreas });
  };

  const handleDeleteArea = async (areaId: string) => {
    if (config.areas.length <= 1) return;
    const fallbackArea = config.areas.find(a => a.id !== areaId);
    if (!fallbackArea) return;
    const nextAreas = config.areas.filter(a => a.id !== areaId);
    const nextLinks = config.links.map(l =>
      l.areaId === areaId ? { ...l, areaId: fallbackArea.id } : l
    );
    if (activeAreaFilter === areaId) setActiveAreaFilter('all');
    if (portalAreaId === areaId) setPortalAreaId(fallbackArea.id);
    await persistConfig({ ...config, areas: nextAreas, links: nextLinks });
  };

  const handleMoveArea = async (areaId: string, dir: -1 | 1) => {
    const idx = config.areas.findIndex(a => a.id === areaId);
    if (idx < 0) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= config.areas.length) return;
    const nextAreas = [...config.areas];
    [nextAreas[idx], nextAreas[targetIdx]] = [nextAreas[targetIdx], nextAreas[idx]];
    await persistConfig({ ...config, areas: nextAreas });
  };

  const handleMovePortalWithinArea = async (portalId: string, dir: -1 | 1) => {
    const portal = config.links.find(l => l.id === portalId);
    if (!portal) return;
    const areaLinks = config.links.filter(l => l.areaId === portal.areaId);
    const pos = areaLinks.findIndex(l => l.id === portalId);
    const targetPos = pos + dir;
    if (pos < 0 || targetPos < 0 || targetPos >= areaLinks.length) return;
    const swapTarget = areaLinks[targetPos];

    const globalIdxA = config.links.findIndex(l => l.id === portal.id);
    const globalIdxB = config.links.findIndex(l => l.id === swapTarget.id);
    const nextLinks = [...config.links];
    [nextLinks[globalIdxA], nextLinks[globalIdxB]] = [
      nextLinks[globalIdxB],
      nextLinks[globalIdxA],
    ];
    await persistConfig({ ...config, links: nextLinks });
  };

  const handleChangePortalAreaInline = async (portalId: string, nextAreaId: string) => {
    const nextLinks = config.links.map(l =>
      l.id === portalId ? { ...l, areaId: nextAreaId, updatedAt: new Date().toISOString() } : l
    );
    await persistConfig({ ...config, links: nextLinks });
  };

  const handleResetDefaults = async () => {
    const defaults = createDefaultPortalConfig();
    setConfirmResetDefaults(false);
    setActiveAreaFilter('all');
    resetPortalForm(defaults.areas[0].id);
    await persistConfig(defaults);
  };

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('pt-PT');

  const visibleAreas = useMemo(() => {
    const areasList =
      activeAreaFilter === 'all'
        ? config.areas
        : config.areas.filter(a => a.id === activeAreaFilter);

    return areasList.map(area => {
      const areaLinks = config.links.filter(l => {
        if (l.areaId !== area.id) return false;
        if (!normalizedQuery) return true;
        return (
          l.name.toLocaleLowerCase('pt-PT').includes(normalizedQuery) ||
          l.url.toLocaleLowerCase('pt-PT').includes(normalizedQuery)
        );
      });
      return { area, links: areaLinks };
    });
  }, [config.areas, config.links, activeAreaFilter, normalizedQuery]);

  const totalVisibleLinks = visibleAreas.reduce((sum, g) => sum + g.links.length, 0);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Filter Bar & Configure Portals CTA */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Segmented Theme Filter */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveAreaFilter('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
              activeAreaFilter === 'all'
                ? 'bg-white text-[#0B331E] shadow-xs'
                : 'text-slate-600 hover:text-[#0B331E]'
            }`}
          >
            Todas
          </button>
          {config.areas.map(area => (
            <button
              key={area.id}
              type="button"
              onClick={() => setActiveAreaFilter(area.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
                activeAreaFilter === area.id
                  ? 'bg-white text-[#0B331E] shadow-xs'
                  : 'text-slate-600 hover:text-[#0B331E]'
              }`}
            >
              {area.name}
            </button>
          ))}
        </div>

        {/* Right Controls: Search + Configurar Portais */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative flex-1 sm:w-56">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Pesquisar portal..."
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#134E2E]"
            />
          </div>

          <button
            type="button"
            onClick={() => openConfigureNew()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-[#134E2E] bg-white text-[#134E2E] hover:bg-[#F3F8F5] text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <SlidersHorizontal size={15} />
            <span>Configurar Portais</span>
          </button>
        </div>
      </div>

      {/* Loading State */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4].map(n => (
            <div
              key={n}
              className="h-44 rounded-2xl bg-white border border-slate-200/80 animate-pulse p-5"
            />
          ))}
        </div>
      ) : totalVisibleLinks === 0 && normalizedQuery ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <Globe size={32} className="mx-auto text-slate-300" />
          <div>
            <p className="text-sm font-bold text-slate-800">
              Nenhum portal encontrado para "{searchQuery}"
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Experimente outro termo ou adicione um novo portal na configuração.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
          >
            Limpar pesquisa
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {visibleAreas.map(({ area, links }, groupIdx) => {
            if (normalizedQuery && links.length === 0) return null;
            return (
              <section
                key={area.id}
                className={groupIdx > 0 ? 'pt-7 border-t border-slate-200/80' : ''}
              >
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="flex items-baseline gap-2.5 min-w-0">
                    <h3 className="text-xl font-extrabold text-[#0B331E] tracking-tight truncate">
                      {area.name}
                    </h3>
                    <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                      {links.length} {links.length === 1 ? 'portal' : 'portais'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openConfigureNew(area.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-[#134E2E] hover:bg-[#F3F8F5] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus size={14} />
                    <span>Novo Portal</span>
                  </button>
                </div>

                {links.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2.5">
                    <p className="text-xs font-semibold text-slate-500">
                      Ainda não existem portais no tema {area.name}.
                    </p>
                    <button
                      type="button"
                      onClick={() => openConfigureNew(area.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#134E2E] hover:bg-[#0B331E] text-white text-xs font-bold transition-colors"
                    >
                      <Plus size={14} /> Adicionar Portal em {area.name}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {links.map(portal => {
                      const safeHref = normalizeUrl(portal.url);
                      const hostLabel = extractHostLabel(portal.url);
                      const isConfirmingDelete = confirmDeletePortalId === portal.id;

                      return (
                        <article
                          key={portal.id}
                          className="group bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 hover:border-[#134E2E]/45 hover:shadow-md transition-all flex flex-col justify-between"
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <PortalIconBox name={portal.name} imageUrl={portal.imageUrl} />
                            <div className="min-w-0 flex-1">
                              <h4 className="text-[15px] font-extrabold text-[#0B331E] leading-snug line-clamp-2">
                                {portal.name}
                              </h4>
                              <p className="font-mono text-xs text-slate-500 truncate mt-1">
                                {hostLabel}
                              </p>
                            </div>
                          </div>

                          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1 min-w-0 flex-1">
                              <span
                                title={safeHref}
                                className="font-mono text-[11px] text-slate-400 truncate min-w-0"
                              >
                                {safeHref}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyUrl(portal.id, safeHref)}
                                title={
                                  copiedPortalId === portal.id
                                    ? 'Endereço copiado!'
                                    : 'Copiar endereço'
                                }
                                aria-label="Copiar endereço do portal"
                                className={`p-1 rounded-md transition-colors shrink-0 cursor-pointer ${
                                  copiedPortalId === portal.id
                                    ? 'text-emerald-700 bg-emerald-50'
                                    : 'text-slate-400 hover:text-[#134E2E] hover:bg-[#F3F8F5]'
                                }`}
                              >
                                {copiedPortalId === portal.id ? (
                                  <Check size={13} />
                                ) : (
                                  <Copy size={13} />
                                )}
                              </button>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {isConfirmingDelete ? (
                                <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePortal(portal.id)}
                                    className="text-[11px] font-extrabold text-rose-700 hover:text-rose-900"
                                  >
                                    Remover
                                  </button>
                                  <span className="text-rose-300">·</span>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePortalId(null)}
                                    className="text-[11px] font-bold text-slate-500 hover:text-slate-700"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openConfigurePortal(portal)}
                                    title="Configurar este portal"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-[#134E2E] hover:bg-[#F3F8F5] transition-colors"
                                  >
                                    <SlidersHorizontal size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePortalId(portal.id)}
                                    title="Remover portal"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                  <a
                                    href={safeHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-extrabold text-[#134E2E] hover:bg-[#F3F8F5] transition-colors whitespace-nowrap shrink-0"
                                  >
                                    <span>Abrir</span>
                                    <ArrowUpRight size={14} />
                                  </a>
                                </>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Configuration Drawer ("Configuração de Portais") */}
      {isConfigOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0B331E]/40 backdrop-blur-xs"
          onClick={() => setIsConfigOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col animate-fade-in"
            onClick={e => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#0B331E] tracking-tight">
                  Configuração de Portais
                </h2>
                {isSaving && (
                  <p className="text-[11px] font-semibold text-[#134E2E]">A guardar na nuvem...</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsConfigOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                title="Fechar"
              >
                <X size={18} />
              </button>
            </div>

            {/* 3 Segmented Tabs: Portais | Fotos | Ordem */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70">
                {(
                  [
                    { id: 'portals', label: 'Portais' },
                    { id: 'photos', label: 'Fotos' },
                    { id: 'order', label: 'Ordem' },
                  ] as const
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setConfigTab(tab.id)}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                      configTab === tab.id
                        ? 'bg-white text-[#0B331E] shadow-xs'
                        : 'text-slate-600 hover:text-[#0B331E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Drawer Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {configTab === 'portals' && (
                <>
                  {/* Add / Edit Portal Form */}
                  <form onSubmit={handleSavePortal} className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-[#0B331E]">
                        {editingPortalId ? 'Configurar Portal' : 'Adicionar Novo Portal'}
                      </h3>
                      {editingPortalId && (
                        <button
                          type="button"
                          onClick={() => resetPortalForm()}
                          className="text-xs font-bold text-slate-500 hover:text-[#134E2E]"
                        >
                          Cancelar edição
                        </button>
                      )}
                    </div>

                    {formError && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                        {formError}
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nome do Portal
                      </label>
                      <input
                        type="text"
                        value={portalName}
                        onChange={e => setPortalName(e.target.value)}
                        placeholder="ex.: Portal Fornecedores"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#134E2E]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">URL</label>
                      <input
                        type="text"
                        value={portalUrl}
                        onChange={e => setPortalUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#134E2E]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Área Associada
                      </label>
                      <select
                        value={portalAreaId}
                        onChange={e => setPortalAreaId(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#134E2E]"
                      >
                        {config.areas.map(area => (
                          <option key={area.id} value={area.id}>
                            {area.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Foto / Ícone do Portal (opcional)
                      </label>
                      <div className="flex items-center gap-2">
                        <PortalIconBox
                          name={portalName || 'P'}
                          imageUrl={portalImageUrl}
                          size="sm"
                        />
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={handleUploadFormPhoto}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap shrink-0"
                        >
                          <Upload size={13} />
                          <span>Carregar foto</span>
                        </button>
                        <input
                          type="text"
                          value={portalImageUrl.startsWith('data:') ? '' : portalImageUrl}
                          onChange={e => setPortalImageUrl(e.target.value)}
                          placeholder={
                            portalImageUrl.startsWith('data:')
                              ? 'Imagem carregada'
                              : 'ou URL da foto...'
                          }
                          className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#134E2E]"
                        />
                        {portalImageUrl && (
                          <button
                            type="button"
                            onClick={() => setPortalImageUrl('')}
                            title="Remover foto"
                            className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSaving}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#134E2E] hover:bg-[#0B331E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors shadow-xs disabled:opacity-60 cursor-pointer"
                    >
                      {editingPortalId ? <Check size={16} /> : <Plus size={16} />}
                      <span>{editingPortalId ? 'Guardar Alterações' : 'Guardar Portal'}</span>
                    </button>
                  </form>

                  {/* Create New Theme / Area */}
                  <div className="pt-5 border-t border-slate-200 space-y-3">
                    <h3 className="text-sm font-extrabold text-[#0B331E]">Criar Nova Área</h3>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newAreaName}
                        onChange={e => setNewAreaName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateArea();
                          }
                        }}
                        placeholder="ex.: Delivery & Parceiros"
                        className="min-w-0 flex-1 px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#134E2E]"
                      />
                      <button
                        type="button"
                        onClick={handleCreateArea}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-800 shrink-0"
                      >
                        <FolderPlus size={14} />
                        <span>Criar</span>
                      </button>
                    </div>

                    {/* Manage Existing Areas */}
                    <div className="space-y-1.5 pt-1">
                      {config.areas.map(area => {
                        const count = config.links.filter(l => l.areaId === area.id).length;
                        const isEditing = editingAreaId === area.id;
                        return (
                          <div
                            key={area.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80"
                          >
                            {isEditing ? (
                              <div className="flex items-center gap-1.5 flex-1">
                                <input
                                  type="text"
                                  value={editingAreaDraft}
                                  onChange={e => setEditingAreaDraft(e.target.value)}
                                  className="min-w-0 flex-1 px-2.5 py-1 rounded-lg border border-[#134E2E] bg-white text-xs font-bold text-slate-900 focus:outline-none"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRenameArea(area.id)}
                                  className="p-1.5 rounded-lg bg-[#134E2E] text-white"
                                  title="Guardar nome"
                                >
                                  <Check size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingAreaId(null)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="min-w-0 flex items-baseline gap-2">
                                  <span className="text-xs font-bold text-slate-800 truncate">
                                    {area.name}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                                    {count}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingAreaId(area.id);
                                      setEditingAreaDraft(area.name);
                                    }}
                                    title="Renomear área"
                                    className="p-1 rounded-lg text-slate-400 hover:text-[#134E2E] hover:bg-white"
                                  >
                                    <Pencil size={12} />
                                  </button>
                                  {config.areas.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteArea(area.id)}
                                      title="Eliminar área"
                                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-white"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {configTab === 'photos' && (
                <div className="space-y-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#0B331E]">
                      Fotos e Ícones dos Portais
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Carregue um logótipo ou cole o endereço de uma imagem para cada portal.
                    </p>
                  </div>

                  {config.links.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      Ainda não existem portais configurados.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {config.links.map(portal => (
                        <div
                          key={portal.id}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                        >
                          <div className="flex items-center gap-3">
                            <PortalIconBox
                              name={portal.name}
                              imageUrl={portal.imageUrl}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-extrabold text-[#0B331E] truncate">
                                {portal.name}
                              </p>
                              <p className="font-mono text-[11px] text-slate-400 truncate">
                                {extractHostLabel(portal.url)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              ref={el => {
                                photoRowInputRefs.current[portal.id] = el;
                              }}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={e => handleUploadPortalPhotoInTab(portal.id, e)}
                            />
                            <button
                              type="button"
                              onClick={() => photoRowInputRefs.current[portal.id]?.click()}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 shrink-0"
                            >
                              <ImageIcon size={12} />
                              <span>Carregar</span>
                            </button>
                            <input
                              type="text"
                              value={
                                portal.imageUrl && portal.imageUrl.startsWith('data:')
                                  ? ''
                                  : portal.imageUrl || ''
                              }
                              onChange={e => {
                                const val = e.target.value;
                                const nextLinks = config.links.map(l =>
                                  l.id === portal.id
                                    ? { ...l, imageUrl: val || undefined }
                                    : l
                                );
                                persistConfig({ ...config, links: nextLinks });
                              }}
                              placeholder={
                                portal.imageUrl?.startsWith('data:')
                                  ? 'Imagem carregada'
                                  : 'URL da imagem...'
                              }
                              className="min-w-0 flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#134E2E]"
                            />
                            {portal.imageUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextLinks = config.links.map(l =>
                                    l.id === portal.id ? { ...l, imageUrl: undefined } : l
                                  );
                                  persistConfig({ ...config, links: nextLinks });
                                }}
                                title="Remover foto"
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-rose-600"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {configTab === 'order' && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#0B331E] mb-1">
                      Ordem dos Temas / Áreas
                    </h3>
                    <p className="text-xs text-slate-500 mb-3">
                      Ajuste a sequência em que os temas aparecem no ecrã principal.
                    </p>
                    <div className="space-y-1.5">
                      {config.areas.map((area, idx) => (
                        <div
                          key={area.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                        >
                          <span className="text-xs font-extrabold text-slate-800 truncate">
                            {idx + 1}. {area.name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveArea(area.id, -1)}
                              className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#134E2E] disabled:opacity-35"
                              title="Subir"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === config.areas.length - 1}
                              onClick={() => handleMoveArea(area.id, 1)}
                              className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#134E2E] disabled:opacity-35"
                              title="Descer"
                            >
                              <ArrowDown size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-200 space-y-4">
                    <div>
                      <h3 className="text-sm font-extrabold text-[#0B331E] mb-1">
                        Ordem e Gestão de Portais
                      </h3>
                      <p className="text-xs text-slate-500">
                        Reordene os cartões dentro de cada tema ou clique em editar para configurar um portal.
                      </p>
                    </div>

                    {config.areas.map(area => {
                      const areaLinks = config.links.filter(l => l.areaId === area.id);
                      if (areaLinks.length === 0) return null;
                      return (
                        <div key={area.id} className="space-y-1.5">
                          <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#134E2E]">
                            {area.name}
                          </h4>
                          {areaLinks.map((portal, idx) => (
                            <div
                              key={portal.id}
                              className="p-2.5 rounded-xl border border-slate-200 bg-white space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {portal.name}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => handleMovePortalWithinArea(portal.id, -1)}
                                    className="p-1 rounded-lg border border-slate-200 text-slate-600 hover:text-[#134E2E] disabled:opacity-35"
                                    title="Subir"
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === areaLinks.length - 1}
                                    onClick={() => handleMovePortalWithinArea(portal.id, 1)}
                                    className="p-1 rounded-lg border border-slate-200 text-slate-600 hover:text-[#134E2E] disabled:opacity-35"
                                    title="Descer"
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openConfigurePortal(portal)}
                                    className="p-1 rounded-lg border border-slate-200 text-[#134E2E] hover:bg-[#F3F8F5]"
                                    title="Configurar portal"
                                  >
                                    <Pencil size={12} />
                                  </button>
                                </div>
                              </div>
                              <select
                                value={portal.areaId}
                                onChange={e =>
                                  handleChangePortalAreaInline(portal.id, e.target.value)
                                }
                                className="w-full px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700"
                              >
                                {config.areas.map(aOpt => (
                                  <option key={aOpt.id} value={aOpt.id}>
                                    Tema: {aOpt.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-center">
              {confirmResetDefaults ? (
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-semibold text-slate-700">Repor portais padrão?</span>
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="px-3 py-1 rounded-lg bg-[#134E2E] text-white font-bold"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetDefaults(false)}
                    className="px-2.5 py-1 rounded-lg text-slate-600 font-bold hover:bg-slate-200"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetDefaults(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#134E2E] transition-colors"
                >
                  <RotateCcw size={13} />
                  <span>Repor portais iniciais</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
