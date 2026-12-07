import { useEffect, useState } from 'react';
import { History, Search, FileText } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, SectionHeader } from '../../components/UI';

type AccessLog = {
  log_id: string;
  evidence_id: string;
  evidence_file_name?: string | null;
  case_code?: string;
  action: string;
  accessed_by_name?: string | null;
  accessed_by_discord_id?: string | null;
  ip_address?: string | null;
  created_at: string;
};

export function AccessHistory({ refreshSignal, onMsg }: { refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [logs, setLogs] = useState<AccessLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('all');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/evidence/access-history');
      setLogs(res.data.access_history || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load access history.');
      onMsg({ type: 'error', text: 'Failed to load evidence access history.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = logs.filter((log) => {
    const matchesSearch = !search ||
      log.evidence_id.toLowerCase().includes(search.toLowerCase()) ||
      (log.evidence_file_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.accessed_by_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.case_code || '').toLowerCase().includes(search.toLowerCase());
    const matchesAction = actionFilter === 'all' || log.action === actionFilter;
    return matchesSearch && matchesAction;
  });

  const actions = [...new Set(logs.map(l => l.action).filter(Boolean))];

  if (loading) return <LoadingBlock label="Loading access history…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeader title="Evidence Access History" subtitle="Immutable audit trail of all evidence access, download, upload, transfer, and verification events." />

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by evidence ID, filename, actor, or case…"
              className="w-full pl-9 pr-4 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="pl-4 pr-10 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Actions</option>
            {actions.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <div className="flex items-center gap-3 text-[10px] text-slate-500">
            <StatCard label="Total Events" value={filtered.length} icon={History} accent="slate" />
            <StatCard label="Unique Evidence" value={new Set(filtered.map(l => l.evidence_id)).size} icon={FileText} accent="blue" />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead>
            <tr className="border-b border-purple-500/10">
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Log ID</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Evidence ID</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Case</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Action</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Actor</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500 text-right">Timestamp</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500 text-right">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/5">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-4 text-center text-slate-500 text-[10px]">
                  <History size={28} className="mx-auto mb-2 opacity-20" />
                  <p>No access history records found.</p>
                </td>
              </tr>
            ) : (
              filtered.map((log) => (
                <tr key={log.log_id} className="hover:bg-[#050508]/30 transition-colors">
                  <td className="py-2.5">
                    <span className="font-mono font-bold text-xs text-purple-300">{log.log_id}</span>
                  </td>
                  <td className="py-2.5">
                    <span className="font-mono text-xs text-slate-300">{log.evidence_id}</span>
                    <p className="text-[9px] text-slate-500 mt-1 truncate max-w-[120px]" title={log.evidence_file_name || ''}>{log.evidence_file_name || '—'}</p>
                  </td>
                  <td className="py-2.5">
                    <span className="text-[10px] text-slate-400 font-mono">{log.case_code || '—'}</span>
                  </td>
                  <td className="py-2.5">
                    <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${log.action === 'download' ? 'text-blue-400 border-blue-500/20 bg-blue-500/5' : log.action === 'upload' ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : log.action === 'transfer' ? 'text-purple-400 border-purple-500/20 bg-purple-500/5' : log.action === 'verify' ? 'text-orange-400 border-orange-500/20 bg-orange-500/5' : 'text-slate-400 border-slate-500/20 bg-slate-500/5'}`}>
                      {log.action}
                    </span>
                  </td>
                  <td className="py-2.5">
                    <span className="text-[10px] text-slate-300">{log.accessed_by_name || 'Unknown'}</span>
                    <p className="text-[9px] text-slate-500 font-mono">{log.accessed_by_discord_id || '—'}</p>
                  </td>
                  <td className="py-2.5 text-right">
                    <span className="text-[9px] font-mono text-slate-400">{formatDateTime(log.created_at)}</span>
                  </td>
                  <td className="py-2.5 text-right">
                    <span className="text-[9px] text-slate-500 font-mono">{log.ip_address || '—'}</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatCard({ label, value, icon: Icon, accent = 'slate' }: { label: string; value: number; icon?: React.ComponentType<{ size?: number; className?: string }>; accent?: string }) {
  const accentClasses: Record<string, string> = {
    purple: 'bg-purple-500/10 border-purple-500/20 text-purple-400',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    blue: 'bg-blue-500/10 border-blue-500/20 text-blue-400',
    rose: 'bg-rose-500/10 border-rose-500/20 text-rose-400',
    orange: 'bg-orange-500/10 border-orange-500/20 text-orange-400',
    slate: 'bg-slate-500/10 border-slate-500/20 text-slate-400'
  };
  return (
    <div className="p-3 rounded-lg border flex items-center gap-3">
      {Icon && <div className={`w-6 h-6 rounded flex items-center justify-center ${accentClasses[accent]}`}><Icon size={11} /></div>}
      <div>
        <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="text-lg font-bold text-white tabular-nums">{value}</p>
      </div>
    </div>
  );
}