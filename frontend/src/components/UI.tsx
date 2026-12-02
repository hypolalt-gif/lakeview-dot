import React from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export function StatusBadge({ status }: { status?: string | null }) {
  const s = (status || 'Unknown').toLowerCase();
  let cls = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';

  if (['active', 'approved', 'accepted', 'completed', 'executed', 'pass', 'available', 'on duty'].some(k => s.includes(k))) {
    cls = 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  } else if (['pending', 'submitted', 'in progress', 'under investigation', 'scheduled', 'under review', 'assigned', 'interview'].some(k => s.includes(k))) {
    cls = 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  } else if (['loa', 'paused', 'maintenance', 'info requested'].some(k => s.includes(k))) {
    cls = 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800';
  } else if (['rejected', 'denied', 'declined', 'suspended', 'terminated', 'blacklist', 'fail', 'out of service', 'exhausted', 'cancelled'].some(k => s.includes(k))) {
    cls = 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded text-xs font-semibold border ${cls}`}>
      {status || 'Unknown'}
    </span>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent = 'slate'
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  accent?: 'orange' | 'emerald' | 'blue' | 'rose' | 'slate';
}) {
  const iconColors: Record<string, string> = {
    orange: 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
    slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{value}</p>
          {sub && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{sub}</p>}
        </div>
        {Icon && (
          <div className={`p-2.5 rounded-md ${iconColors[accent]}`}>
            <Icon size={18} />
          </div>
        )}
      </div>
    </div>
  );
}

export function AlertBanner({
  type = 'info',
  message,
  onClose
}: {
  type?: 'error' | 'success' | 'info';
  message: string;
  onClose?: () => void;
}) {
  if (!message) return null;
  const styles = {
    error: 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200',
    success: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200',
    info: 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
  };
  const Icon = type === 'error' ? AlertCircle : type === 'success' ? CheckCircle2 : Info;

  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-3 rounded-md border text-sm ${styles[type]}`}>
      <div className="flex items-center gap-2">
        <Icon size={16} className="shrink-0" />
        <span>{message}</span>
      </div>
      {onClose && (
        <button onClick={onClose} className="opacity-70 hover:opacity-100"><X size={15} /></button>
      )}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-12 text-slate-500 dark:text-slate-400 gap-2 text-sm">
      <Loader2 size={18} className="animate-spin text-orange-600" />
      <span>{label}</span>
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-xl'
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
      <div className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl w-full ${maxWidth} overflow-hidden my-auto`}>
        <div className="px-5 py-3.5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b-2 border-orange-500">
          <h3 className="font-bold text-sm uppercase tracking-wide">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={18} /></button>
        </div>
        <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">{message}</p>
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="px-4 py-2 text-sm font-semibold rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800">Cancel</button>
        <button
          onClick={onConfirm}
          className={`px-4 py-2 text-sm font-semibold rounded text-white ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-orange-600 hover:bg-orange-700'}`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

// Lightweight interactive SVG Bar Chart driven by real database records
export function SimpleBarChart({
  title,
  data,
  valueSuffix = ''
}: {
  title: string;
  data: Array<{ label: string; value: number }>;
  valueSuffix?: string;
}) {
  const maxVal = Math.max(1, ...data.map(d => d.value));

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-4">{title}</h4>
      {data.length === 0 ? (
        <p className="text-sm text-slate-400 py-8 text-center">No recorded data in selected range.</p>
      ) : (
        <div className="space-y-2.5">
          {data.map((d) => {
            const pct = Math.max(3, Math.round((d.value / maxVal) * 100));
            return (
              <div key={d.label} className="grid grid-cols-12 items-center gap-2 text-xs">
                <span className="col-span-3 truncate font-medium text-slate-600 dark:text-slate-300" title={d.label}>{d.label}</span>
                <div className="col-span-7 bg-slate-100 dark:bg-slate-800 rounded h-4 overflow-hidden">
                  <div
                    className="bg-orange-600 dark:bg-orange-500 h-full rounded transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="col-span-2 text-right font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {d.value}{valueSuffix}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
