import React, { useState } from 'react';
import { RestaurantTypology } from '../types';
import { AVAILABLE_TYPOLOGIES } from '../constants';
import {
  Lock,
  User,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
  ShieldCheck,
  Building2,
  Copy,
  Check,
  LogOut,
  RefreshCw,
  KeyRound,
} from 'lucide-react';
import { describeAuthError } from '../services/authService';

export interface RegisterPayload {
  restaurantName: string;
  restaurantType: RestaurantTypology;
  username: string;
  password: string;
}

interface LoginProps {
  onLogin: (username: string, password: string) => Promise<void>;
  onAdopt: (username: string, password: string) => Promise<void>;
  onRegister: (payload: RegisterPayload) => Promise<void>;
}

type LoginMode = 'login' | 'adopt' | 'register';

export const Login: React.FC<LoginProps> = ({ onLogin, onAdopt, onRegister }) => {
  const [mode, setMode] = useState<LoginMode>('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Form State
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [restName, setRestName] = useState('');
  const [restType, setRestType] = useState<RestaurantTypology>('Shopping');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Preencha o utilizador da unidade e a palavra-passe.');
      return;
    }
    setBusy(true);
    try {
      await onLogin(username.trim(), password);
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAdopt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Indique o utilizador e a palavra-passe da unidade que já existe.');
      return;
    }
    if (password.length < 6) {
      setError('A conta de acesso exige uma palavra-passe com pelo menos 6 caracteres.');
      return;
    }
    setBusy(true);
    try {
      await onAdopt(username.trim(), password);
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password || !restName.trim()) {
      setError('Preencha todos os campos obrigatórios da nova unidade.');
      return;
    }
    if (password.length < 6) {
      setError('A palavra-passe tem de ter pelo menos 6 caracteres.');
      return;
    }
    setBusy(true);
    try {
      await onRegister({
        restaurantName: restName.trim(),
        restaurantType: restType,
        username: username.trim(),
        password,
      });
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B331E] flex flex-col items-center justify-center p-4">
      <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden animate-fade-in border border-emerald-900/20">
        <div className="bg-[#134E2E] p-8 text-center text-white border-b-4 border-[#FFC72C]">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white p-0.5 mb-3 shadow-md overflow-hidden">
            <img
              src="/assets/aistudio/image_fd9e65f5.png"
              alt="McDonald's"
              className="w-full h-full object-contain scale-110"
            />
          </div>
          <h1 className="text-3xl font-black uppercase tracking-tight text-white">Controlos</h1>
          <p className="text-[#FFC72C] text-xs font-bold uppercase tracking-widest mt-1">
            Controlos de Gestão Operacional
          </p>
        </div>

        <div className="p-8 bg-white">
          <div className="flex bg-[#F3F8F5] p-1 rounded-2xl mb-8 border border-[#134E2E]/10">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#134E2E] text-[#FFC72C] shadow-sm'
                  : 'text-gray-500 hover:text-[#134E2E]'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#134E2E] text-[#FFC72C] shadow-sm'
                  : 'text-gray-500 hover:text-[#134E2E]'
              }`}
            >
              Nova Loja
            </button>
          </div>

          {error && (
            <div className="bg-red-50 text-red-700 text-xs p-3 rounded-xl flex items-center gap-2 mb-6 border border-red-200 font-bold">
              <AlertCircle size={16} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form
            onSubmit={
              mode === 'register' ? handleRegister : mode === 'adopt' ? handleAdopt : handleLogin
            }
            className="space-y-4"
          >
            {mode === 'register' && (
              <>
                <div className="relative">
                  <Building2 className="absolute left-3 top-3.5 text-[#134E2E]/60" size={18} />
                  <input
                    type="text"
                    placeholder="Nome do Restaurante"
                    value={restName}
                    onChange={e => setRestName(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-[#F6F9F7] border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-[#134E2E] focus:bg-white transition-colors"
                  />
                </div>
                <select
                  value={restType}
                  onChange={e => setRestType(e.target.value as RestaurantTypology)}
                  className="w-full p-3 bg-[#F6F9F7] border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-[#134E2E] focus:bg-white transition-colors"
                >
                  {AVAILABLE_TYPOLOGIES.map(t => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </>
            )}

            <div className="relative">
              <User className="absolute left-3 top-3.5 text-[#134E2E]/60" size={18} />
              <input
                type="text"
                placeholder="Utilizador"
                value={username}
                onChange={e => setUsername(e.target.value)}
                autoComplete="username"
                className="w-full pl-10 pr-4 py-3 bg-[#F6F9F7] border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-[#134E2E] focus:bg-white transition-colors"
              />
            </div>

            <div className="relative">
              <Lock className="absolute left-3 top-3.5 text-[#134E2E]/60" size={18} />
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Palavra-passe"
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                className="w-full pl-10 pr-11 py-3 bg-[#F6F9F7] border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-[#134E2E] focus:bg-white transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-[#134E2E] transition-colors cursor-pointer"
                tabIndex={-1}
                title={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full bg-[#FFC72C] hover:bg-[#E5B01B] disabled:opacity-60 text-[#0B331E] font-black py-4 rounded-2xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2 mt-4 cursor-pointer"
            >
              <span>
                {busy
                  ? 'A validar...'
                  : mode === 'register'
                  ? 'Registar Restaurante'
                  : mode === 'adopt'
                  ? 'Ligar Unidade Existente'
                  : 'Entrar no Sistema'}
              </span>
              {!busy && <ArrowRight size={18} />}
            </button>
          </form>

          {mode === 'login' && (
            <div className="mt-5 pt-4 border-t border-gray-100 text-center">
              <button
                type="button"
                onClick={() => {
                  setMode('adopt');
                  setError('');
                }}
                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#134E2E]/80 hover:text-[#134E2E] transition-colors cursor-pointer"
              >
                <KeyRound size={12} />
                <span>Unidade antiga sem conta? Ligar Unidade</span>
              </button>
            </div>
          )}

          {mode === 'adopt' && (
            <div className="mt-5 pt-4 border-t border-gray-100 space-y-2 text-center">
              <p className="text-[11px] text-gray-500">
                Cria a conta de acesso com este utilizador e liga à loja existente sem alterar os dados atuais.
              </p>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className="text-[11px] font-bold text-[#134E2E] hover:underline cursor-pointer"
              >
                Voltar ao Login
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="fixed bottom-4 text-emerald-100/60 text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5">
        <ShieldCheck size={12} className="text-[#FFC72C]" />
        <span>© Controlos de Gestão</span>
      </div>
    </div>
  );
};

interface UnlinkedAccountScreenProps {
  uid: string;
  email: string | null;
  onRetry: () => void;
  onLogout: () => void;
}

/**
 * Mostrada quando a conta está autenticada mas ainda não pertence a nenhuma loja.
 * Serve de guião para a associação única feita na consola do Firebase.
 */
export const UnlinkedAccountScreen: React.FC<UnlinkedAccountScreenProps> = ({
  uid,
  email,
  onRetry,
  onLogout,
}) => {
  const [copied, setCopied] = useState(false);

  const copyUid = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B331E] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl bg-white rounded-3xl shadow-2xl p-6 sm:p-8 space-y-5 border border-emerald-900/20">
        <div className="flex items-start gap-3">
          <div className="p-3 bg-[#FFFBEB] text-[#0B331E] rounded-2xl border border-[#FFC72C] shrink-0">
            <ShieldCheck size={22} />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#0B331E] tracking-tight">
              Conta sem unidade associada
            </h1>
            <p className="text-xs text-gray-600 mt-1">
              A sessão está ativa, mas esta conta ainda não tem permissão para nenhuma loja.
              Nenhum dado é exposto até a associação ser feita.
            </p>
          </div>
        </div>

        <div className="bg-[#F6F9F7] border border-[#134E2E]/15 rounded-2xl p-4 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#134E2E]">
            Identificador desta conta
          </p>
          {email && (
            <p className="text-xs font-semibold text-gray-700 break-all">{email}</p>
          )}
          <div className="flex items-center gap-2">
            <code className="flex-1 text-[11px] font-mono text-gray-800 bg-white border border-gray-200 rounded-lg px-3 py-2 break-all">
              {uid}
            </code>
            <button
              type="button"
              onClick={copyUid}
              className="shrink-0 p-2.5 rounded-lg bg-[#134E2E] text-[#FFC72C] hover:bg-[#0B331E] transition-colors cursor-pointer"
              title="Copiar identificador"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </button>
          </div>
        </div>

        <div className="text-xs text-gray-600 space-y-2">
          <p className="font-bold text-[#0B331E]">Como ligar esta conta a uma loja:</p>
          <ol className="list-decimal list-inside space-y-1.5">
            <li>
              Termine sessão e use <strong>Ligar Unidade</strong> com o utilizador da
              loja que já existe — é o caminho para lojas criadas antes desta
              atualização.
            </li>
            <li>
              Se a loja for de outra conta, um responsável pode abrir{' '}
              <strong>Firestore → restaurants/&lt;id da loja&gt;</strong> e acrescentar o
              identificador acima ao campo <code className="font-mono">memberUids</code>{' '}
              (array).
            </li>
            <li>Volte aqui e toque em &quot;Verificar novamente&quot;.</li>
          </ol>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onRetry}
            className="flex-1 flex items-center justify-center gap-2 bg-[#FFC72C] text-[#0B331E] font-black text-xs py-3 rounded-xl hover:bg-[#E5B01B] transition-colors cursor-pointer"
          >
            <RefreshCw size={15} /> Verificar novamente
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="flex-1 flex items-center justify-center gap-2 bg-[#F3F8F5] text-[#134E2E] font-bold text-xs py-3 rounded-xl hover:bg-[#E6F0EA] transition-colors cursor-pointer"
          >
            <LogOut size={15} /> Terminar sessão
          </button>
        </div>
      </div>
    </div>
  );
};
