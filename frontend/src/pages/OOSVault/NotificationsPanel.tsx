import { useState } from 'react';
import { Bell, X, Shield } from 'lucide-react';
import { api } from '../../lib/api';

const CATEGORY_LABELS: Record<string, string> = {
  general: 'General',
  oos: 'OOS',
  disciplinary: 'Disciplinary',
  evidence: 'Evidence',
  case: 'Case',
  report: 'Report',
  investigation: 'Investigation',
  assignment: 'Assignment',
  announcement: 'Announcement'
};

const CATEGORY_COLORS: Record<string, string> = {
  general: 'text-slate-400 border-slate-500/20 bg-slate-500/5',
  oos: 'text-purple-400 border-purple-500/20 bg-purple-500/5',
  disciplinary: 'text-rose-400 border-rose-500/20 bg-rose-500/5',
  evidence: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
  case: 'text-orange-400 border-orange-500/20 bg-orange-500/5',
  report: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
  investigation: 'text-purple-400 border-purple-500/20 bg-purple-500/5',
  assignment: 'text-sky-400 border-sky-500/20 bg-sky-500/5',
  announcement: 'text-slate-400 border-slate-500/20 bg-slate-500/5'
};

export function NotificationsPanel({
  notifications,
  onClose
}: {
  notifications: any[];
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);

  async function markAllRead() {
    setLoading(true);
    try {
      await api.post('/api/operations/notifications/read-all');
    } catch {
      // Ignore errors
    } finally {
      setLoading(false);
    }
  }

  async function markSingleRead(id: string | number) {
    try {
      await api.patch(`/api/operations/notifications/${id}/read`);
    } catch {
      // Ignore errors
    }
  }

  const unread = notifications.filter(n => !n.is_read);

  return (
    <div className="absolute right-0 mt-2 w-96 bg-[#0a0a0f] border border-purple-500/20 rounded-xl shadow-2xl z-50 overflow-hidden flex flex-col">
      <div className="p-4 border-b border-purple-500/10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-purple-400" />
          <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Notifications</h3>
        </div>
        <div className="flex items-center gap-2">
          {unread.length > 0 && (
            <button
              onClick={markAllRead}
              disabled={loading}
              className="text-[9px] font-bold text-purple-400 hover:text-purple-300 disabled:opacity-50"
            >
              {loading ? 'Marking…' : 'Mark all read'}
            </button>
          )}
          <button onClick={onClose} className="text-[9px] text-slate-500 hover:text-slate-300">
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="max-h-96 overflow-y-auto">
        <div className="px-4 py-3 border-b border-purple-500/5 flex items-center justify-between">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Recent</span>
          <span className={`text-[9px] font-bold ${unread.length > 0 ? 'text-purple-400' : 'text-emerald-400'}`}>
            {unread.length} unread
          </span>
        </div>

        {notifications.length === 0 ? (
          <div className="p-6 text-center text-slate-500 text-xs">
            <Shield size={24} className="mx-auto mb-2 opacity-20" />
            <p>No notifications.</p>
          </div>
        ) : (
          <div className="divide-y divide-purple-500/5">
            {notifications.map((n) => {
              const id = n.id || n.notification_id;
              const isUnread = !n.is_read;
              const category = String(n.type || 'general').toLowerCase();
              const color = CATEGORY_COLORS[category] || CATEGORY_COLORS.general;
              return (
                <div
                  key={String(id)}
                  onClick={() => onClose()}
                  className={`p-4 text-xs cursor-pointer hover:bg-purple-500/5 transition-colors ${isUnread ? 'border-l-2 border-l-purple-500 bg-purple-500/3' : 'bg-transparent'}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1">
                      <span className={`font-bold text-slate-200 ${isUnread ? '' : 'opacity-70'}`}>{n.title}</span>
                      <span className={`px-1.5 py-0 rounded text-[9px] font-bold border ${color}`}>
                        {CATEGORY_LABELS[category] || category}
                      </span>
                    </div>
                    {!isUnread && (
                      <span className="w-2 h-2 rounded-full bg-slate-600" />
                    )}
                  </div>
                  <p className="text-[9px] text-slate-500 mb-2 line-clamp-2">{n.message}</p>
                  <div className="flex items-center justify-between">
                    <span className="text-[8px] text-slate-600 font-mono">
                      {n.created_at ? new Date(n.created_at).toLocaleString() : '—'}
                    </span>
                    {isUnread && (
                      <button
                        onClick={(e) => { e.stopPropagation(); markSingleRead(id); }}
                        className="text-[8px] text-purple-400 hover:text-purple-300 font-bold"
                      >
                        Read
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {notifications.length > 0 && (
        <div className="p-3 border-t border-purple-500/5 bg-[#050508]/50">
          <button
            onClick={markAllRead}
            disabled={loading}
            className="w-full px-4 py-2 text-[10px] font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/10 disabled:opacity-50 transition-all"
          >
            {loading ? 'Marking…' : `Mark All ${unread.length} Read`}
          </button>
        </div>
      )}
    </div>
  );
}