import { useEffect, useState } from 'react';
import { AlertTriangle, FileText, Shield, History, User } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, StatCard } from '../../components/UI';

type AuditLog = {
  id: number;
  action_type: string;
  actor_name: string;
  actor_id?: number | null;
  target_employee_id?: number | null;
  related_record_id?: string | null;
  details?: string | null;
  reason?: string | null;
  created_at?: string;
  source?: string | null;
};

export function OOSAuditLogs({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = auth?.permissions;
  const canReview = Boolean(p?.canReviewOOS || p?.isExecutive);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/audit');
      setLogs(res.data || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load audit logs.');
      onMsg({ type: 'error', text: 'Failed to load audit logs.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  if (loading) return <LoadingBlock label="Loading audit logs…" />;

  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><History size={18} className="text-purple-400" /> Audit Logs</h2>
          <p className="text-[10px] text-slate-500 mt-1">OOS, disciplinary, and complaint activity log. Access requires OOS supervisory authority.</p>
        </div>
      </div>

      {canReview ? (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <StatCard label="Total Log Entries" value={logs.length} icon={FileText} accent="slate" />
            <StatCard label="OOS Actions" value={logs.filter(l => l.action_type.startsWith('OOS')).length} icon={Shield} accent="slate" />
            <StatCard label="Disciplinary" value={logs.filter(l => l.action_type.startsWith('DISCIPLINARY')).length} icon={AlertTriangle} accent="rose" />
            <StatCard label="Complaints" value={logs.filter(l => l.action_type === 'COMPLAINT_SUBMITTED').length} icon={User} accent="blue" />
          </div>
        </div>
      ) : null}

      <div className="space-y-3">
        {logs.length === 0 ? (
          <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-6 text-center">
            <Shield size={28} className="mx-auto mb-2 opacity-20 text-purple-500/30" />
            <p className="text-[10px] text-slate-500 uppercase tracking-wider">No audit log entries</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="p-2.5">Time</th>
                  <th className="p-2.5">Action</th>
                  <th className="p-2.5">Actor</th>
                  <th className="p-2.5">Related Record</th>
                  <th className="p-2.5">Source</th>
                  <th className="p-2.5">Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                    <td className="p-2.5 font-mono text-slate-400">{formatDateTime(l.created_at)}</td>
                    <td className="p-2.5 text-[10px] text-slate-300">
                      <span className="font-mono text-xs text-purple-300">{l.action_type}</span>
                    </td>
                    <td className="p-2.5 text-[10px] text-slate-300">{l.actor_name || 'Unknown'}</td>
                    <td className="p-2.5 text-[10px] text-slate-400 font-mono">{l.related_record_id || '—'}</td>
                    <td className="p-2.5 text-[10px] text-slate-500">{l.source || 'website'}</td>
                    <td className="p-2.5 text-[10px] text-slate-500 truncate max-w-[200px]" title={l.details || l.reason || ''}>
                      {l.details || l.reason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!canReview && (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-6 text-center">
          <Shield size={28} className="mx-auto mb-2 opacity-20 text-purple-500/30" />
          <p className="text-[10px] text-slate-500 uppercase tracking-wider">Audit log access restricted</p>
          <p className="text-[9px] text-slate-600 mt-1">OOS supervisory authorization required to view audit logs.</p>
        </div>
      )}
    </div>
  );
}
