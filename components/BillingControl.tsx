
import React, { useState, useEffect } from 'react';
import { DeliveryRecord, CreditNoteRecord, Employee } from '../types';
import { BillingDeliveryDetail } from './BillingDeliveryDetail';
import { BillingSummary } from './BillingSummary';
import { BillingCreditsTab } from './BillingCreditsTab';
import { 
  getDeliveries, saveDeliveryDoc, deleteDeliveryDoc, 
  getCredits, saveCreditDoc, deleteCreditDoc 
} from '../services/firebaseService';
import { Truck, FileMinus, ClipboardList, Plus, Eye, Trash2, FileText, CheckCircle2, Clock } from 'lucide-react';
import { sortEmployeesByHierarchy } from '../utils/employeeSort';

interface BillingControlProps {
  restaurantId: string;
  employees: Employee[];
  activeSubTab: 'deliveries' | 'credits' | 'summary';
  onTabChange: (tab: string) => void;
}

const getCategoryFromGroupHelper = (groupOrCode: string): string => {
  if (!groupOrCode) return 'Outros';
  const trimmed = groupOrCode.trim();
  if (['Comida', 'Papel', 'F. Operacionais', 'Material Adm', 'Happy Meal', 'Outros'].includes(trimmed)) {
    return trimmed;
  }
  const haviCodeMap: Record<string, string> = {
    'Congelados': 'A', 'Refrigerados': 'B', 'Secos Comida': 'C', 'Secos Papel': 'D',
    'Manutenção & Limpeza': 'E', 'Manutenção Limpeza': 'E', 'Marketing IPL': 'F',
    'Marketing Geral': 'G', 'Produtos Frescos': 'H', 'Manutenção Limpeza Compras': 'I',
    'Manutenção & Limpeza Compras': 'I', 'Condimentos': 'J', 'Condimentos Cozinha': 'L',
    'Material Adm': 'M', 'Manuais': 'N', 'Ferramentas Utensilios': 'O',
    'Ferramentas Utensílios': 'O', 'Ferramentas & Utensílios': 'O', 'Marketing Geral Custo': 'P',
    'Fardas': 'R', 'Distribuição de Marketing': 'S', 'Bulk Alimentar': 'T', 'Bulk Papel': 'U'
  };
  const code = haviCodeMap[trimmed] || trimmed;
  if (['A', 'B', 'C', 'H', 'J', 'L', 'T'].includes(code)) return 'Comida';
  if (['D', 'U'].includes(code)) return 'Papel';
  if (['E', 'I', 'O'].includes(code)) return 'F. Operacionais';
  if (['M'].includes(code)) return 'Material Adm';
  if (['F'].includes(code)) return 'Happy Meal';
  if (['G', 'N', 'P', 'R', 'S'].includes(code)) return 'Outros';
  return 'Outros';
};

const calculateDeliveryFinalDifference = (record: DeliveryRecord): number => {
  if (!record || !record.smsValues || !record.haviGroups) return 0;
  
  const priceDiffs = record.priceDifferences || [];
  const sums: Record<string, number> = {};
  ['Comida', 'Papel', 'F. Operacionais', 'Material Adm', 'Outros', 'Happy Meal'].forEach(cat => {
    sums[cat] = priceDiffs
      .filter(i => (i.category ? i.category === cat : getCategoryFromGroupHelper(i.haviGroup || '') === cat))
      .reduce((s, i) => s + ((i.priceHavi || 0) - (i.priceSms || 0)), 0);
  });

  const categoryDifferences = record.smsValues.map(v => {
    let haviSubtotal = 0;
    if (record.isManualInsertion) {
      haviSubtotal = (record.manualHaviValues || {})[v.description] || 0;
    } else {
      haviSubtotal = (record.haviGroups || [])
        .filter(g => getCategoryFromGroupHelper(g.group || g.description) === v.description)
        .reduce((s, g) => s + (g.total || 0), 0);
    }

    const groupPriceDiff = sums[v.description] || 0;
    const missingTotalForCat = (record.missingProducts || [])
      .filter(m => getCategoryFromGroupHelper(m.group) === v.description)
      .reduce((s, m) => s + (m.priceHavi || 0), 0);

    return haviSubtotal - (v.amount || 0) - groupPriceDiff - missingTotalForCat;
  });

  return categoryDifferences.reduce((s, d) => s + d, 0);
};

const upgradeDeliveryRecord = (d: DeliveryRecord): DeliveryRecord => {
  if (!d) return d;
  return {
    ...d,
    haviGroups: (d.haviGroups || []).map(g => {
      let desc = g.description;
      if (desc === 'Manutenção Limpeza') desc = 'Manutenção & Limpeza';
      if (desc === 'Manutenção Limpeza Compras') desc = 'Manutenção & Limpeza Compras';
      return { ...g, description: desc };
    })
  };
};

export const BillingControl: React.FC<BillingControlProps> = ({ restaurantId, employees, activeSubTab, onTabChange }) => {
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [credits, setCredits] = useState<CreditNoteRecord[]>([]);
  
  const [isCreatingDelivery, setIsCreatingDelivery] = useState(false);
  const [selectedDelivery, setSelectedDelivery] = useState<DeliveryRecord | null>(null);

  useEffect(() => {
    const loadBillingData = async () => {
      try {
        const [dels, creds] = await Promise.all([
          getDeliveries(restaurantId),
          getCredits(restaurantId)
        ]);
        const upgradedDels = (dels || []).map(upgradeDeliveryRecord);
        setDeliveries(upgradedDels);
        setCredits(creds || []);
      } catch (err) {
        console.error("Failed to load billing data from cloud:", err);
        const savedDels = localStorage.getItem(`billing_deliveries_${restaurantId}`);
        const savedCreds = localStorage.getItem(`billing_credits_${restaurantId}`);
        if (savedDels) {
          const parsed = JSON.parse(savedDels) as DeliveryRecord[];
          setDeliveries(parsed.map(upgradeDeliveryRecord));
        }
        if (savedCreds) setCredits(JSON.parse(savedCreds));
      }
    };
    loadBillingData();
  }, [restaurantId]);

  const handleCreateNewDelivery = async (date: string, managerId: string) => {
    const newRecord: DeliveryRecord = {
      id: crypto.randomUUID(),
      date,
      managerId,
      haviGroups: [
        { group: 'A', description: 'Congelados', total: 0 },
        { group: 'B', description: 'Refrigerados', total: 0 },
        { group: 'C', description: 'Secos Comida', total: 0 },
        { group: 'D', description: 'Secos Papel', total: 0 },
        { group: 'E', description: 'Manutenção & Limpeza', total: 0 },
        { group: 'F', description: 'Marketing IPL', total: 0 },
        { group: 'G', description: 'Marketing Geral', total: 0 },
        { group: 'H', description: 'Produtos Frescos', total: 0 },
        { group: 'I', description: 'Manutenção & Limpeza Compras', total: 0 },
        { group: 'J', description: 'Condimentos', total: 0 },
        { group: 'L', description: 'Condimentos Cozinha', total: 0 },
        { group: 'M', description: 'Material Adm', total: 0 },
        { group: 'N', description: 'Manuais', total: 0 },
        { group: 'O', description: 'Ferramentas Utensilios', total: 0 },
        { group: 'P', description: 'Marketing Geral Custo', total: 0 },
        { group: 'R', description: 'Fardas', total: 0 },
        { group: 'S', description: 'Distribuição de Marketing', total: 0 },
        { group: 'T', description: 'Bulk Alimentar', total: 0 },
        { group: 'U', description: 'Bulk Papel', total: 0 },
      ],
      pontoVerde: 0,
      smsValues: [
        { description: 'Comida', amount: 0 },
        { description: 'Papel', amount: 0 },
        { description: 'F. Operacionais', amount: 0 },
        { description: 'Material Adm', amount: 0 },
        { description: 'Happy Meal', amount: 0 },
        { description: 'Outros', amount: 0 },
      ],
      priceDifferences: [],
      missingProducts: [],
      comments: '',
      isFinalized: false
    };
    setDeliveries(prev => [newRecord, ...prev]);
    setSelectedDelivery(newRecord);
    setIsCreatingDelivery(false);

    try {
      await saveDeliveryDoc(restaurantId, newRecord);
    } catch (err) {
      console.error("Failed to save delivery to cloud:", err);
    }
  };

  const handleUpdateDelivery = async (updated: DeliveryRecord) => {
    const upgraded = upgradeDeliveryRecord(updated);
    setDeliveries(prev => prev.map(d => d.id === upgraded.id ? upgraded : d));
    setSelectedDelivery(null);
    try {
      await saveDeliveryDoc(restaurantId, upgraded);
    } catch (err) {
      console.error("Failed to save updated delivery on cloud:", err);
    }
  };

  const handleDeleteDelivery = async (id: string) => {
    if (confirm('Eliminar este registo de entrega?')) {
      setDeliveries(prev => prev.filter(d => d.id !== id));
      try {
        await deleteDeliveryDoc(restaurantId, id);
      } catch (err) {
        console.error("Failed to delete delivery from cloud:", err);
      }
    }
  };

  const handleSaveCredit = async (credit: CreditNoteRecord) => {
    setCredits(prev => {
      const filtered = prev.filter(c => c.id !== credit.id);
      return [credit, ...filtered];
    });
    try {
      await saveCreditDoc(restaurantId, credit);
    } catch (err) {
      console.error("Failed to save credit note to cloud:", err);
    }
  };

  const handleDeleteCredit = async (id: string) => {
    setCredits(prev => prev.filter(c => c.id !== id));
    try {
      await deleteCreditDoc(restaurantId, id);
    } catch (err) {
      console.error("Failed to delete credit note from cloud:", err);
    }
  };

  const formatEuro = (val: number) => val.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

  return (
    <div className="flex flex-col h-full space-y-4 animate-fade-in print:bg-white">
      {selectedDelivery ? (
        <BillingDeliveryDetail 
          record={selectedDelivery} 
          employees={employees} 
          onSave={handleUpdateDelivery} 
          onBack={() => setSelectedDelivery(null)} 
        />
      ) : (
        <>
          <div className="flex-1 bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
            {activeSubTab === 'deliveries' && (
              <DeliveriesTab 
                records={deliveries} 
                employees={employees}
                onSelect={(r) => setSelectedDelivery(upgradeDeliveryRecord(r))} 
                onDelete={handleDeleteDelivery}
                onOpenCreate={() => setIsCreatingDelivery(true)}
              />
            )}
            {activeSubTab === 'credits' && (
              <BillingCreditsTab 
                records={credits} 
                employees={employees}
                onSave={handleSaveCredit} 
                onDelete={handleDeleteCredit}
              />
            )}
            {activeSubTab === 'summary' && (
              <BillingSummary deliveries={deliveries} credits={credits} employees={employees} restaurantId={restaurantId} />
            )}
          </div>
        </>
      )}

      {isCreatingDelivery && (
        <NewDeliveryModal 
          employees={employees} 
          onClose={() => setIsCreatingDelivery(false)} 
          onConfirm={handleCreateNewDelivery} 
        />
      )}
    </div>
  );
};

const DeliveriesTab: React.FC<{ 
  records: DeliveryRecord[], 
  employees: Employee[], 
  onSelect: (r: DeliveryRecord) => void, 
  onDelete: (id: string) => void,
  onOpenCreate: () => void
}> = ({ records, employees, onSelect, onDelete, onOpenCreate }) => {
  const formatEuro = (val: number) => val.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

  const sortedRecords = [...records].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="flex flex-col h-full">
      <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/30">
        <div>
          <h2 className="text-xl font-black text-gray-800 uppercase tracking-tight">Registo de Descargas</h2>
        </div>
        <button 
          onClick={onOpenCreate}
          className="flex items-center gap-2 bg-slate-900 text-white px-6 py-2.5 rounded-xl font-black uppercase text-xs tracking-widest shadow-lg shadow-slate-900/10 hover:bg-slate-800 transition-all active:scale-95"
        >
          <Plus size={20} /> Lançar Fatura
        </button>
      </div>

      <div className="flex-1 overflow-auto">
        {records.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-32 text-gray-400">
            <Truck size={64} className="mb-4 opacity-10" />
            <p className="font-bold uppercase tracking-widest text-sm">Sem registos de entrega para este restaurante</p>
          </div>
        ) : (
          <table className="w-full text-left">
            <thead className="bg-gray-100/50 text-gray-400 uppercase text-[10px] font-black tracking-widest sticky top-0 border-b border-gray-100">
              <tr>
                <th className="px-6 py-4">Data Fatura</th>
                <th className="px-6 py-4">Responsável</th>
                <th className="px-6 py-4">Estado</th>
                <th className="px-6 py-4">Diferença</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {sortedRecords.map(record => {
                const diff = calculateDeliveryFinalDifference(record);
                const manager = employees.find(e => e.id === record.managerId)?.name || '-';

                return (
                  <tr key={record.id} onClick={() => onSelect(record)} className="hover:bg-blue-50/30 transition-colors group cursor-pointer">
                    <td className="px-6 py-4 font-black text-gray-700">
                      {new Date(record.date).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                    </td>
                    <td className="px-6 py-4 text-sm font-medium text-gray-500">{manager}</td>
                    <td className="px-6 py-4">
                      {record.isFinalized ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[10px] font-black border border-emerald-100 uppercase tracking-tighter">
                          <CheckCircle2 size={12} /> Finalizado
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-50 text-amber-700 text-[10px] font-black border border-amber-100 uppercase tracking-tighter">
                          <Clock size={12} /> Rascunho
                        </span>
                      )}
                    </td>
                    <td className={`px-6 py-4 font-black text-sm flex items-center justify-between`}>
                      <span className={Math.abs(diff) > 0.1 ? 'text-red-500' : 'text-emerald-600'}>
                        {formatEuro(diff)}
                      </span>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(record.id);
                        }} 
                        className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                        title="Eliminar"
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

const NewDeliveryModal: React.FC<{ employees: Employee[], onClose: () => void, onConfirm: (d: string, m: string) => void }> = ({ employees, onClose, onConfirm }) => {
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [managerId, setManagerId] = useState('');

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 animate-scale-up">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-xl font-black text-gray-800 uppercase tracking-tight">Nova Conferência</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><Plus className="rotate-45" size={24} /></button>
        </div>
        
        <div className="space-y-6">
          <div>
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Data da Fatura</label>
            <input 
                type="date" 
                value={date} 
                onChange={(e) => setDate(e.target.value)} 
                className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-gray-700"
            />
          </div>
          
          <div>
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Gerente Responsável</label>
            <select 
                value={managerId} 
                onChange={(e) => setManagerId(e.target.value)} 
                className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white font-bold text-gray-700"
            >
                <option value="">Selecione o gerente...</option>
                {sortEmployeesByHierarchy(employees)
                  .filter(e => e.role === 'GERENTE')
                  .map(e => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
            </select>
          </div>

          <button 
            disabled={!managerId}
            onClick={() => onConfirm(date, managerId)}
            className="w-full bg-slate-900 text-white font-black uppercase text-sm tracking-widest py-4 rounded-xl hover:bg-slate-800 transition-all shadow-lg shadow-slate-900/10 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
          >
            Abrir Folha de Conferência
          </button>
        </div>
      </div>
    </div>
  );
};
