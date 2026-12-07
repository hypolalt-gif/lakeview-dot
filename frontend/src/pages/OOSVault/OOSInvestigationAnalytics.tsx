import { useEffect, useState } from 'react';
import { Shield, BarChart3, Clock, Users, AlertTriangle, FileText } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, LoadingBlock, SimpleBarChart, StatPanel } from '../../components/UI';

export function OOSInvestigationAnalytics({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

  const loadData = async () => {
    if (!canReviewAll) {
      setError('OOS supervisory authorization is required for analytics.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/analytics');
      setData(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load analytics.');
      onMsg({ type: 'error', text: 'Failed to load investigation analytics.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  if (loading) return <LoadingBlock label="Loading investigation analytics…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }
  if (!data) return null;

  const s = data.stats;
  const byStatus = data.byStatus || [];
  const byPriority = data.byPriority || [];
  const workload = data.investigatorWorkload || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2">
            <BarChart3 size={20} className="text-purple-400" /> Investigation Analytics
          </h2>
          <p className="text-xs text-slate-500 mt-1">OOS case metrics, investigator workload, and operational insights.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatPanel label="Total Cases" value={s.totalCases} icon={Shield} accent="slate" />
        <StatPanel label="Open Cases" value={s.openCases} icon={AlertTriangle} accent="orange" />
        <StatPanel label="Completed" value={s.completedCases} icon={FileText} accent="emerald" />
        <StatPanel label="Dismissed" value={s.dismissedCases} icon={AlertTriangle} accent="rose" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Clock size={18} className="text-purple-400" />
              <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Cases Awaiting Assignment</p>
            </div>
            <span className="text-2xl font-black text-orange-400">{s.awaitingAssignment}</span>
          </div>
          <SimpleBarChart title="Cases by Status" data={byStatus.map((b: any) => ({ label: b.status, value: b.c }))} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users size={18} className="text-purple-400" />
              <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">High Priority Open</p>
            </div>
            <span className="text-2xl font-black text-rose-400">{s.highPriority}</span>
          </div>
          <SimpleBarChart title="Cases by Priority" data={byPriority.map((b: any) => ({ label: b.priority, value: b.c }))} />
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Shield size={18} className="text-purple-400" />
            <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Investigator Workload</p>
          </div>
          <span className="text-xs text-slate-500">Open cases per active OOS investigator</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-purple-500/10">
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Investigator</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Total Cases</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Open Cases</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">High Priority</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Overdue Tasks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-500/5">
              {workload.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500 text-xs">No investigator workload data.</td>
                </tr>
              ) : (
                workload.map((w: any) => (
                  <tr key={w.employee_id || w.id} className="hover:bg-[#050508]/30 transition-colors">
                    <td className="py-3">
                      <span className="font-bold text-sm text-slate-200">{w.display_name}</span>
                      <p className="text-[9px] text-slate-500 font-mono">{w.employee_id}</p>
                    </td>
                    <td className="py-3 text-right">
                      <span className="text-sm font-mono text-white">{w.case_count}</span>
                    </td>
                    <td className="py-3 text-right">
                      <span className={`text-sm font-mono ${w.open_count > 5 ? 'text-rose-400' : 'text-emerald-400'}`}>{w.open_count}</span>
                    </td>
                    <td className="py-3 text-right">
                      <span className="text-sm font-mono text-slate-400">—</span>
                    </td>
                    <td className="py-3 text-right">
                      <span className={`text-sm font-mono ${w.overdue_tasks > 0 ? 'text-rose-400' : 'text-slate-400'}`}>{w.overdue_tasks}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}