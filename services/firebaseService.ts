import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { 
  getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, collection, 
  query, where, orderBy, limit, getDocFromServer, writeBatch, onSnapshot, updateDoc, deleteField 
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { 
  AppSettings, Employee, StaffingTableEntry, HistoryEntry, 
  DailySchedule, DeliveryRecord, CreditNoteRecord, MonthlyOperationalData,
  CofreCount, DepositRecord, CaixaSurpresaRecord, ProsegurDepositRecord, ProsegurWeeklyDeposit, ProsegurCoinMovement,
  ManagerTask, ManagerTaskChecklist, AgendaEvent, CleaningPlanWeek, CleaningTemplateConfig,
  ExtraordinaryCleaningTask, ObjectiveMonth, ObjectiveCriteriaSettings, ObjectiveThemesSettings,
  PortalLinksConfig, HappyMealCollection, HappyMealMovement, HappyMealAudit, HappyMealCalendarEntry
} from '../types';
import { MOCK_EMPLOYEES, DEFAULT_STAFFING_TABLE, MOCK_HISTORY } from '../constants';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId); /* CRITICAL: The app will break without this line */
export const auth = getAuth();

/**
 * Strips undefined values recursively so Firestore setDoc does not throw
 * 'Unsupported field value: undefined' errors.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return null as unknown as T;
  }
  if (Array.isArray(data)) {
    return data.map(item => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof data === 'object' && !(data instanceof Date)) {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        cleaned[key] = sanitizeForFirestore(value);
      }
    }
    return cleaned as T;
  }
  return data;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

// Quota and connection states
let quotaExceeded = false;
const quotaListeners = new Set<(status: boolean) => void>();

export function getQuotaExceeded(): boolean {
  return quotaExceeded;
}

export function subscribeToQuotaChange(listener: (status: boolean) => void) {
  quotaListeners.add(listener);
  listener(quotaExceeded);
  return () => {
    quotaListeners.delete(listener);
  };
}

export function setQuotaExceeded(val: boolean) {
  if (quotaExceeded !== val) {
    quotaExceeded = val;
    quotaListeners.forEach(l => {
      try {
        l(quotaExceeded);
      } catch (err) {
        console.error("Error in quota change subscriber:", err);
      }
    });
  }
}

function isQuotaError(error: unknown): boolean {
  if (!error) return false;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.toLowerCase().includes('quota exceeded') ||
    msg.toLowerCase().includes('quota-exceeded') ||
    msg.toLowerCase().includes('resource-exhausted') ||
    msg.toLowerCase().includes('resource_exhausted') ||
    (typeof error === 'object' && 'code' in error && (error as any).code === 'resource-exhausted')
  );
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  if (isQuotaError(error)) {
    setQuotaExceeded(true);
  }
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isQuotaError(error)) {
      setQuotaExceeded(true);
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

// A autenticação é feita por conta de loja (ver services/authService.ts).
// Nada aqui assina anonimamente: sem sessão válida, as leituras não têm escopo.
export function getCurrentUid(): string | null {
  return auth.currentUser?.uid ?? null;
}

export async function ensureAuthenticated(): Promise<string | null> {
  return auth.currentUser?.uid ?? null;
}

// A lista de lojas em cache é guardada por conta, para que um dispositivo
// partilhado nunca exponha a lista de lojas de outra sessão.
export function getRestaurantsCacheKey(): string {
  return `app_all_restaurants_${auth.currentUser?.uid ?? 'anon'}`;
}

// Tests connection on startup
testConnection();

// --- DB GENERIC RUNNER WRAPPERS ---

async function runFirestoreOp<T>(
  op: () => Promise<T>,
  localFallback: () => T | Promise<T>,
  operationType: OperationType,
  path: string | null
): Promise<T> {
  if (quotaExceeded) {
    console.warn(`[Quota Fallback Mode] Reading ${path} directly from localStorage`);
    return await localFallback();
  }
  try {
    return await op();
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn(`[Quota Limit Exceeded] Firestore quota error on ${operationType} ${path}. Switching dynamically to localStorage.`);
      setQuotaExceeded(true);
      return await localFallback();
    }
    handleFirestoreError(error, operationType, path);
    console.warn(`[Firestore Read Error] Falling back to local storage for ${path}`);
    return await localFallback();
  }
}

async function runFirestoreWrite(
  op: () => Promise<void>,
  localFallback: () => void | Promise<void>,
  operationType: OperationType,
  path: string | null
): Promise<void> {
  if (quotaExceeded) {
    await localFallback();
    return;
  }
  try {
    await op();
  } catch (error) {
    if (isQuotaError(error)) {
      console.warn(`[Quota Limit Exceeded] Firestore write quota hit during ${operationType} on ${path}. Saving to localStorage.`);
      setQuotaExceeded(true);
      await localFallback();
      return;
    }
    handleFirestoreError(error, operationType, path);
    console.warn(`[Firestore Write Error] Swapping to local storage write: ${error}`);
    await localFallback();
  }
}

// --- RESTAURANTS OPERATIONS ---

/**
 * Devolve apenas as lojas da conta autenticada. As regras Firestore obrigam a
 * filtrar por `memberUids`, pelo que uma conta nunca consegue listar outra loja.
 */
export async function getRestaurants(): Promise<AppSettings[]> {
  const uid = auth.currentUser?.uid ?? null;
  if (!uid) return [];

  const path = 'restaurants';
  const cacheKey = getRestaurantsCacheKey();
  return runFirestoreOp<AppSettings[]>(
    async () => {
      const q = query(
        collection(db, 'restaurants'),
        where('memberUids', 'array-contains', uid)
      );
      const snap = await getDocs(q);
      let list = snap.docs.map(d => d.data() as AppSettings);
      // Local edits stay authoritative until Firestore confirms their write.
      const localList: AppSettings[] = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      const dirtyLocal = localList.filter(item =>
        localStorage.getItem(`app_restaurant_settings_dirty_${item.restaurantId}`) === 'true'
      );
      if (dirtyLocal.length) {
        list = list.filter(item => !dirtyLocal.some(local => local.restaurantId === item.restaurantId));
        list.push(...dirtyLocal);
      }
      localStorage.setItem(cacheKey, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(cacheKey);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function getRestaurant(restaurantId: string): Promise<AppSettings | null> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}`;
  return runFirestoreOp<AppSettings | null>(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId);
      const snap = await getDoc(dRef);
      const res = snap.exists() ? (snap.data() as AppSettings) : null;
      if (res) {
        // Sync local list
        const cacheKey = getRestaurantsCacheKey();
        const saved = localStorage.getItem(cacheKey);
        let list: AppSettings[] = saved ? JSON.parse(saved) : [];
        list = list.filter(r => r.restaurantId !== restaurantId);
        list.push(res);
        localStorage.setItem(cacheKey, JSON.stringify(list));
      }
      return res;
    },
    () => {
      const saved = localStorage.getItem(getRestaurantsCacheKey());
      if (saved) {
        const list = JSON.parse(saved) as AppSettings[];
        return list.find(r => r.restaurantId === restaurantId) || null;
      }
      return null;
    },
    OperationType.GET,
    path
  );
}

export async function saveRestaurant(
  restaurant: AppSettings,
  options: { strict?: boolean } = {}
): Promise<void> {
  const uid = auth.currentUser?.uid ?? null;
  if (!uid) {
    throw new Error('AUTH_REQUIRED');
  }

  // A pertença é carimbada no cliente: uma loja criada agora fica ligada à conta
  // que a criou e nunca é gravada sem `memberUids` (que a tornaria inacessível).
  const payload: AppSettings = {
    ...restaurant,
    ownerUid: restaurant.ownerUid || uid,
    memberUids: Array.from(new Set([...(restaurant.memberUids || []), uid])),
  };

  const path = `restaurants/${payload.restaurantId}`;
  const dirtyKey = `app_restaurant_settings_dirty_${payload.restaurantId}`;
  const cacheKey = getRestaurantsCacheKey();
  const saveLocally = () => {
    const saved = localStorage.getItem(cacheKey);
    let list: AppSettings[] = saved ? JSON.parse(saved) : [];
    list = list.filter(r => r.restaurantId !== payload.restaurantId);
    list.push(payload);
    localStorage.setItem(cacheKey, JSON.stringify(list));
    localStorage.setItem(dirtyKey, 'true');
  };
  // Write-through local cache first so an older cloud snapshot cannot replace the edit.
  saveLocally();
  await ensureAuthenticated();

  if (options.strict) {
    await setDoc(
      doc(db, 'restaurants', payload.restaurantId),
      sanitizeForFirestore(payload)
    );
    localStorage.removeItem(dirtyKey);
    return;
  }

  return runFirestoreWrite(
    async () => {
      await setDoc(doc(db, 'restaurants', payload.restaurantId), sanitizeForFirestore(payload));
      const saved = localStorage.getItem(cacheKey);
      let list: AppSettings[] = saved ? JSON.parse(saved) : [];
      list = list.filter(r => r.restaurantId !== payload.restaurantId);
      list.push(payload);
      localStorage.setItem(cacheKey, JSON.stringify(list));
      localStorage.removeItem(dirtyKey);
    },
    saveLocally,
    OperationType.WRITE,
    path
  );
}

/**
 * Migração única de lojas criadas antes do isolamento (documento sem
 * `memberUids`). Liga a conta autenticada à loja cujo `username` corresponde ao
 * utilizador escrito no ecrã de entrada.
 *
 * Não altera nem apaga dados operacionais: apenas acrescenta `ownerUid` e
 * `memberUids` e remove a antiga `password` em texto simples. As regras
 * Firestore limitam a escrita exatamente a essa alteração.
 */
// IDs das unidades criadas pelo instalador original. Servem de ponto de partida
// para a associação única; a lista é completada com o que estiver em cache local.
const LEGACY_STORE_IDS = ['via_1', 'imp_1'];

function legacyCandidates(username: string): string[] {
  const target = username.trim().toLocaleLowerCase('pt-PT');
  const ids = new Set<string>(LEGACY_STORE_IDS);

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('app_all_restaurants')) continue;
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed as AppSettings[]) {
        if (!item?.restaurantId) continue;
        if ((item.username || '').trim().toLocaleLowerCase('pt-PT') !== target) continue;
        ids.add(item.restaurantId);
      }
    }
  } catch {
    // cache local ilegível: seguimos apenas com os IDs conhecidos
  }

  return Array.from(ids);
}

export async function claimLegacyStore(username: string): Promise<AppSettings | null> {
  const uid = auth.currentUser?.uid ?? null;
  const target = username.trim().toLocaleLowerCase('pt-PT');
  if (!uid || !target) return null;

  // Leitura por ID conhecido: não depende de queries com valores nulos (que não
  // encontram documentos onde o campo não existe).
  for (const restaurantId of legacyCandidates(username)) {
    try {
      const snap = await getDoc(doc(db, 'restaurants', restaurantId));
      if (!snap.exists()) continue;

      const data = snap.data() as AppSettings & { password?: string };
      if (data.memberUids && data.memberUids.length > 0) continue;
      if ((data.username || '').trim().toLocaleLowerCase('pt-PT') !== target) continue;

      await updateDoc(doc(db, 'restaurants', restaurantId), {
        ownerUid: uid,
        memberUids: [uid],
        password: deleteField(),
      });
      return { ...data, ownerUid: uid, memberUids: [uid] };
    } catch (error) {
      console.warn(`[Migração] Não foi possível ligar a loja ${restaurantId}:`, error);
    }
  }

  return null;
}

// --- EMPLOYEES OPERATIONS ---

export async function getEmployees(restaurantId: string): Promise<Employee[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/employees`;
  return runFirestoreOp<Employee[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'employees');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as Employee);
      localStorage.setItem(`app_employees_${restaurantId}`, JSON.stringify(list));
      localStorage.setItem(`app_employees_${restaurantId}_synced`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_employees_${restaurantId}`);
      return saved ? JSON.parse(saved) : MOCK_EMPLOYEES;
    },
    OperationType.LIST,
    path
  );
}

export async function saveEmployees(restaurantId: string, employees: Employee[]): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/employees`;
  const saved = localStorage.getItem(`app_employees_${restaurantId}_synced`);
  const previousList: Employee[] = saved ? JSON.parse(saved) : [];

  return runFirestoreWrite(
    async () => {
      const prevMap = new Map(previousList.map(item => [item.id, item]));
      const nextMap = new Map(employees.map(item => [item.id, item]));
      
      const toWrite: Employee[] = [];
      const toDelete: string[] = [];

      for (const item of employees) {
        const prev = prevMap.get(item.id);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(item)) {
          toWrite.push(item);
        }
      }

      for (const prev of previousList) {
        if (!nextMap.has(prev.id)) {
          toDelete.push(prev.id);
        }
      }

      if (toWrite.length === 0 && toDelete.length === 0) {
        return;
      }

      const batch = writeBatch(db);
      for (const emp of toWrite) {
        const dRef = doc(db, 'restaurants', restaurantId, 'employees', emp.id);
        batch.set(dRef, sanitizeForFirestore(emp));
      }
      for (const idToDelete of toDelete) {
        const dRef = doc(db, 'restaurants', restaurantId, 'employees', idToDelete);
        batch.delete(dRef);
      }
      await batch.commit();
      localStorage.setItem(`app_employees_${restaurantId}`, JSON.stringify(employees));
      localStorage.setItem(`app_employees_${restaurantId}_synced`, JSON.stringify(employees));
    },
    () => {
      localStorage.setItem(`app_employees_${restaurantId}`, JSON.stringify(employees));
    },
    OperationType.WRITE,
    path
  );
}

// --- STAFFING TABLE OPERATIONS ---

export async function getStaffingTable(restaurantId: string): Promise<StaffingTableEntry[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/staffing_table`;
  return runFirestoreOp<StaffingTableEntry[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'staffing_table');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as StaffingTableEntry);
      localStorage.setItem(`app_staffing_table_${restaurantId}`, JSON.stringify(list));
      localStorage.setItem(`app_staffing_table_${restaurantId}_synced`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_staffing_table_${restaurantId}`);
      return saved ? JSON.parse(saved) : DEFAULT_STAFFING_TABLE;
    },
    OperationType.LIST,
    path
  );
}

export async function saveStaffingTable(restaurantId: string, staffing: StaffingTableEntry[]): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/staffing_table`;
  const saved = localStorage.getItem(`app_staffing_table_${restaurantId}_synced`);
  const previousList: StaffingTableEntry[] = saved ? JSON.parse(saved) : [];

  return runFirestoreWrite(
    async () => {
      const prevMap = new Map(previousList.map(item => [item.id, item]));
      const nextMap = new Map(staffing.map(item => [item.id, item]));
      
      const toWrite: StaffingTableEntry[] = [];
      const toDelete: string[] = [];

      for (const item of staffing) {
        const prev = prevMap.get(item.id);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(item)) {
          toWrite.push(item);
        }
      }

      for (const prev of previousList) {
        if (!nextMap.has(prev.id)) {
          toDelete.push(prev.id);
        }
      }

      if (toWrite.length === 0 && toDelete.length === 0) {
        return;
      }

      const batch = writeBatch(db);
      for (const s of toWrite) {
        const dRef = doc(db, 'restaurants', restaurantId, 'staffing_table', s.id);
        batch.set(dRef, s);
      }
      for (const idToDelete of toDelete) {
        const dRef = doc(db, 'restaurants', restaurantId, 'staffing_table', idToDelete);
        batch.delete(dRef);
      }
      await batch.commit();
      localStorage.setItem(`app_staffing_table_${restaurantId}`, JSON.stringify(staffing));
      localStorage.setItem(`app_staffing_table_${restaurantId}_synced`, JSON.stringify(staffing));
    },
    () => {
      localStorage.setItem(`app_staffing_table_${restaurantId}`, JSON.stringify(staffing));
    },
    OperationType.WRITE,
    path
  );
}

// --- HISTORY OPERATIONS ---

export async function getHistory(restaurantId: string): Promise<HistoryEntry[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/history`;
  return runFirestoreOp<HistoryEntry[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'history');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as HistoryEntry);
      localStorage.setItem(`app_history_detailed_${restaurantId}`, JSON.stringify(list));
      localStorage.setItem(`app_history_detailed_${restaurantId}_synced`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_history_detailed_${restaurantId}`);
      return saved ? JSON.parse(saved) : MOCK_HISTORY;
    },
    OperationType.LIST,
    path
  );
}

export async function saveHistory(restaurantId: string, history: HistoryEntry[]): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/history`;
  const saved = localStorage.getItem(`app_history_detailed_${restaurantId}_synced`);
  const previousList: HistoryEntry[] = saved ? JSON.parse(saved) : [];

  return runFirestoreWrite(
    async () => {
      const prevMap = new Map(previousList.map(h => [h.id, h]));
      const nextMap = new Map(history.map(h => [h.id, h]));
      
      const toWrite: HistoryEntry[] = [];
      const toDelete: string[] = [];

      for (const h of history) {
        const prev = prevMap.get(h.id);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(h)) {
          toWrite.push(h);
        }
      }

      for (const prev of previousList) {
        if (!nextMap.has(prev.id)) {
          toDelete.push(prev.id);
        }
      }

      if (toWrite.length === 0 && toDelete.length === 0) {
        return;
      }

      const batchSize = 200;
      let currentBatch = writeBatch(db);
      let opCount = 0;

      const commitIfNeeded = async () => {
        if (opCount >= batchSize) {
          await currentBatch.commit();
          currentBatch = writeBatch(db);
          opCount = 0;
        }
      };

      for (const h of toWrite) {
        const dRef = doc(db, 'restaurants', restaurantId, 'history', h.id);
        currentBatch.set(dRef, h);
        opCount++;
        await commitIfNeeded();
      }

      for (const idToDelete of toDelete) {
        const dRef = doc(db, 'restaurants', restaurantId, 'history', idToDelete);
        currentBatch.delete(dRef);
        opCount++;
        await commitIfNeeded();
      }

      if (opCount > 0) {
        await currentBatch.commit();
      }

      localStorage.setItem(`app_history_detailed_${restaurantId}`, JSON.stringify(history));
      localStorage.setItem(`app_history_detailed_${restaurantId}_synced`, JSON.stringify(history));
    },
    () => {
      localStorage.setItem(`app_history_detailed_${restaurantId}`, JSON.stringify(history));
    },
    OperationType.WRITE,
    path
  );
}

// --- SCHEDULES OPERATIONS ---

export async function getSchedules(restaurantId: string): Promise<DailySchedule[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/schedules`;
  return runFirestoreOp<DailySchedule[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'schedules');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as DailySchedule);
      localStorage.setItem(`app_schedules_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_schedules_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveScheduleDoc(restaurantId: string, schedule: DailySchedule): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/schedules/${schedule.date}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'schedules', schedule.date);
      await setDoc(dRef, schedule);
      
      const saved = localStorage.getItem(`app_schedules_${restaurantId}`);
      let list: DailySchedule[] = saved ? JSON.parse(saved) : [];
      list = list.filter(s => s.date !== schedule.date);
      list.push(schedule);
      localStorage.setItem(`app_schedules_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_schedules_${restaurantId}`);
      let list: DailySchedule[] = saved ? JSON.parse(saved) : [];
      list = list.filter(s => s.date !== schedule.date);
      list.push(schedule);
      localStorage.setItem(`app_schedules_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteScheduleDoc(restaurantId: string, date: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/schedules/${date}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'schedules', date);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_schedules_${restaurantId}`);
      if (saved) {
        let list: DailySchedule[] = JSON.parse(saved);
        list = list.filter(s => s.date !== date);
        localStorage.setItem(`app_schedules_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_schedules_${restaurantId}`);
      if (saved) {
        let list: DailySchedule[] = JSON.parse(saved);
        list = list.filter(s => s.date !== date);
        localStorage.setItem(`app_schedules_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- DELIVERIES ---

export async function getDeliveries(restaurantId: string): Promise<DeliveryRecord[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/deliveries`;
  return runFirestoreOp<DeliveryRecord[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'deliveries');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as DeliveryRecord);
      localStorage.setItem(`app_deliveries_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_deliveries_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveDeliveryDoc(restaurantId: string, delivery: DeliveryRecord): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/deliveries/${delivery.id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'deliveries', delivery.id);
      await setDoc(dRef, delivery);
      
      const saved = localStorage.getItem(`app_deliveries_${restaurantId}`);
      let list: DeliveryRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== delivery.id);
      list.push(delivery);
      localStorage.setItem(`app_deliveries_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_deliveries_${restaurantId}`);
      let list: DeliveryRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== delivery.id);
      list.push(delivery);
      localStorage.setItem(`app_deliveries_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteDeliveryDoc(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/deliveries/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'deliveries', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_deliveries_${restaurantId}`);
      if (saved) {
        let list: DeliveryRecord[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_deliveries_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_deliveries_${restaurantId}`);
      if (saved) {
        let list: DeliveryRecord[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_deliveries_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- CREDIT NOTES ---

export async function getCredits(restaurantId: string): Promise<CreditNoteRecord[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/credits`;
  return runFirestoreOp<CreditNoteRecord[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'credits');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as CreditNoteRecord);
      localStorage.setItem(`app_credits_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_credits_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveCreditDoc(restaurantId: string, credit: CreditNoteRecord): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/credits/${credit.id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'credits', credit.id);
      await setDoc(dRef, credit);
      
      const saved = localStorage.getItem(`app_credits_${restaurantId}`);
      let list: CreditNoteRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(c => c.id !== credit.id);
      list.push(credit);
      localStorage.setItem(`app_credits_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_credits_${restaurantId}`);
      let list: CreditNoteRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(c => c.id !== credit.id);
      list.push(credit);
      localStorage.setItem(`app_credits_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteCreditDoc(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/credits/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'credits', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_credits_${restaurantId}`);
      if (saved) {
        let list: CreditNoteRecord[] = JSON.parse(saved);
        list = list.filter(c => c.id !== id);
        localStorage.setItem(`app_credits_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_credits_${restaurantId}`);
      if (saved) {
        let list: CreditNoteRecord[] = JSON.parse(saved);
        list = list.filter(c => c.id !== id);
        localStorage.setItem(`app_credits_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- MONTHLY OPTIONS ---

export async function getMonthlyOps(restaurantId: string, month: string): Promise<MonthlyOperationalData | null> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/monthly_ops/${month}`;
  return runFirestoreOp<MonthlyOperationalData | null>(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'monthly_ops', month);
      const snap = await getDoc(dRef);
      const data = snap.exists() ? (snap.data() as MonthlyOperationalData) : null;
      if (data) {
        localStorage.setItem(`app_monthly_ops_${restaurantId}_${month}`, JSON.stringify(data));
      }
      return data;
    },
    () => {
      const saved = localStorage.getItem(`app_monthly_ops_${restaurantId}_${month}`);
      return saved ? JSON.parse(saved) : null;
    },
    OperationType.GET,
    path
  );
}

export async function saveMonthlyOps(restaurantId: string, monthlyData: MonthlyOperationalData): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/monthly_ops/${monthlyData.month}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'monthly_ops', monthlyData.month);
      await setDoc(dRef, monthlyData);
      localStorage.setItem(`app_monthly_ops_${restaurantId}_${monthlyData.month}`, JSON.stringify(monthlyData));
    },
    () => {
      localStorage.setItem(`app_monthly_ops_${restaurantId}_${monthlyData.month}`, JSON.stringify(monthlyData));
    },
    OperationType.WRITE,
    path
  );
}

// --- COFRE COUNTS (SAFE COUNTS) ---

export async function getCofreCounts(restaurantId: string): Promise<CofreCount[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/cofre_counts`;
  return runFirestoreOp<CofreCount[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'cofre_counts');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as CofreCount);
      localStorage.setItem(`app_cofre_counts_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_cofre_counts_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveCofreCount(restaurantId: string, count: CofreCount): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/cofre_counts/${count.id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'cofre_counts', count.id);
      await setDoc(dRef, count);
      
      const saved = localStorage.getItem(`app_cofre_counts_${restaurantId}`);
      let list: CofreCount[] = saved ? JSON.parse(saved) : [];
      list = list.filter(c => c.id !== count.id);
      list.push(count);
      localStorage.setItem(`app_cofre_counts_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_cofre_counts_${restaurantId}`);
      let list: CofreCount[] = saved ? JSON.parse(saved) : [];
      list = list.filter(c => c.id !== count.id);
      list.push(count);
      localStorage.setItem(`app_cofre_counts_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteCofreCount(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/cofre_counts/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'cofre_counts', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_cofre_counts_${restaurantId}`);
      if (saved) {
        let list: CofreCount[] = JSON.parse(saved);
        list = list.filter(c => c.id !== id);
        localStorage.setItem(`app_cofre_counts_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_cofre_counts_${restaurantId}`);
      if (saved) {
        let list: CofreCount[] = JSON.parse(saved);
        list = list.filter(c => c.id !== id);
        localStorage.setItem(`app_cofre_counts_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- DEPOSITS ---

export async function getDeposits(restaurantId: string): Promise<DepositRecord[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/deposits`;
  return runFirestoreOp<DepositRecord[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'deposits');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as DepositRecord);
      localStorage.setItem(`app_deposits_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_deposits_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveDeposit(restaurantId: string, deposit: DepositRecord): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/deposits/${deposit.id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'deposits', deposit.id);
      await setDoc(dRef, deposit);
      
      const saved = localStorage.getItem(`app_deposits_${restaurantId}`);
      let list: DepositRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== deposit.id);
      list.push(deposit);
      localStorage.setItem(`app_deposits_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_deposits_${restaurantId}`);
      let list: DepositRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== deposit.id);
      list.push(deposit);
      localStorage.setItem(`app_deposits_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteDeposit(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/deposits/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'deposits', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_deposits_${restaurantId}`);
      if (saved) {
        let list: DepositRecord[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_deposits_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_deposits_${restaurantId}`);
      if (saved) {
        let list: DepositRecord[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_deposits_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- CAIXAS SURPRESA ---

export async function getCaixasSurpresa(restaurantId: string): Promise<CaixaSurpresaRecord[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/caixas_surpresa`;
  return runFirestoreOp<CaixaSurpresaRecord[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'caixas_surpresa');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as CaixaSurpresaRecord);
      localStorage.setItem(`app_caixas_surpresa_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_caixas_surpresa_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveCaixaSurpresa(restaurantId: string, record: CaixaSurpresaRecord): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/caixas_surpresa/${record.id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'caixas_surpresa', record.id);
      await setDoc(dRef, record);
      
      const saved = localStorage.getItem(`app_caixas_surpresa_${restaurantId}`);
      let list: CaixaSurpresaRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(c => c.id !== record.id);
      list.push(record);
      localStorage.setItem(`app_caixas_surpresa_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_caixas_surpresa_${restaurantId}`);
      let list: CaixaSurpresaRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(c => c.id !== record.id);
      list.push(record);
      localStorage.setItem(`app_caixas_surpresa_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteCaixaSurpresa(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/caixas_surpresa/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'caixas_surpresa', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_caixas_surpresa_${restaurantId}`);
      if (saved) {
        let list: CaixaSurpresaRecord[] = JSON.parse(saved);
        list = list.filter(c => c.id !== id);
        localStorage.setItem(`app_caixas_surpresa_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_caixas_surpresa_${restaurantId}`);
      if (saved) {
        let list: CaixaSurpresaRecord[] = JSON.parse(saved);
        list = list.filter(c => c.id !== id);
        localStorage.setItem(`app_caixas_surpresa_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- PROSEGUR DEPOSITS ---

export async function getProsegurDeposits(restaurantId: string): Promise<ProsegurDepositRecord[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_deposits`;
  return runFirestoreOp<ProsegurDepositRecord[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'prosegur_deposits');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as ProsegurDepositRecord);
      localStorage.setItem(`app_prosegur_deposits_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_deposits_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveProsegurDeposit(restaurantId: string, deposit: ProsegurDepositRecord): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_deposits/${deposit.id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'prosegur_deposits', deposit.id);
      await setDoc(dRef, deposit);
      
      const saved = localStorage.getItem(`app_prosegur_deposits_${restaurantId}`);
      let list: ProsegurDepositRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== deposit.id);
      list.push(deposit);
      localStorage.setItem(`app_prosegur_deposits_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_deposits_${restaurantId}`);
      let list: ProsegurDepositRecord[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== deposit.id);
      list.push(deposit);
      localStorage.setItem(`app_prosegur_deposits_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteProsegurDeposit(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_deposits/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'prosegur_deposits', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_prosegur_deposits_${restaurantId}`);
      if (saved) {
        let list: ProsegurDepositRecord[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_prosegur_deposits_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_deposits_${restaurantId}`);
      if (saved) {
        let list: ProsegurDepositRecord[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_prosegur_deposits_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- PROSEGUR WEEKLY DEPOSITS ---
export async function getProsegurWeeklyDeposits(restaurantId: string): Promise<ProsegurWeeklyDeposit[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_weekly_deposits`;
  return runFirestoreOp<ProsegurWeeklyDeposit[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'prosegur_weekly_deposits');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as ProsegurWeeklyDeposit);
      localStorage.setItem(`app_prosegur_weekly_deposits_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_weekly_deposits_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveProsegurWeeklyDeposit(restaurantId: string, weekly: ProsegurWeeklyDeposit): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_weekly_deposits/${weekly.id}`;
  const sanitized = JSON.parse(JSON.stringify(weekly));
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'prosegur_weekly_deposits', weekly.id);
      await setDoc(dRef, sanitized);
      
      const saved = localStorage.getItem(`app_prosegur_weekly_deposits_${restaurantId}`);
      let list: ProsegurWeeklyDeposit[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== weekly.id);
      list.push(sanitized);
      localStorage.setItem(`app_prosegur_weekly_deposits_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_weekly_deposits_${restaurantId}`);
      let list: ProsegurWeeklyDeposit[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== weekly.id);
      list.push(sanitized);
      localStorage.setItem(`app_prosegur_weekly_deposits_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteProsegurWeeklyDeposit(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_weekly_deposits/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'prosegur_weekly_deposits', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_prosegur_weekly_deposits_${restaurantId}`);
      if (saved) {
        let list: ProsegurWeeklyDeposit[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_prosegur_weekly_deposits_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_weekly_deposits_${restaurantId}`);
      if (saved) {
        let list: ProsegurWeeklyDeposit[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_prosegur_weekly_deposits_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- PROSEGUR COIN MOVEMENTS ---
export async function getProsegurCoinMovements(restaurantId: string): Promise<ProsegurCoinMovement[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_coin_movements`;
  return runFirestoreOp<ProsegurCoinMovement[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'prosegur_coin_movements');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as ProsegurCoinMovement);
      localStorage.setItem(`app_prosegur_coin_movements_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_coin_movements_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveProsegurCoinMovement(restaurantId: string, coin: ProsegurCoinMovement): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_coin_movements/${coin.id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'prosegur_coin_movements', coin.id);
      await setDoc(dRef, coin);
      
      const saved = localStorage.getItem(`app_prosegur_coin_movements_${restaurantId}`);
      let list: ProsegurCoinMovement[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== coin.id);
      list.push(coin);
      localStorage.setItem(`app_prosegur_coin_movements_${restaurantId}`, JSON.stringify(list));
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_coin_movements_${restaurantId}`);
      let list: ProsegurCoinMovement[] = saved ? JSON.parse(saved) : [];
      list = list.filter(d => d.id !== coin.id);
      list.push(coin);
      localStorage.setItem(`app_prosegur_coin_movements_${restaurantId}`, JSON.stringify(list));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteProsegurCoinMovement(restaurantId: string, id: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/prosegur_coin_movements/${id}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'prosegur_coin_movements', id);
      await deleteDoc(dRef);
      
      const saved = localStorage.getItem(`app_prosegur_coin_movements_${restaurantId}`);
      if (saved) {
        let list: ProsegurCoinMovement[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_prosegur_coin_movements_${restaurantId}`, JSON.stringify(list));
      }
    },
    () => {
      const saved = localStorage.getItem(`app_prosegur_coin_movements_${restaurantId}`);
      if (saved) {
        let list: ProsegurCoinMovement[] = JSON.parse(saved);
        list = list.filter(d => d.id !== id);
        localStorage.setItem(`app_prosegur_coin_movements_${restaurantId}`, JSON.stringify(list));
      }
    },
    OperationType.DELETE,
    path
  );
}

// --- MANAGER TASKS ---
export async function getManagerTasks(restaurantId: string): Promise<ManagerTask[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/manager_tasks`;
  return runFirestoreOp<ManagerTask[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'manager_tasks');
      const snap = await getDocs(q);
      const list = snap.docs.map(d => d.data() as ManagerTask);
      localStorage.setItem(`app_manager_tasks_${restaurantId}`, JSON.stringify(list));
      localStorage.setItem(`app_manager_tasks_${restaurantId}_synced`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_manager_tasks_${restaurantId}`);
      if (saved) return JSON.parse(saved);
      // default tasks if empty
      const defaults: ManagerTask[] = [
        { id: 't1', name: 'Controlo de Temperaturas (Arrefecimento/Aquecimento)', department: 'Qualidade' },
        { id: 't2', name: 'Calibração de Sondas de Temperatura', department: 'Qualidade' },
        { id: 't3', name: 'Preenchimento do Registo de Limpeza da Cozinha', department: 'Higiene' },
        { id: 't4', name: 'Verificação diária do Óleo das Fritadeiras', department: 'Higiene' },
        { id: 't5', name: 'Inventário de Fardas e Equipamento de Proteção', department: 'Recursos Humanos' },
        { id: 't6', name: 'Controlo de Prazos de Validade (Mercadoria)', department: 'Qualidade' },
        { id: 't7', name: 'Verificação do Sistema de Incêndio e Extintores', department: 'Segurança' },
        { id: 't8', name: 'Leitura e Fecho de Caixas Diário', department: 'Financeiro' },
      ];
      localStorage.setItem(`app_manager_tasks_${restaurantId}`, JSON.stringify(defaults));
      return defaults;
    },
    OperationType.LIST,
    path
  );
}

export async function saveManagerTasks(restaurantId: string, tasks: ManagerTask[]): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/manager_tasks`;
  const saved = localStorage.getItem(`app_manager_tasks_${restaurantId}_synced`);
  const previousList: ManagerTask[] = saved ? JSON.parse(saved) : [];

  return runFirestoreWrite(
    async () => {
      const prevMap = new Map(previousList.map(item => [item.id, item]));
      const nextMap = new Map(tasks.map(item => [item.id, item]));

      for (const item of tasks) {
        const prev = prevMap.get(item.id);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(item)) {
          const dRef = doc(db, 'restaurants', restaurantId, 'manager_tasks', item.id);
          await setDoc(dRef, item);
        }
      }

      for (const idToDelete of prevMap.keys()) {
        if (!nextMap.has(idToDelete)) {
          const dRef = doc(db, 'restaurants', restaurantId, 'manager_tasks', idToDelete);
          await deleteDoc(dRef);
        }
      }

      localStorage.setItem(`app_manager_tasks_${restaurantId}`, JSON.stringify(tasks));
      localStorage.setItem(`app_manager_tasks_${restaurantId}_synced`, JSON.stringify(tasks));
    },
    () => {
      localStorage.setItem(`app_manager_tasks_${restaurantId}`, JSON.stringify(tasks));
    },
    OperationType.WRITE,
    path
  );
}

// --- MANAGER WORK CHECKLISTS_HISTORY ---
export async function getManagerChecklists(restaurantId: string): Promise<ManagerTaskChecklist[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/manager_checklists`;
  return runFirestoreOp<ManagerTaskChecklist[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'manager_checklists');
      const snap = await getDocs(q);
      const list = snap.docs
        .map(d => d.data())
        .filter((d: any) => d.id?.startsWith('checklist_') || (d.managerId && d.monthYear && !d.id?.startsWith('clean') && !d.id?.startsWith('extra_'))) as ManagerTaskChecklist[];
      localStorage.setItem(`app_manager_checklists_${restaurantId}`, JSON.stringify(list));
      localStorage.setItem(`app_manager_checklists_${restaurantId}_synced`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_manager_checklists_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveManagerChecklists(restaurantId: string, checklists: ManagerTaskChecklist[]): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/manager_checklists`;
  const saved = localStorage.getItem(`app_manager_checklists_${restaurantId}_synced`);
  const previousList: ManagerTaskChecklist[] = saved ? JSON.parse(saved) : [];

  return runFirestoreWrite(
    async () => {
      const prevMap = new Map(previousList.map(item => [item.id, item]));
      const nextMap = new Map(checklists.map(item => [item.id, item]));

      for (const item of checklists) {
        const prev = prevMap.get(item.id);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(item)) {
          const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', item.id);
          await setDoc(dRef, item);
        }
      }

      for (const idToDelete of prevMap.keys()) {
        if (!nextMap.has(idToDelete)) {
          const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', idToDelete);
          await deleteDoc(dRef);
        }
      }

      localStorage.setItem(`app_manager_checklists_${restaurantId}`, JSON.stringify(checklists));
      localStorage.setItem(`app_manager_checklists_${restaurantId}_synced`, JSON.stringify(checklists));
    },
    () => {
      localStorage.setItem(`app_manager_checklists_${restaurantId}`, JSON.stringify(checklists));
    },
    OperationType.WRITE,
    path
  );
}

// --- DIGITAL AGENDA & EVENTS ---
export async function getAgendaEvents(restaurantId: string): Promise<AgendaEvent[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/agenda_events`;
  return runFirestoreOp<AgendaEvent[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'agenda_events');
      const snap = await getDocs(q);
      let list = snap.docs.map(d => d.data() as AgendaEvent);

      // If remote collection is currently empty, check if we have local events that need to be uploaded to cloud
      if (list.length === 0) {
        const saved = localStorage.getItem(`app_agenda_events_${restaurantId}`);
        if (saved) {
          try {
            const localList: AgendaEvent[] = JSON.parse(saved);
            if (localList.length > 0) {
              for (const item of localList) {
                const dRef = doc(db, 'restaurants', restaurantId, 'agenda_events', item.id);
                await setDoc(dRef, sanitizeForFirestore(item));
              }
              list = localList;
            }
          } catch (e) {
            console.warn("Could not sync local agenda events to cloud:", e);
          }
        }
      }

      // Sort by date ascending then time
      list.sort((a, b) => {
        const dateCmp = a.date.localeCompare(b.date);
        if (dateCmp !== 0) return dateCmp;
        return (a.time || '').localeCompare(b.time || '');
      });
      localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(list));
      localStorage.setItem(`app_agenda_events_${restaurantId}_synced`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_agenda_events_${restaurantId}`);
      if (!saved) return [];
      try {
        const list: AgendaEvent[] = JSON.parse(saved);
        list.sort((a, b) => {
          const dateCmp = a.date.localeCompare(b.date);
          if (dateCmp !== 0) return dateCmp;
          return (a.time || '').localeCompare(b.time || '');
        });
        return list;
      } catch {
        return [];
      }
    },
    OperationType.LIST,
    path
  );
}

export async function saveAgendaEvents(restaurantId: string, events: AgendaEvent[]): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/agenda_events`;
  const saved = localStorage.getItem(`app_agenda_events_${restaurantId}_synced`);
  const previousList: AgendaEvent[] = saved ? JSON.parse(saved) : [];

  return runFirestoreWrite(
    async () => {
      const prevMap = new Map(previousList.map(item => [item.id, item]));
      const nextMap = new Map(events.map(item => [item.id, item]));

      for (const item of events) {
        const prev = prevMap.get(item.id);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(item)) {
          const dRef = doc(db, 'restaurants', restaurantId, 'agenda_events', item.id);
          await setDoc(dRef, sanitizeForFirestore(item));
        }
      }

      for (const idToDelete of prevMap.keys()) {
        if (!nextMap.has(idToDelete)) {
          const dRef = doc(db, 'restaurants', restaurantId, 'agenda_events', idToDelete);
          await deleteDoc(dRef);
        }
      }

      localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(events));
      localStorage.setItem(`app_agenda_events_${restaurantId}_synced`, JSON.stringify(events));
    },
    () => {
      localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(events));
    },
    OperationType.WRITE,
    path
  );
}

export async function saveAgendaEvent(restaurantId: string, event: AgendaEvent): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/agenda_events/${event.id}`;
  const cleanEvent = sanitizeForFirestore(event);
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'agenda_events', event.id);
      await setDoc(dRef, cleanEvent);

      const saved = localStorage.getItem(`app_agenda_events_${restaurantId}`);
      const list: AgendaEvent[] = saved ? JSON.parse(saved) : [];
      const updated = [...list.filter(e => e.id !== event.id), event];
      localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(updated));
      localStorage.setItem(`app_agenda_events_${restaurantId}_synced`, JSON.stringify(updated));
    },
    () => {
      const saved = localStorage.getItem(`app_agenda_events_${restaurantId}`);
      const list: AgendaEvent[] = saved ? JSON.parse(saved) : [];
      const updated = [...list.filter(e => e.id !== event.id), event];
      localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(updated));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteAgendaEvent(restaurantId: string, eventId: string): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/agenda_events/${eventId}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'agenda_events', eventId);
      await deleteDoc(dRef);

      const saved = localStorage.getItem(`app_agenda_events_${restaurantId}`);
      const list: AgendaEvent[] = saved ? JSON.parse(saved) : [];
      const updated = list.filter(e => e.id !== eventId);
      localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(updated));
      localStorage.setItem(`app_agenda_events_${restaurantId}_synced`, JSON.stringify(updated));
    },
    () => {
      const saved = localStorage.getItem(`app_agenda_events_${restaurantId}`);
      const list: AgendaEvent[] = saved ? JSON.parse(saved) : [];
      const updated = list.filter(e => e.id !== eventId);
      localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(updated));
    },
    OperationType.DELETE,
    path
  );
}

/**
 * Real-time synchronization listener for Agenda Events.
 * Triggers instant updates whenever any user adds, updates, or deletes an event.
 */
export function subscribeToAgendaEvents(
  restaurantId: string,
  onUpdate: (events: AgendaEvent[]) => void,
  onError?: (err: any) => void
): () => void {
  const path = `restaurants/${restaurantId}/agenda_events`;
  try {
    const q = collection(db, 'restaurants', restaurantId, 'agenda_events');
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map(d => d.data() as AgendaEvent);
        list.sort((a, b) => {
          const dateCmp = a.date.localeCompare(b.date);
          if (dateCmp !== 0) return dateCmp;
          return (a.time || '').localeCompare(b.time || '');
        });
        localStorage.setItem(`app_agenda_events_${restaurantId}`, JSON.stringify(list));
        localStorage.setItem(`app_agenda_events_${restaurantId}_synced`, JSON.stringify(list));
        onUpdate(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
        if (onError) onError(error);
      }
    );
    return unsubscribe;
  } catch (err) {
    console.error("Error subscribing to agenda events:", err);
    return () => {};
  }
}

// ==========================================
// PLANO DE LIMPEZA (WEEKLY & JANITOR CLEANING)
// ==========================================

export async function getCleaningPlans(restaurantId: string): Promise<CleaningPlanWeek[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/manager_checklists`;
  return runFirestoreOp<CleaningPlanWeek[]>(
    async () => {
      const q = collection(db, 'restaurants', restaurantId, 'manager_checklists');
      const snap = await getDocs(q);
      const list = snap.docs
        .map(d => {
          const data = d.data() as any;
          return {
            ...data,
            id: data.id?.replace(/^cleanplan_/, '') || d.id.replace(/^cleanplan_/, '')
          } as CleaningPlanWeek;
        })
        .filter((d: any) => d.weekStartDate && !d.monthYear && !d.tarefa);
      list.sort((a, b) => b.weekStartDate.localeCompare(a.weekStartDate)); // newest first
      if (list.length > 0) {
        localStorage.setItem(`app_cleaning_plans_${restaurantId}`, JSON.stringify(list));
        localStorage.setItem(`app_cleaning_plans_${restaurantId}_synced`, JSON.stringify(list));
        return list;
      }
      const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    () => {
      const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
      return saved ? JSON.parse(saved) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveCleaningPlan(restaurantId: string, plan: CleaningPlanWeek): Promise<void> {
  await ensureAuthenticated();
  const docId = plan.id.startsWith('cleanplan_') ? plan.id : `cleanplan_${plan.id}`;
  const planToSave = { ...plan, id: docId };
  const path = `restaurants/${restaurantId}/manager_checklists/${docId}`;
  const cleanPlan = sanitizeForFirestore(planToSave);
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', docId);
      await setDoc(dRef, cleanPlan);

      const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
      const list: CleaningPlanWeek[] = saved ? JSON.parse(saved) : [];
      const updated = [...list.filter(p => p.id !== plan.id && p.id !== docId), plan];
      localStorage.setItem(`app_cleaning_plans_${restaurantId}`, JSON.stringify(updated));
      localStorage.setItem(`app_cleaning_plans_${restaurantId}_synced`, JSON.stringify(updated));
    },
    () => {
      const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
      const list: CleaningPlanWeek[] = saved ? JSON.parse(saved) : [];
      const updated = [...list.filter(p => p.id !== plan.id && p.id !== docId), plan];
      localStorage.setItem(`app_cleaning_plans_${restaurantId}`, JSON.stringify(updated));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteCleaningPlan(restaurantId: string, planId: string): Promise<void> {
  await ensureAuthenticated();
  const docId = planId.startsWith('cleanplan_') ? planId : `cleanplan_${planId}`;
  const path = `restaurants/${restaurantId}/manager_checklists/${docId}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', docId);
      await deleteDoc(dRef);

      const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
      const list: CleaningPlanWeek[] = saved ? JSON.parse(saved) : [];
      const updated = list.filter(p => p.id !== planId && p.id !== docId);
      localStorage.setItem(`app_cleaning_plans_${restaurantId}`, JSON.stringify(updated));
      localStorage.setItem(`app_cleaning_plans_${restaurantId}_synced`, JSON.stringify(updated));
    },
    () => {
      const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
      const list: CleaningPlanWeek[] = saved ? JSON.parse(saved) : [];
      const updated = list.filter(p => p.id !== planId && p.id !== docId);
      localStorage.setItem(`app_cleaning_plans_${restaurantId}`, JSON.stringify(updated));
    },
    OperationType.DELETE,
    path
  );
}

export function subscribeToCleaningPlans(
  restaurantId: string,
  onUpdate: (plans: CleaningPlanWeek[]) => void,
  onError?: (err: any) => void
): () => void {
  const path = `restaurants/${restaurantId}/manager_checklists`;
  try {
    const q = collection(db, 'restaurants', restaurantId, 'manager_checklists');
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map(d => {
            const data = d.data() as any;
            return {
              ...data,
              id: data.id?.replace(/^cleanplan_/, '') || d.id.replace(/^cleanplan_/, '')
            } as CleaningPlanWeek;
          })
          .filter((d: any) => d.weekStartDate && !d.monthYear && !d.tarefa);
        list.sort((a, b) => b.weekStartDate.localeCompare(a.weekStartDate));
        if (list.length > 0) {
          localStorage.setItem(`app_cleaning_plans_${restaurantId}`, JSON.stringify(list));
          localStorage.setItem(`app_cleaning_plans_${restaurantId}_synced`, JSON.stringify(list));
          onUpdate(list);
        } else {
          const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
          const localList: CleaningPlanWeek[] = saved ? JSON.parse(saved) : [];
          onUpdate(localList);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
        if (onError) onError(error);
        const saved = localStorage.getItem(`app_cleaning_plans_${restaurantId}`);
        const localList: CleaningPlanWeek[] = saved ? JSON.parse(saved) : [];
        onUpdate(localList);
      }
    );
    return unsubscribe;
  } catch (err) {
    console.error("Error subscribing to cleaning plans:", err);
    return () => {};
  }
}

export async function getCleaningTemplate(restaurantId: string): Promise<CleaningTemplateConfig | null> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/manager_checklists/cleaning_template_default`;
  return runFirestoreOp<CleaningTemplateConfig | null>(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', 'cleaning_template_default');
      const snap = await getDoc(dRef);
      if (snap.exists()) {
        const data = snap.data() as CleaningTemplateConfig;
        localStorage.setItem(`app_cleaning_template_${restaurantId}`, JSON.stringify(data));
        return data;
      }
      const local = localStorage.getItem(`app_cleaning_template_${restaurantId}`);
      return local ? JSON.parse(local) : null;
    },
    () => {
      const local = localStorage.getItem(`app_cleaning_template_${restaurantId}`);
      return local ? JSON.parse(local) : null;
    },
    OperationType.GET,
    path
  );
}

export async function saveCleaningTemplate(restaurantId: string, template: CleaningTemplateConfig): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/manager_checklists/cleaning_template_default`;
  const cleanTemplate = sanitizeForFirestore({ ...template, id: 'cleaning_template_default' });
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', 'cleaning_template_default');
      await setDoc(dRef, cleanTemplate);
      localStorage.setItem(`app_cleaning_template_${restaurantId}`, JSON.stringify(template));
      localStorage.setItem(`app_cleaning_template_${restaurantId}_synced`, JSON.stringify(template));
    },
    () => {
      localStorage.setItem(`app_cleaning_template_${restaurantId}`, JSON.stringify(template));
    },
    OperationType.WRITE,
    path
  );
}

export function subscribeToExtraordinaryCleanings(
  restaurantId: string,
  onUpdate: (tasks: ExtraordinaryCleaningTask[]) => void,
  onError?: (err: any) => void
): () => void {
  const path = `restaurants/${restaurantId}/manager_checklists`;
  try {
    const q = collection(db, 'restaurants', restaurantId, 'manager_checklists');
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map(d => {
            const data = d.data() as any;
            return {
              ...data,
              id: data.id?.replace(/^extra_clean_/, '') || d.id.replace(/^extra_clean_/, '')
            } as ExtraordinaryCleaningTask;
          })
          .filter((d: any) => d.tarefa && d.area && !d.weekStartDate);
        list.sort((a, b) => (b.data || '').localeCompare(a.data || '') || b.createdAt.localeCompare(a.createdAt));
        if (list.length > 0) {
          localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}`, JSON.stringify(list));
          localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}_synced`, JSON.stringify(list));
          onUpdate(list);
        } else {
          const saved = localStorage.getItem(`app_extraordinary_cleanings_${restaurantId}`);
          const localList: ExtraordinaryCleaningTask[] = saved ? JSON.parse(saved) : [];
          onUpdate(localList);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
        if (onError) onError(error);
        const saved = localStorage.getItem(`app_extraordinary_cleanings_${restaurantId}`);
        const localList: ExtraordinaryCleaningTask[] = saved ? JSON.parse(saved) : [];
        onUpdate(localList);
      }
    );
    return unsubscribe;
  } catch (err) {
    console.error("Error subscribing to extraordinary cleanings:", err);
    return () => {};
  }
}

export async function saveExtraordinaryCleaning(
  restaurantId: string,
  task: ExtraordinaryCleaningTask
): Promise<void> {
  await ensureAuthenticated();
  const docId = task.id.startsWith('extra_clean_') ? task.id : `extra_clean_${task.id}`;
  const taskToSave = { ...task, id: docId };
  const path = `restaurants/${restaurantId}/manager_checklists/${docId}`;
  const cleanTask = sanitizeForFirestore(taskToSave);
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', docId);
      await setDoc(dRef, cleanTask);

      const saved = localStorage.getItem(`app_extraordinary_cleanings_${restaurantId}`);
      const list: ExtraordinaryCleaningTask[] = saved ? JSON.parse(saved) : [];
      const updated = [...list.filter(t => t.id !== task.id && t.id !== docId), task];
      localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}`, JSON.stringify(updated));
      localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}_synced`, JSON.stringify(updated));
    },
    () => {
      const saved = localStorage.getItem(`app_extraordinary_cleanings_${restaurantId}`);
      const list: ExtraordinaryCleaningTask[] = saved ? JSON.parse(saved) : [];
      const updated = [...list.filter(t => t.id !== task.id && t.id !== docId), task];
      localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}`, JSON.stringify(updated));
    },
    OperationType.WRITE,
    path
  );
}

export async function deleteExtraordinaryCleaning(
  restaurantId: string,
  taskId: string
): Promise<void> {
  await ensureAuthenticated();
  const docId = taskId.startsWith('extra_clean_') ? taskId : `extra_clean_${taskId}`;
  const path = `restaurants/${restaurantId}/manager_checklists/${docId}`;
  return runFirestoreWrite(
    async () => {
      const dRef = doc(db, 'restaurants', restaurantId, 'manager_checklists', docId);
      await deleteDoc(dRef);

      const saved = localStorage.getItem(`app_extraordinary_cleanings_${restaurantId}`);
      const list: ExtraordinaryCleaningTask[] = saved ? JSON.parse(saved) : [];
      const updated = list.filter(t => t.id !== taskId && t.id !== docId);
      localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}`, JSON.stringify(updated));
      localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}_synced`, JSON.stringify(updated));
    },
    () => {
      const saved = localStorage.getItem(`app_extraordinary_cleanings_${restaurantId}`);
      const list: ExtraordinaryCleaningTask[] = saved ? JSON.parse(saved) : [];
      const updated = list.filter(t => t.id !== taskId && t.id !== docId);
      localStorage.setItem(`app_extraordinary_cleanings_${restaurantId}`, JSON.stringify(updated));
    },
    OperationType.DELETE,
    path
  );
}






// --- MONTHLY OBJECTIVES & FOOD COST ---
export async function getObjectiveMonths(restaurantId: string): Promise<ObjectiveMonth[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/objective_months`;
  return runFirestoreOp<ObjectiveMonth[]>(
    async () => {
      const snap = await getDocs(collection(db, 'restaurants', restaurantId, 'objective_months'));
      const list = snap.docs.map(d => d.data() as ObjectiveMonth).sort((a, b) => b.month.localeCompare(a.month));
      localStorage.setItem(`app_objective_months_${restaurantId}`, JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(`app_objective_months_${restaurantId}`);
      return saved ? JSON.parse(saved) as ObjectiveMonth[] : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveObjectiveMonth(restaurantId: string, month: ObjectiveMonth): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/objective_months/${month.month}`;
  return runFirestoreWrite(
    async () => {
      await setDoc(doc(db, 'restaurants', restaurantId, 'objective_months', month.month), sanitizeForFirestore(month));
      const key = `app_objective_months_${restaurantId}`;
      const current = JSON.parse(localStorage.getItem(key) || '[]') as ObjectiveMonth[];
      localStorage.setItem(key, JSON.stringify([...current.filter(m => m.month !== month.month), month].sort((a, b) => b.month.localeCompare(a.month))));
    },
    () => {
      const key = `app_objective_months_${restaurantId}`;
      const current = JSON.parse(localStorage.getItem(key) || '[]') as ObjectiveMonth[];
      localStorage.setItem(key, JSON.stringify([...current.filter(m => m.month !== month.month), month].sort((a, b) => b.month.localeCompare(a.month))));
    },
    OperationType.WRITE,
    path
  );
}

export async function getObjectiveCriteria(restaurantId: string): Promise<ObjectiveCriteriaSettings | null> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/objective_settings/criteria`;
  return runFirestoreOp<ObjectiveCriteriaSettings | null>(
    async () => {
      const snap = await getDoc(doc(db, 'restaurants', restaurantId, 'objective_settings', 'criteria'));
      const data = snap.exists() ? snap.data() as ObjectiveCriteriaSettings : null;
      if (data) localStorage.setItem(`app_objective_criteria_${restaurantId}`, JSON.stringify(data));
      return data;
    },
    () => {
      const saved = localStorage.getItem(`app_objective_criteria_${restaurantId}`);
      return saved ? JSON.parse(saved) as ObjectiveCriteriaSettings : null;
    },
    OperationType.GET,
    path
  );
}

export async function getObjectiveThemes(restaurantId: string): Promise<ObjectiveThemesSettings | null> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/objective_settings/themes`;
  return runFirestoreOp<ObjectiveThemesSettings | null>(
    async () => {
      const snap = await getDoc(doc(db, 'restaurants', restaurantId, 'objective_settings', 'themes'));
      const data = snap.exists() ? snap.data() as ObjectiveThemesSettings : null;
      if (data) localStorage.setItem(`app_objective_themes_${restaurantId}`, JSON.stringify(data));
      return data;
    },
    () => {
      const saved = localStorage.getItem(`app_objective_themes_${restaurantId}`);
      return saved ? JSON.parse(saved) as ObjectiveThemesSettings : null;
    },
    OperationType.GET,
    path
  );
}

export async function saveObjectiveThemes(restaurantId: string, settings: ObjectiveThemesSettings): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/objective_settings/themes`;
  return runFirestoreWrite(
    async () => {
      await setDoc(doc(db, 'restaurants', restaurantId, 'objective_settings', 'themes'), sanitizeForFirestore(settings));
      localStorage.setItem(`app_objective_themes_${restaurantId}`, JSON.stringify(settings));
    },
    () => { localStorage.setItem(`app_objective_themes_${restaurantId}`, JSON.stringify(settings)); },
    OperationType.WRITE,
    path
  );
}

export async function saveObjectiveCriteria(restaurantId: string, settings: ObjectiveCriteriaSettings): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/objective_settings/criteria`;
  return runFirestoreWrite(
    async () => {
      await setDoc(doc(db, 'restaurants', restaurantId, 'objective_settings', 'criteria'), sanitizeForFirestore(settings));
      localStorage.setItem(`app_objective_criteria_${restaurantId}`, JSON.stringify(settings));
    },
    () => { localStorage.setItem(`app_objective_criteria_${restaurantId}`, JSON.stringify(settings)); },
    OperationType.WRITE,
    path
  );
}

// --- PORTAL & EXTERNAL LINKS ---
export async function getPortalLinksConfig(restaurantId: string): Promise<PortalLinksConfig | null> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/portal_links/config`;
  return runFirestoreOp<PortalLinksConfig | null>(
    async () => {
      const snap = await getDoc(doc(db, 'restaurants', restaurantId, 'portal_links', 'config'));
      const data = snap.exists() ? (snap.data() as PortalLinksConfig) : null;
      if (data) localStorage.setItem(`app_portal_links_${restaurantId}`, JSON.stringify(data));
      return data;
    },
    () => {
      const saved = localStorage.getItem(`app_portal_links_${restaurantId}`);
      return saved ? (JSON.parse(saved) as PortalLinksConfig) : null;
    },
    OperationType.GET,
    path
  );
}

export async function savePortalLinksConfig(restaurantId: string, config: PortalLinksConfig): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/portal_links/config`;
  const cleanConfig = sanitizeForFirestore({ ...config, id: 'config' });
  return runFirestoreWrite(
    async () => {
      await setDoc(doc(db, 'restaurants', restaurantId, 'portal_links', 'config'), cleanConfig);
      localStorage.setItem(`app_portal_links_${restaurantId}`, JSON.stringify(cleanConfig));
    },
    () => {
      localStorage.setItem(`app_portal_links_${restaurantId}`, JSON.stringify(cleanConfig));
    },
    OperationType.WRITE,
    path
  );
}

// --- CONTROLO HAPPY MEAL ---
const hmCollectionsKey = (restaurantId: string) => `app_hm_collections_${restaurantId}`;
const hmMovementsKey = (restaurantId: string) => `app_hm_movements_${restaurantId}`;
const hmAuditsKey = (restaurantId: string) => `app_hm_audits_${restaurantId}`;

export async function getHappyMealCollections(restaurantId: string): Promise<HappyMealCollection[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_collections`;
  return runFirestoreOp<HappyMealCollection[]>(
    async () => {
      const snap = await getDocs(collection(db, 'restaurants', restaurantId, 'happy_meal_collections'));
      const list = snap.docs
        .map(d => d.data() as HappyMealCollection)
        .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
      localStorage.setItem(hmCollectionsKey(restaurantId), JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(hmCollectionsKey(restaurantId));
      return saved ? (JSON.parse(saved) as HappyMealCollection[]) : [];
    },
    OperationType.LIST,
    path
  );
}

export async function saveHappyMealCollection(
  restaurantId: string,
  col: HappyMealCollection
): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_collections/${col.id}`;
  const clean = sanitizeForFirestore(col);
  const updateLocal = () => {
    const saved = localStorage.getItem(hmCollectionsKey(restaurantId));
    const list: HappyMealCollection[] = saved ? JSON.parse(saved) : [];
    const next = [...list.filter(c => c.id !== clean.id), clean].sort((a, b) =>
      (b.startDate || '').localeCompare(a.startDate || '')
    );
    localStorage.setItem(hmCollectionsKey(restaurantId), JSON.stringify(next));
  };
  return runFirestoreWrite(
    async () => {
      await setDoc(doc(db, 'restaurants', restaurantId, 'happy_meal_collections', clean.id), clean);
      updateLocal();
    },
    updateLocal,
    OperationType.WRITE,
    path
  );
}

export async function deleteHappyMealCollection(
  restaurantId: string,
  collectionId: string
): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_collections/${collectionId}`;
  const updateLocal = () => {
    const saved = localStorage.getItem(hmCollectionsKey(restaurantId));
    const list: HappyMealCollection[] = saved ? JSON.parse(saved) : [];
    localStorage.setItem(hmCollectionsKey(restaurantId), JSON.stringify(list.filter(c => c.id !== collectionId)));
  };
  return runFirestoreWrite(
    async () => {
      await deleteDoc(doc(db, 'restaurants', restaurantId, 'happy_meal_collections', collectionId));
      updateLocal();
    },
    updateLocal,
    OperationType.DELETE,
    path
  );
}

export async function getHappyMealMovements(restaurantId: string): Promise<HappyMealMovement[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_movements`;
  return runFirestoreOp<HappyMealMovement[]>(
    async () => {
      const q = query(
        collection(db, 'restaurants', restaurantId, 'happy_meal_movements'),
        orderBy('date', 'desc'),
        limit(300)
      );
      const snap = await getDocs(q);
      const list = snap.docs
        .map(d => d.data() as HappyMealMovement)
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      localStorage.setItem(hmMovementsKey(restaurantId), JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(hmMovementsKey(restaurantId));
      const list: HappyMealMovement[] = saved ? JSON.parse(saved) : [];
      return list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    },
    OperationType.LIST,
    path
  );
}

export async function saveHappyMealMovementBatch(
  restaurantId: string,
  updatedCollection: HappyMealCollection,
  movements: HappyMealMovement[]
): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_movements`;
  const cleanCol = sanitizeForFirestore(updatedCollection);
  const cleanMovements = movements.map(m => sanitizeForFirestore(m));

  const updateLocal = () => {
    const savedCols = localStorage.getItem(hmCollectionsKey(restaurantId));
    const colList: HappyMealCollection[] = savedCols ? JSON.parse(savedCols) : [];
    const nextCols = [...colList.filter(c => c.id !== cleanCol.id), cleanCol].sort((a, b) =>
      (b.startDate || '').localeCompare(a.startDate || '')
    );
    localStorage.setItem(hmCollectionsKey(restaurantId), JSON.stringify(nextCols));

    const savedMovs = localStorage.getItem(hmMovementsKey(restaurantId));
    const movList: HappyMealMovement[] = savedMovs ? JSON.parse(savedMovs) : [];
    const ids = new Set(cleanMovements.map(m => m.id));
    const nextMovs = [...cleanMovements, ...movList.filter(m => !ids.has(m.id))]
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 300);
    localStorage.setItem(hmMovementsKey(restaurantId), JSON.stringify(nextMovs));
  };

  return runFirestoreWrite(
    async () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_collections', cleanCol.id), cleanCol);
      cleanMovements.forEach(mov => {
        batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_movements', mov.id), mov);
      });
      await batch.commit();
      updateLocal();
    },
    updateLocal,
    OperationType.WRITE,
    path
  );
}

export async function revertHappyMealLastMovement(
  restaurantId: string,
  movementId: string,
  restoredCollection: HappyMealCollection | null
): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_movements/${movementId}`;
  const cleanCol = restoredCollection ? sanitizeForFirestore(restoredCollection) : null;

  const updateLocal = () => {
    if (cleanCol) {
      const savedCols = localStorage.getItem(hmCollectionsKey(restaurantId));
      const colList: HappyMealCollection[] = savedCols ? JSON.parse(savedCols) : [];
      const nextCols = [...colList.filter(c => c.id !== cleanCol.id), cleanCol].sort((a, b) =>
        (b.startDate || '').localeCompare(a.startDate || '')
      );
      localStorage.setItem(hmCollectionsKey(restaurantId), JSON.stringify(nextCols));
    }
    const savedMovs = localStorage.getItem(hmMovementsKey(restaurantId));
    const movList: HappyMealMovement[] = savedMovs ? JSON.parse(savedMovs) : [];
    localStorage.setItem(
      hmMovementsKey(restaurantId),
      JSON.stringify(movList.filter(m => m.id !== movementId))
    );
  };

  return runFirestoreWrite(
    async () => {
      const batch = writeBatch(db);
      if (cleanCol) {
        batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_collections', cleanCol.id), cleanCol);
      }
      batch.delete(doc(db, 'restaurants', restaurantId, 'happy_meal_movements', movementId));
      await batch.commit();
      updateLocal();
    },
    updateLocal,
    OperationType.DELETE,
    path
  );
}

export async function getHappyMealAudits(restaurantId: string): Promise<HappyMealAudit[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_audits`;
  return runFirestoreOp<HappyMealAudit[]>(
    async () => {
      const q = query(
        collection(db, 'restaurants', restaurantId, 'happy_meal_audits'),
        orderBy('date', 'desc'),
        limit(100)
      );
      const snap = await getDocs(q);
      const list = snap.docs
        .map(d => d.data() as HappyMealAudit)
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      localStorage.setItem(hmAuditsKey(restaurantId), JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(hmAuditsKey(restaurantId));
      const list: HappyMealAudit[] = saved ? JSON.parse(saved) : [];
      return list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    },
    OperationType.LIST,
    path
  );
}

export async function saveHappyMealAuditAndReconcile(
  restaurantId: string,
  audit: HappyMealAudit,
  updatedCollections: HappyMealCollection[],
  adjustmentMovements: HappyMealMovement[]
): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_audits/${audit.id}`;
  const cleanAudit = sanitizeForFirestore(audit);
  const cleanCols = updatedCollections.map(c => sanitizeForFirestore(c));
  const cleanMovs = adjustmentMovements.map(m => sanitizeForFirestore(m));

  const updateLocal = () => {
    const savedAudits = localStorage.getItem(hmAuditsKey(restaurantId));
    const auditList: HappyMealAudit[] = savedAudits ? JSON.parse(savedAudits) : [];
    const nextAudits = [cleanAudit, ...auditList.filter(a => a.id !== cleanAudit.id)]
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 100);
    localStorage.setItem(hmAuditsKey(restaurantId), JSON.stringify(nextAudits));

    if (cleanCols.length > 0) {
      const savedCols = localStorage.getItem(hmCollectionsKey(restaurantId));
      const colList: HappyMealCollection[] = savedCols ? JSON.parse(savedCols) : [];
      const updatedIds = new Set(cleanCols.map(c => c.id));
      const nextCols = [...colList.filter(c => !updatedIds.has(c.id)), ...cleanCols].sort((a, b) =>
        (b.startDate || '').localeCompare(a.startDate || '')
      );
      localStorage.setItem(hmCollectionsKey(restaurantId), JSON.stringify(nextCols));
    }

    if (cleanMovs.length > 0) {
      const savedMovs = localStorage.getItem(hmMovementsKey(restaurantId));
      const movList: HappyMealMovement[] = savedMovs ? JSON.parse(savedMovs) : [];
      const ids = new Set(cleanMovs.map(m => m.id));
      const nextMovs = [...cleanMovs, ...movList.filter(m => !ids.has(m.id))]
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .slice(0, 300);
      localStorage.setItem(hmMovementsKey(restaurantId), JSON.stringify(nextMovs));
    }
  };

  return runFirestoreWrite(
    async () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_audits', cleanAudit.id), cleanAudit);
      cleanCols.forEach(col => {
        batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_collections', col.id), col);
      });
      cleanMovs.forEach(mov => {
        batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_movements', mov.id), mov);
      });
      await batch.commit();
      updateLocal();
    },
    updateLocal,
    OperationType.WRITE,
    path
  );
}

const hmCalendarKey = (restaurantId: string) => `app_hm_calendar_${restaurantId}`;

export async function getHappyMealCalendarEntries(
  restaurantId: string
): Promise<HappyMealCalendarEntry[]> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_calendar`;
  return runFirestoreOp<HappyMealCalendarEntry[]>(
    async () => {
      const snap = await getDocs(collection(db, 'restaurants', restaurantId, 'happy_meal_calendar'));
      const list = snap.docs
        .map(d => d.data() as HappyMealCalendarEntry)
        .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
      localStorage.setItem(hmCalendarKey(restaurantId), JSON.stringify(list));
      return list;
    },
    () => {
      const saved = localStorage.getItem(hmCalendarKey(restaurantId));
      const list: HappyMealCalendarEntry[] = saved ? JSON.parse(saved) : [];
      return list.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
    },
    OperationType.LIST,
    path
  );
}

export async function saveHappyMealCalendarEntry(
  restaurantId: string,
  entry: HappyMealCalendarEntry
): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_calendar/${entry.id}`;
  const clean = sanitizeForFirestore(entry);
  const updateLocal = () => {
    const saved = localStorage.getItem(hmCalendarKey(restaurantId));
    const list: HappyMealCalendarEntry[] = saved ? JSON.parse(saved) : [];
    const next = [...list.filter(e => e.id !== clean.id), clean].sort((a, b) =>
      (a.startDate || '').localeCompare(b.startDate || '')
    );
    localStorage.setItem(hmCalendarKey(restaurantId), JSON.stringify(next));
  };
  return runFirestoreWrite(
    async () => {
      await setDoc(doc(db, 'restaurants', restaurantId, 'happy_meal_calendar', clean.id), clean);
      updateLocal();
    },
    updateLocal,
    OperationType.WRITE,
    path
  );
}

export async function saveHappyMealCalendarEntriesBatch(
  restaurantId: string,
  entries: HappyMealCalendarEntry[]
): Promise<void> {
  if (entries.length === 0) return;
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_calendar`;
  const cleanList = entries.map(e => sanitizeForFirestore(e));
  const updateLocal = () => {
    const saved = localStorage.getItem(hmCalendarKey(restaurantId));
    const list: HappyMealCalendarEntry[] = saved ? JSON.parse(saved) : [];
    const ids = new Set(cleanList.map(e => e.id));
    const next = [...list.filter(e => !ids.has(e.id)), ...cleanList].sort((a, b) =>
      (a.startDate || '').localeCompare(b.startDate || '')
    );
    localStorage.setItem(hmCalendarKey(restaurantId), JSON.stringify(next));
  };
  return runFirestoreWrite(
    async () => {
      const batch = writeBatch(db);
      cleanList.forEach(item => {
        batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_calendar', item.id), item);
      });
      await batch.commit();
      updateLocal();
    },
    updateLocal,
    OperationType.WRITE,
    path
  );
}

export async function deleteHappyMealCalendarEntry(
  restaurantId: string,
  entryId: string
): Promise<void> {
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_calendar/${entryId}`;
  const updateLocal = () => {
    const saved = localStorage.getItem(hmCalendarKey(restaurantId));
    const list: HappyMealCalendarEntry[] = saved ? JSON.parse(saved) : [];
    localStorage.setItem(
      hmCalendarKey(restaurantId),
      JSON.stringify(list.filter(e => e.id !== entryId))
    );
  };
  return runFirestoreWrite(
    async () => {
      await deleteDoc(doc(db, 'restaurants', restaurantId, 'happy_meal_calendar', entryId));
      updateLocal();
    },
    updateLocal,
    OperationType.DELETE,
    path
  );
}

export async function saveHappyMealCollectionsBatch(
  restaurantId: string,
  collectionsToUpsert: HappyMealCollection[]
): Promise<void> {
  if (collectionsToUpsert.length === 0) return;
  await ensureAuthenticated();
  const path = `restaurants/${restaurantId}/happy_meal_collections`;
  const cleanCols = collectionsToUpsert.map(c => sanitizeForFirestore(c));
  const updateLocal = () => {
    const saved = localStorage.getItem(hmCollectionsKey(restaurantId));
    const list: HappyMealCollection[] = saved ? JSON.parse(saved) : [];
    const ids = new Set(cleanCols.map(c => c.id));
    const next = [...list.filter(c => !ids.has(c.id)), ...cleanCols].sort((a, b) =>
      (b.startDate || '').localeCompare(a.startDate || '')
    );
    localStorage.setItem(hmCollectionsKey(restaurantId), JSON.stringify(next));
  };
  return runFirestoreWrite(
    async () => {
      const batch = writeBatch(db);
      cleanCols.forEach(col => {
        batch.set(doc(db, 'restaurants', restaurantId, 'happy_meal_collections', col.id), col);
      });
      await batch.commit();
      updateLocal();
    },
    updateLocal,
    OperationType.WRITE,
    path
  );
}
