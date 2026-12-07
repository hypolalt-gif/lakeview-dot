import React from 'react';
import {
  AlertCircle, ArrowRight, CheckCircle2, ChevronRight, Info, Loader2, Search, X
} from 'lucide-react';

export function StatusBadge({ status }: { status?: string | null }) {
  const s = (status || 'Unknown').toLowerCase();
  let cls = 'bg-slate-900 text-slate-400 border-slate-700';

  if (['active', 'approved', 'accepted', 'completed', 'executed', 'pass', 'available', 'on duty'].some(k => s.includes(k))) {
    cls = 'bg-emerald-900/30 text-emerald-400 border-emerald-500/20';
  } else if (['pending', 'submitted', 'in progress', 'under investigation', 'scheduled', 'under review', 'assigned', 'interview'].some(k => s.includes(k))) {
    cls = 'bg-amber-900/30 text-amber-400 border-amber-500/20';
  } else if (['loa', 'paused', 'maintenance', 'info requested'].some(k => s.includes(k))) {
    cls = 'bg-sky-900/30 text-sky-400 border-sky-500/20';
  } else if (['rejected', 'denied', 'declined', 'suspended', 'terminated', 'blacklist', 'fail', 'out of service', 'exhausted', 'cancelled'].some(k => s.includes(k))) {
    cls = 'bg-rose-900/30 text-rose-400 border-rose-500/20';
  }

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${cls}`}>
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
    orange: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
    emerald: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    blue: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    rose: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
    slate: 'bg-slate-500/10 text-slate-400 border-slate-500/20'
  };

  return (
    <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="text-lg font-bold text-white mt-1 tabular-nums">{value}</p>
          {sub && <p className="text-[10px] text-slate-500 mt-1">{sub}</p>}
        </div>
        {Icon && (
          <div className={`p-2 rounded-md ${iconColors[accent]}`}>
            <Icon size={16} />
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
    error: 'bg-rose-900/20 border-rose-500/20 text-rose-300',
    success: 'bg-emerald-900/20 border-emerald-500/20 text-emerald-300',
    info: 'bg-sky-900/20 border-sky-500/20 text-sky-300'
  };
  const Icon = type === 'error' ? AlertCircle : type === 'success' ? CheckCircle2 : Info;

  return (
    <div className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border text-sm ${styles[type]}`}>
      <div className="flex items-center gap-2">
        <Icon size={15} className="shrink-0" />
        <span>{message}</span>
      </div>
      {onClose && (
        <button onClick={onClose} className="opacity-70 hover:opacity-100"><X size={14} /></button>
      )}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-8 text-slate-500 dark:text-slate-400 gap-2 text-sm">
      <Loader2 size={16} className="animate-spin text-orange-600" />
      <span>{label}</span>
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-lg'
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto">
      <div className={`bg-[#0a0a0f] border border-purple-500/20 rounded-lg shadow-2xl w-full ${maxWidth} overflow-hidden flex flex-col max-h-[90vh]`}>
        <div className="px-4 py-3 bg-[#050508]/50 text-white flex items-center justify-between border-b border-purple-500/10">
          <h3 className="font-bold text-sm text-white tracking-tight">{title}</h3>
          <button onClick={onClose} className="text-slate-500 hover:text-white"><X size={16} /></button>
        </div>
        <div className="p-4 overflow-y-auto flex-1">{children}</div>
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
      <p className="text-sm text-slate-300 mb-6">{message}</p>
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="px-3.5 py-2 text-sm font-medium rounded border border-slate-700 hover:bg-slate-800 text-slate-300">Cancel</button>
        <button
          onClick={onConfirm}
          className={`px-3.5 py-2 text-sm font-medium rounded text-white ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-purple-600 hover:bg-purple-700'}`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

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
    <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3.5">
      <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-3">{title}</h4>
      {data.length === 0 ? (
        <p className="text-[11px] text-slate-500 py-6 text-center">No recorded data in selected range.</p>
      ) : (
        <div className="space-y-2">
          {data.map((d) => {
            const pct = Math.max(3, Math.round((d.value / maxVal) * 100));
            return (
              <div key={d.label} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                <span className="col-span-3 truncate font-medium text-slate-400" title={d.label}>{d.label}</span>
                <div className="col-span-7 bg-slate-800 rounded h-3 overflow-hidden border border-slate-700">
                  <div
                    className="bg-purple-600 h-full rounded transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="col-span-2 text-right font-mono font-semibold text-slate-200">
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

export function IntelligenceCard({
  title,
  subtitle,
  icon: Icon,
  value,
  accent = 'purple',
  onClick,
  href
}: {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  value?: string | number;
  accent?: 'purple' | 'emerald' | 'blue' | 'rose' | 'orange' | 'slate';
  onClick?: () => void;
  href?: string;
}) {
  const accentClasses: Record<string, string> = {
    purple: 'bg-purple-500/10 border-purple-500/20 text-purple-400 hover:bg-purple-500/20 hover:border-purple-500/30',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20 hover:border-emerald-500/30',
    blue: 'bg-blue-500/10 border-blue-500/20 text-blue-400 hover:bg-blue-500/20 hover:border-blue-500/30',
    rose: 'bg-rose-500/10 border-rose-500/20 text-rose-400 hover:bg-rose-500/20 hover:border-rose-500/30',
    orange: 'bg-orange-500/10 border-orange-500/20 text-orange-400 hover:bg-orange-500/20 hover:border-orange-500/30',
    slate: 'bg-slate-500/10 border-slate-500/20 text-slate-400 hover:bg-slate-500/20 hover:border-slate-500/30'
  };

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (onClick) onClick();
  };

  return (
    <div
      onClick={handleClick}
      className={`group bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3.5 transition-all ${!onClick && !href ? 'cursor-default' : ''}`}
    >
      <div className="flex items-start justify-between mb-2.5">
        <div>
          {Icon && (
            <div className={`w-7 h-7 rounded-md flex items-center justify-center mb-1.5 ${accentClasses[accent]}`}>
              <Icon size={12} />
            </div>
          )}
          <h3 className="font-bold text-sm text-white tracking-tight">{title}</h3>
          {subtitle && <p className="text-[10px] text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {value !== undefined && (
          <div className="text-right">
            <div className="text-xl font-bold text-white">{value}</div>
          </div>
        )}
      </div>
      {(onClick || href) && (
        <div className="mt-3 pt-3 border-t border-purple-500/5 flex items-center gap-1.5 text-[10px] text-purple-400 font-bold">
          Open Section<ArrowRight size={10} className="group-hover:translate-x-1 transition-transform" />
        </div>
      )}
    </div>
  );
}

export function StatPanel({
  label,
  value,
  trend,
  icon: Icon,
  accent = 'slate'
}: {
  label: string;
  value: string | number;
  trend?: { label: string; change: number; positive: boolean };
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  accent?: 'purple' | 'emerald' | 'blue' | 'rose' | 'orange' | 'slate';
}) {
  const accentClasses: Record<string, string> = {
    purple: 'text-purple-400 border-purple-500/20 bg-purple-500/5',
    emerald: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
    blue: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
    rose: 'text-rose-400 border-rose-500/20 bg-rose-500/5',
    orange: 'text-orange-400 border-orange-500/20 bg-orange-500/5',
    slate: 'text-slate-400 border-slate-500/20 bg-slate-500/5'
  };

  return (
    <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
      <div className="flex items-start justify-between mb-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
          <div className="text-lg font-bold text-white mt-0.5 tabular-nums">{value}</div>
        </div>
        {Icon && (
          <div className={`w-6 h-6 rounded flex items-center justify-center ${accentClasses[accent]}`}>
            <Icon size={11} />
          </div>
        )}
      </div>
      {trend && (
        <div className={`flex items-center gap-1 text-[10px] font-bold mt-2 ${trend.positive ? 'text-emerald-400' : 'text-rose-400'}`}>
          {trend.positive ? <ChevronRight size={10} /> : <ChevronRight size={10} rotate={180} />}
          <span>{trend.change}%</span> <span className="text-slate-500 font-normal">{trend.label}</span>
        </div>
      )}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  icon: Icon,
  actions
}: {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-2">
        {Icon && <Icon size={17} className="text-purple-400" />}
        <div>
          <h2 className="text-base font-bold text-white tracking-tight">{title}</h2>
          {subtitle && <p className="text-[10px] text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatusIndicator({
  status,
  label
}: {
  status: 'online' | 'offline' | 'warning' | 'connecting';
  label: string;
}) {
  const styles: Record<string, string> = {
    online: 'bg-emerald-500 text-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.3)]',
    offline: 'bg-rose-500 text-rose-400',
    warning: 'bg-orange-500 text-orange-400',
    connecting: 'bg-slate-500 text-slate-400 animate-pulse'
  };

  return (
    <div className="flex items-center gap-1 text-[10px] font-semibold">
      <span className={`w-2 h-2 rounded-full ${styles[status]}`} />
      <span className="text-slate-300">{label}</span>
    </div>
  );
}

export function PriorityLabel({ priority }: { priority?: string | null }) {
  const p = (priority || 'Normal').toLowerCase();
  const styles: Record<string, string> = {
    high: 'bg-rose-900/20 text-rose-400 border-rose-500/20',
    urgent: 'bg-rose-900/30 text-rose-300 border-rose-500/30',
    normal: 'bg-slate-800/30 text-slate-400 border-slate-700',
    low: 'bg-emerald-900/20 text-emerald-400 border-emerald-500/20'
  };
  return (
    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${styles[p] || styles.normal}`}>
      {priority || 'Normal'}
    </span>
  );
}

export function SearchInput({
  placeholder,
  value,
  onChange,
  onClear
}: {
  placeholder?: string;
  value?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClear?: () => void;
}) {
  return (
    <div className="relative">
      <Search size={13} className="absolute left-3 top-2.5 text-slate-500" />
      <input
        type="text"
        placeholder={placeholder || 'Search…'}
        value={value || ''}
        onChange={onChange}
        className="w-full p-2 pl-9 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50"
      />
      {onClear && value && (
        <button
          onClick={onClear}
          className="absolute right-2 top-2.5 text-slate-500 hover:text-purple-400"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}

export function NotificationItem({
  notification,
  onMarkRead,
  onClick
}: {
  notification: any;
  onMarkRead?: (id: string | number) => void;
  onClick?: (notification: any) => void;
}) {
  const isRead = Boolean(notification.is_read);
  return (
    <div
      onClick={() => onClick?.(notification)}
      className={`p-2.5 text-xs cursor-pointer transition-all ${isRead
        ? 'bg-[#050508]/20 opacity-80'
        : 'bg-purple-500/5 border-l-2 border-l-purple-500'}`}
    >
      <div className="flex items-start justify-between gap-2 mb-0.5">
        <span className={`font-semibold ${isRead ? 'text-slate-400' : 'text-purple-300'}`}>
          {notification.title}
        </span>
        {!isRead && <div className="w-1.5 h-1.5 rounded-full bg-purple-500" />}
      </div>
      <p className="text-[10px] text-slate-500 mb-1">{notification.message}</p>
      <div className="flex items-center gap-2">
        <span className="text-[9px] text-slate-600 font-mono">{notification.created_at ? new Date(notification.created_at).toLocaleString() : '—'}</span>
        {onMarkRead && notification.id !== undefined && (
          <button
            onClick={(e) => { e.stopPropagation(); onMarkRead(notification.id); }}
            className="text-[9px] text-purple-400 hover:text-purple-300 font-bold"
          >
            Mark Read
          </button>
        )}
      </div>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div className={`animate-pulse bg-slate-800/20 rounded ${className}`} />
  );
}

export function EmptyState({
  icon: Icon,
  title,
  subtitle,
  action,
  actionLabel
}: {
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  subtitle?: string;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-6 text-center">
      {Icon && <Icon size={28} className="mx-auto mb-2.5 opacity-15 text-purple-500/40" />}
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
      {subtitle && <p className="text-[11px] text-slate-600 mt-0.5">{subtitle}</p>}
      {action && actionLabel && (
        <button
          onClick={action}
          className="mt-3 px-3 py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-all"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  retryLabel = 'Retry'
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-lg p-4">
      <AlertBanner type="error" message={message} />
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-2 px-3 py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-all"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function Breadcrumb({
  items
}: {
  items: Array<{ label: string; href?: string; onClick?: () => void }>;
}) {
  return (
    <nav className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-slate-600 mb-2">
      {items.map((item, i) => {
        const isLast = i === items.length - 1;
        return (
          <React.Fragment key={item.label}>
            {item.href || item.onClick ? (
              <button
                onClick={item.onClick}
                className="flex items-center gap-1 text-purple-400 hover:text-purple-300"
              >
                {item.label}
              </button>
            ) : (
              <span className="text-slate-600">{item.label}</span>
            )}
            {!isLast && <span className="text-slate-700">›</span>}
          </React.Fragment>
        );
      })}
    </nav>
  );
}

export function GuidancePanel({
  title,
  intro,
  sections,
  open
}: {
  title: string;
  intro?: string;
  sections: Array<{ heading: string; items: Array<{ label: string; description: string }> }>;
  open: boolean;
}) {
  if (!open) return null;
  return (
    <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-lg p-4 mb-6">
      <div className="flex items-center gap-2 mb-3">
        <Info size={14} className="text-purple-400" />
        <h3 className="font-bold text-sm text-white uppercase tracking-tighter">{title}</h3>
      </div>
      {intro && <p className="text-[11px] text-slate-400 mb-4 leading-relaxed">{intro}</p>}
      <div className="space-y-3 text-[11px] text-slate-300">
        {sections.map((section) => (
          <div key={section.heading} className="space-y-1">
            <p className="font-bold text-purple-400 text-[10px] uppercase tracking-wider mb-1">{section.heading}</p>
            {section.items.map((item) => (
              <div key={item.label} className="flex gap-2">
                <span className="font-medium text-slate-200">{item.label}:</span>
                <span className="text-slate-500">{item.description}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageIntro({
  title,
  subtitle,
  who,
  what,
  next
}: {
  title: string;
  subtitle?: string;
  who?: string;
  what?: string;
  next?: string;
}) {
  return (
    <div className="mb-6">
      <div className="flex items-center gap-3 mb-3">
        <h1 className="text-xl font-bold text-white tracking-tight">{title}</h1>
        {subtitle && <span className="text-xs text-purple-400 font-bold uppercase tracking-wider">{subtitle}</span>}
      </div>
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-4 space-y-2 text-[11px] text-slate-300">
        {who && <p className="mb-1"><span className="font-medium text-purple-300">Who:</span> {who}</p>}
        {what && <p className="mb-1"><span className="font-medium text-purple-300">What:</span> {what}</p>}
        {next && <p className="mb-0"><span className="font-medium text-purple-300">Next:</span> {next}</p>}
      </div>
    </div>
  );
}