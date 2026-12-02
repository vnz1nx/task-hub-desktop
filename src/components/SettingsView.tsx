import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Cloud, ExternalLink, RefreshCw, Smartphone, Unlink } from 'lucide-react';
import type { AppSettings, SettingsPatch, SyncResult, ThemePreference } from '../types/models';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onTestNotification: () => Promise<void>;
  onConnectGoogle: () => Promise<{ ok: boolean; email?: string; error?: string }>;
  onDisconnectGoogle: () => Promise<void>;
  onSyncGoogle: () => Promise<SyncResult>;
  onOpenMobileSync: () => void;
  onOpenExternal: (url: string) => void;
}

export function SettingsView({
  settings,
  onUpdateSettings,
  onTestNotification,
  onConnectGoogle,
  onDisconnectGoogle,
  onSyncGoogle,
  onOpenMobileSync,
  onOpenExternal,
}: SettingsViewProps) {
  const [clientId, setClientId] = useState(settings.googleClientId);
  const [clientSecret, setClientSecret] = useState('');
  const [calendarId, setCalendarId] = useState(settings.googleCalendarId);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [systemIsDark, setSystemIsDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemIsDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setClientId(settings.googleClientId);
    setCalendarId(settings.googleCalendarId);
  }, [settings.googleClientId, settings.googleCalendarId]);

  const applyTheme = async (theme: ThemePreference) => {
    try {
      if (theme === 'system') {
        localStorage.removeItem('color-scheme');
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) meta.setAttribute('content', 'light dark');
      } else {
        localStorage.setItem('color-scheme', theme);
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) meta.setAttribute('content', theme);
      }
    } catch {
      // Ignora indisponibilidade de localStorage
    }
    await onUpdateSettings({ theme });
  };

  const handleSaveGoogleCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    const patch: SettingsPatch = {
      googleClientId: clientId,
      googleCalendarId: calendarId || 'primary',
    };
    if (clientSecret.trim()) {
      patch.googleClientSecret = clientSecret.trim();
    }
    await onUpdateSettings(patch);
    setClientSecret('');
    setStatusMsg('Credenciais salvas de forma criptografada neste computador.');
  };

  const handleConnect = async () => {
    setBusy(true);
    setStatusMsg('Abrindo navegador para autorizar sua conta Google...');
    try {
      const res = await onConnectGoogle();
      if (res.ok) {
        setStatusMsg(`Conta conectada${res.email ? `: ${res.email}` : ''}.`);
      } else {
        setStatusMsg(res.error || 'Não foi possível conectar.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setBusy(true);
    setStatusMsg('Sincronizando Google Tarefas e Google Agenda...');
    try {
      const res = await onSyncGoogle();
      setStatusMsg(res.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scroller flex-1 overflow-y-auto p-6">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <header>
          <h1 className="m-0 text-xl font-bold tracking-tight">Configurações</h1>
          <p className="mt-1 mb-0 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Lembretes nativos do sistema, aparência e sincronização com Google Tarefas e Agenda.
          </p>
        </header>

        {/* Sistema & Lembretes */}
        <section
          className="rounded-xl p-5"
          style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <h2 className="mt-0 mb-4 text-sm font-semibold">Sistema e Lembretes</h2>

          <div className="flex flex-col gap-3.5">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-medium">Iniciar junto com o sistema</div>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Abre o TaskHub automaticamente ao ligar o notebook.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.launchAtLogin}
                onChange={(e) => onUpdateSettings({ launchAtLogin: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-medium">Manter ativo na bandeja do sistema ao fechar</div>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Ao clicar no X, o app fica perto do relógio para continuar disparando lembretes.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.minimizeToTray}
                onChange={(e) => onUpdateSettings({ minimizeToTray: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <label htmlFor="default-reminder" className="block text-xs font-medium">
                  Aviso antecipado padrão
                </label>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Aplicado automaticamente em novas tarefas com horário.
                </div>
              </div>
              <select
                id="default-reminder"
                value={settings.defaultReminderMinutes}
                onChange={(e) =>
                  onUpdateSettings({ defaultReminderMinutes: Number(e.target.value) })
                }
                className="px-2.5 py-1.5 text-xs"
              >
                <option value={0}>Na hora exata</option>
                <option value={5}>5 minutos antes</option>
                <option value={10}>10 minutos antes</option>
                <option value={15}>15 minutos antes</option>
                <option value={30}>30 minutos antes</option>
              </select>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={onTestNotification}
                className="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-alt)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--ink)',
                }}
              >
                <Bell size={14} />
                Enviar notificação de teste
              </button>
            </div>
          </div>
        </section>

        {/* Aparência (3 estados explícitos conforme guia) */}
        <section
          className="rounded-xl p-5"
          style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <h2 className="mt-0 mb-3 text-sm font-semibold">Aparência</h2>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  id: 'system',
                  label: `Sistema (${systemIsDark ? 'Escuro' : 'Claro'})`,
                },
                { id: 'light', label: 'Claro' },
                { id: 'dark', label: 'Escuro' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => applyTheme(opt.id)}
                className="rounded-lg px-3 py-2 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor:
                    settings.theme === opt.id ? 'var(--accent-soft)' : 'var(--surface-alt)',
                  color: settings.theme === opt.id ? 'var(--accent)' : 'var(--ink)',
                  border:
                    settings.theme === opt.id
                      ? '1px solid var(--accent)'
                      : '1px solid var(--border)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Sincronização com Celular */}
        <section
          className="rounded-xl p-5"
          style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone size={17} style={{ color: 'var(--accent)' }} />
              <h2 className="m-0 text-sm font-semibold">TaskHub Mobile (Celular Android)</h2>
            </div>
            <button
              type="button"
              onClick={onOpenMobileSync}
              className="inline-flex items-center gap-1.5 rounded-lg border-0 px-3.5 py-2 text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Smartphone size={13} />
              Sincronizar celular
            </button>
          </div>
          <p className="m-0 text-xs leading-relaxed" style={{ color: 'var(--ink-muted)', maxWidth: '64ch' }}>
            Conecte seu celular via USB (ou ADB Wi-Fi) para escolher entre atualizar o computador com os
            dados do celular ou enviar os dados do computador para o celular, com backup automático.
          </p>
        </section>

        {/* Google Sync */}
        <section
          className="rounded-xl p-5"
          style={{ backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cloud size={17} style={{ color: 'var(--accent)' }} />
              <h2 className="m-0 text-sm font-semibold">Google Tarefas e Google Agenda</h2>
            </div>

            {settings.googleConnected ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--ok-soft)', color: 'var(--ok)' }}
              >
                <CheckCircle2 size={12} />
                Conectado{settings.googleAccountEmail ? ` (${settings.googleAccountEmail})` : ''}
              </span>
            ) : (
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px]"
                style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--ink-muted)' }}
              >
                Modo local (não conectado)
              </span>
            )}
          </div>

          <p className="mt-0 mb-4 text-xs leading-relaxed" style={{ color: 'var(--ink-muted)', maxWidth: '64ch' }}>
            Suas listas e subtarefas sincronizam com o Google Tarefas. Tarefas com horário ou repetição
            também entram no Google Agenda.
          </p>

          <form onSubmit={handleSaveGoogleCreds} className="flex flex-col gap-3">
            <div>
              <label htmlFor="g-client-id" className="mb-1 block text-xs font-medium">
                Google OAuth Client ID (Desktop App)
              </label>
              <input
                id="g-client-id"
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="1234567890-xxxx.apps.googleusercontent.com"
                className="w-full px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div>
              <label htmlFor="g-client-secret" className="mb-1 block text-xs font-medium">
                Google OAuth Client Secret{' '}
                {settings.googleClientSecretConfigured && (
                  <span style={{ color: 'var(--ok)' }}>(salvo com criptografia do sistema)</span>
                )}
              </label>
              <input
                id="g-client-secret"
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={
                  settings.googleClientSecretConfigured
                    ? 'Deixe em branco para manter o segredo atual'
                    : 'GOCSPX-...'
                }
                className="w-full px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="g-cal-id" className="mb-1 block text-xs font-medium">
                  ID da Agenda
                </label>
                <input
                  id="g-cal-id"
                  type="text"
                  value={calendarId}
                  onChange={(e) => setCalendarId(e.target.value)}
                  placeholder="primary"
                  className="w-full px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="g-auto-sync" className="mb-1 block text-xs font-medium">
                  Sincronização automática
                </label>
                <select
                  id="g-auto-sync"
                  value={settings.googleAutoSyncMinutes}
                  onChange={(e) =>
                    onUpdateSettings({ googleAutoSyncMinutes: Number(e.target.value) })
                  }
                  className="w-full px-2.5 py-2 text-xs"
                >
                  <option value={0}>Manual</option>
                  <option value={5}>A cada 5 min</option>
                  <option value={15}>A cada 15 min</option>
                  <option value={30}>A cada 30 min</option>
                </select>
              </div>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-alt)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--ink)',
                }}
              >
                Salvar credenciais
              </button>

              {!settings.googleConnected ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConnect}
                  className="rounded-lg border-0 px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Conectar conta Google
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSync}
                    className="inline-flex items-center gap-1.5 rounded-lg border-0 px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <RefreshCw size={13} />
                    Sincronizar agora
                  </button>
                  <button
                    type="button"
                    onClick={onDisconnectGoogle}
                    className="inline-flex items-center gap-1.5 rounded-lg border-0 px-3 py-2 text-xs font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                  >
                    <Unlink size={13} />
                    Desconectar
                  </button>
                </>
              )}
            </div>
          </form>

          {(statusMsg || settings.lastSyncError || settings.lastSyncAt) && (
            <div
              className="mt-4 rounded-lg p-3 text-xs"
              style={{
                backgroundColor: settings.lastSyncError ? 'var(--danger-soft)' : 'var(--surface-alt)',
                color: settings.lastSyncError ? 'var(--danger)' : 'var(--ink)',
              }}
            >
              {statusMsg && <div>{statusMsg}</div>}
              {settings.lastSyncError && <div className="mt-1">Erro: {settings.lastSyncError}</div>}
              {settings.lastSyncAt && (
                <div className="mt-1 font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Última sincronização:{' '}
                  {new Intl.DateTimeFormat('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  }).format(new Date(settings.lastSyncAt))}
                </div>
              )}
            </div>
          )}

          <details className="mt-4 text-xs" style={{ color: 'var(--ink-muted)' }}>
            <summary className="cursor-pointer font-medium" style={{ color: 'var(--ink)' }}>
              Como gerar Client ID e Client Secret gratuitos (3 minutos)
            </summary>
            <ol className="mt-2 flex flex-col gap-1.5 pl-4 leading-relaxed">
              <li>
                Acesse o{' '}
                <button
                  type="button"
                  onClick={() => onOpenExternal('https://console.cloud.google.com/')}
                  className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-xs underline cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Google Cloud Console <ExternalLink size={11} />
                </button>{' '}
                e crie um projeto (ex.: TaskHub Pessoal).
              </li>
              <li>
                Em <strong>APIs e Serviços &gt; Biblioteca</strong>, ative{' '}
                <strong>Google Tasks API</strong> e <strong>Google Calendar API</strong>.
              </li>
              <li>
                Em <strong>Tela de permissão OAuth</strong>, escolha <strong>Externo</strong> e
                adicione seu próprio e-mail em <em>Usuários de teste</em>.
              </li>
              <li>
                Em <strong>Credenciais &gt; Criar credenciais &gt; ID do cliente OAuth</strong>,
                selecione <strong>App para computador (Desktop app)</strong>.
              </li>
              <li>Copie o Client ID e o Client Secret, cole acima e clique em Conectar conta Google.</li>
            </ol>
          </details>
        </section>
      </div>
    </div>
  );
}
