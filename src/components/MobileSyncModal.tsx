import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type {
  MobileSyncDirection,
  MobileSyncResult,
  MobileSyncStatus,
} from '../types/models';
import { ModalDialog } from './ModalDialog';

interface MobileSyncModalProps {
  open: boolean;
  pcCounts: {
    projects: number;
    tasks: number;
    subtasks: number;
    notes: number;
  };
  onClose: () => void;
  onSynced: (result: MobileSyncResult) => Promise<void>;
}

function formatSyncTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function MobileSyncModal({
  open,
  pcCounts,
  onClose,
  onSynced,
}: MobileSyncModalProps) {
  const [status, setStatus] = useState<MobileSyncStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [selectedSerial, setSelectedSerial] = useState('');
  const [pendingDirection, setPendingDirection] = useState<MobileSyncDirection | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<MobileSyncResult | null>(null);

  const checkDevices = useCallback(async () => {
    setChecking(true);
    try {
      const next = await window.taskHub.getMobileSyncStatus();
      setStatus(next);
      setSelectedSerial((curr) => {
        if (curr && next.devices.some((d) => d.serial === curr)) return curr;
        return next.devices[0]?.serial ?? '';
      });
    } catch (err) {
      setStatus({
        adbAvailable: false,
        devices: [],
        unauthorizedDevices: [],
        error: err instanceof Error ? err.message : 'Falha ao consultar o celular.',
        lastMobileSyncAt: null,
        lastMobileSyncDirection: null,
      });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setPendingDirection(null);
      setResult(null);
      void checkDevices();
    }
  }, [open, checkDevices]);

  const hasDevice = Boolean(status && status.devices.length > 0);

  const handleConfirmSync = async () => {
    if (!pendingDirection || syncing) return;
    setSyncing(true);
    setResult(null);
    try {
      const res = await window.taskHub.syncWithMobile(
        pendingDirection,
        selectedSerial || undefined
      );
      setResult(res);
      setPendingDirection(null);
      await checkDevices();
      if (res.ok) {
        await onSynced(res);
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      title="Sincronizar com celular"
      dismissible={!syncing}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        {/* Status da conexão ADB */}
        <div
          className="flex items-start justify-between gap-3 rounded-lg p-3.5"
          style={{
            backgroundColor: hasDevice ? 'var(--ok-soft)' : 'var(--surface-alt)',
            border: `1px solid ${hasDevice ? 'var(--ok)' : 'var(--border)'}`,
          }}
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <Smartphone
              size={18}
              className="mt-0.5 shrink-0"
              style={{ color: hasDevice ? 'var(--ok)' : 'var(--ink-muted)' }}
            />
            <div className="min-w-0 text-xs">
              {checking && !status ? (
                <div className="font-medium">Procurando celular via ADB...</div>
              ) : hasDevice && status ? (
                <>
                  <div className="font-semibold" style={{ color: 'var(--ok)' }}>
                    Celular conectado ({status.devices[0].model})
                  </div>
                  <div className="mt-0.5 font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {status.devices.length === 1
                      ? `Serial: ${status.devices[0].serial}`
                      : `${status.devices.length} aparelhos conectados`}
                  </div>
                </>
              ) : status?.unauthorizedDevices.length ? (
                <>
                  <div className="font-semibold" style={{ color: 'var(--warn)' }}>
                    Aguardando autorização no celular
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    Aceite a janela de Depuração USB na tela do aparelho e clique em Verificar.
                  </div>
                </>
              ) : (
                <>
                  <div className="font-semibold">Nenhum celular detectado</div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {status?.error ||
                      'Conecte o cabo USB (ou ADB Wi-Fi) com Depuração USB ativa e mantenha a tela desbloqueada.'}
                  </div>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={checking || syncing}
            onClick={() => void checkDevices()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--surface)',
              border: '1px solid var(--border-strong)',
              color: 'var(--ink)',
            }}
          >
            <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
            Verificar
          </button>
        </div>

        {/* Seletor caso haja múltiplos aparelhos */}
        {status && status.devices.length > 1 && (
          <div>
            <label htmlFor="mobile-sync-device" className="mb-1 block text-xs font-medium">
              Aparelho Android
            </label>
            <select
              id="mobile-sync-device"
              value={selectedSerial}
              disabled={syncing}
              onChange={(e) => setSelectedSerial(e.target.value)}
              className="w-full px-3 py-2 text-xs"
            >
              {status.devices.map((dev) => (
                <option key={dev.serial} value={dev.serial}>
                  {dev.model} ({dev.serial})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Duas opções explícitas de direção */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={!hasDevice || syncing}
            onClick={() => {
              setResult(null);
              setPendingDirection('phone-to-pc');
            }}
            className="flex flex-col items-start gap-2 rounded-xl p-4 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              backgroundColor:
                pendingDirection === 'phone-to-pc' ? 'var(--accent-soft)' : 'var(--surface-alt)',
              border:
                pendingDirection === 'phone-to-pc'
                  ? '1.5px solid var(--accent)'
                  : '1px solid var(--border-strong)',
              color: 'var(--ink)',
            }}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--accent)' }}
              >
                <ArrowDownToLine size={16} />
              </span>
              <span>Celular → Computador</span>
            </div>
            <p className="m-0 text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              Pega projetos, tarefas, subtarefas e notas do celular e atualiza os dados deste computador.
            </p>
          </button>

          <button
            type="button"
            disabled={!hasDevice || syncing}
            onClick={() => {
              setResult(null);
              setPendingDirection('pc-to-phone');
            }}
            className="flex flex-col items-start gap-2 rounded-xl p-4 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              backgroundColor:
                pendingDirection === 'pc-to-phone' ? 'var(--accent-soft)' : 'var(--surface-alt)',
              border:
                pendingDirection === 'pc-to-phone'
                  ? '1.5px solid var(--accent)'
                  : '1px solid var(--border-strong)',
              color: 'var(--ink)',
            }}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--accent)' }}
              >
                <ArrowUpFromLine size={16} />
              </span>
              <span>Computador → Celular</span>
            </div>
            <p className="m-0 text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              Envia os dados atuais deste computador ({pcCounts.projects} proj., {pcCounts.tasks} tarefas) e atualiza o celular.
            </p>
          </button>
        </div>

        {/* Faixa de confirmação com ação segura em foco inicial */}
        {pendingDirection && (
          <div
            className="rounded-lg p-3.5 text-xs"
            style={{
              backgroundColor: 'var(--warn-soft)',
              border: '1px solid var(--warn)',
              color: 'var(--ink)',
            }}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--warn)' }} />
              <div className="flex-1">
                <div className="font-semibold">
                  {pendingDirection === 'phone-to-pc'
                    ? 'Confirmar atualização do computador pelo celular?'
                    : 'Confirmar atualização do celular pelo computador?'}
                </div>
                <p className="mt-1 mb-0 leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                  {pendingDirection === 'phone-to-pc'
                    ? 'As tarefas, subtarefas, projetos e notas do computador passarão a refletir exatamente o estado atual do celular.'
                    : 'Os dados do TaskHub Mobile no celular passarão a refletir exatamente o estado atual deste computador e o app no celular será recarregado.'}{' '}
                  Um backup automático de ambos é salvo antes de aplicar.
                </p>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleConfirmSync()}
                className="inline-flex items-center gap-1.5 rounded-lg border-0 px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {syncing ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" />
                    Sincronizando...
                  </>
                ) : pendingDirection === 'phone-to-pc' ? (
                  <>
                    <Laptop size={13} />
                    Atualizar computador
                  </>
                ) : (
                  <>
                    <Smartphone size={13} />
                    Atualizar celular
                  </>
                )}
              </button>
              <button
                type="button"
                autoFocus
                disabled={syncing}
                onClick={() => setPendingDirection(null)}
                className="rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--ink)',
                }}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Resultado da sincronização */}
        {result && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg p-3.5 text-xs"
            style={{
              backgroundColor: result.ok ? 'var(--ok-soft)' : 'var(--danger-soft)',
              border: `1px solid ${result.ok ? 'var(--ok)' : 'var(--danger)'}`,
              color: result.ok ? 'var(--ink)' : 'var(--danger)',
            }}
          >
            <div className="flex items-start gap-2">
              {result.ok ? (
                <CheckCircle2 size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--ok)' }} />
              ) : (
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{result.message}</div>
                {result.backupDir && (
                  <div
                    className="mt-1 truncate font-mono-num text-[11px]"
                    style={{ color: 'var(--ink-muted)' }}
                    title={result.backupDir}
                  >
                    Backup salvo em: {result.backupDir}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Rodapé informativo */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px]"
          style={{ borderTop: '1px solid var(--border)', color: 'var(--ink-muted)' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck size={13} style={{ color: 'var(--ok)' }} />
            Backup automático antes de cada sincronização
          </span>
          {status?.lastMobileSyncAt && (
            <span className="font-mono-num">
              Última:{' '}
              {status.lastMobileSyncDirection === 'phone-to-pc'
                ? 'Celular → PC'
                : status.lastMobileSyncDirection === 'pc-to-phone'
                  ? 'PC → Celular'
                  : ''}{' '}
              ({formatSyncTime(status.lastMobileSyncAt)})
            </span>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
