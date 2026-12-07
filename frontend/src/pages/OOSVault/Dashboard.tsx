import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, FileText, FolderOpen, Shield, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, LoadingBlock, StatCard, StatusBadge } from '../../components/UI';

type DashboardStats = {
  stats: {
    openCases: number;
    completedCases: number;
    dismissedCases: number;
    totalComplaints: number;
    pendingSecondary: number;
    pendingLead: number;
    totalDisciplinary: number;
  };
  investigators: Array<{ id: number; employee_id: string; display_name: string; rank: string; oos_role: string }>;
};

export function VaultDashboard({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const p = auth?.permissions;

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/dashboard');
      if (!res.data || !res.data.stats) {
        setError('Dashboard returned no data.');
        onMsg({ type: 'error', text: 'Dashboard returned no data.' });
        setStats(null);
        return;
      }
      setStats(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load vault dashboard.');
      onMsg({ type: 'error', text: 'Failed to load dashboard data.' });
      setStats(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadDashboard(); }, [refreshSignal]);

  const canReview = Boolean(p?.canReviewOOS || p?.isExecutive);

  if (loading) return <LoadingBlock label="Loading OOS Vault Dashboard…" />;

  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-4 text-center py-8">
        <Shield size={28} className="mx-auto mb-2 text-slate-600 opacity-50" />
        <p className="text-[10px] text-slate-500">No dashboard data available.</p>
      </div>
    );
  }

  const s = stats;
  const safeStats = {
    openCases: s.stats?.openCases ?? 0,
    completedCases: s.stats?.completedCases ?? 0,
    dismissedCases: s.stats?.dismissedCases ?? 0,
    totalComplaints: s.stats?.totalComplaints ?? 0,
    pendingSecondary: s.stats?.pendingSecondary ?? 0,
    pendingLead: s.stats?.pendingLead ?? 0,
    totalDisciplinary: s.stats?.totalDisciplinary ?? 0,
  };
  const investigators = s.investigators || [];

  const quickActions = [
    { key: 'create_case', label: 'Open New Case', icon: FolderOpen, desc: 'Start a new OOS investigation case' },
    { key: 'create_report', label: 'Submit Report', icon: FileText, desc: 'File an investigation report' },
    { key: 'view_evidence', label: 'Browse Evidence', icon: Shield, desc: 'Review uploaded case evidence' },
    { key: 'directory', label: 'Personnel Directory', icon: Users, desc: 'View OOS investigator roster', perm: 'isOOSLead' },
    { key: 'training', label: 'Training Academy', icon: AlertTriangle, desc: 'Investigator training modules' },
    { key: 'disciplinary', label: 'Pending Reviews', icon: Shield, desc: 'Review disciplinary actions', perm: 'canReviewOOS' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><Shield size={18} className="text-purple-400" /> Command Dashboard</h2>
          <p className="text-[10px] text-slate-500 mt-1">OOS headquarters overview — real-time data from secure backend systems.</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="px-3 py-1.5 rounded border border-purple-500/20 bg-purple-500/5 text-purple-400 text-xs font-bold hover:bg-purple-500/10 transition-all flex items-center gap-1.5">
            <Shield size={12} className="animate-pulse" /> Live
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="Open Cases" value={safeStats.openCases} icon={FolderOpen} accent="orange" />
        <StatCard label="Completed" value={safeStats.completedCases} icon={FileText} accent="emerald" />
        <StatCard label="Pending Secondary" value={safeStats.pendingSecondary} icon={Shield} accent="blue" />
        <StatCard label="Pending Lead Agent" value={safeStats.pendingLead} icon={Shield} accent="rose" />
        <StatCard label="Total Complaints" value={safeStats.totalComplaints} icon={AlertTriangle} accent="slate" />
        <StatCard label="Disciplinary Actions" value={safeStats.totalDisciplinary} icon={Shield} accent="slate" />
        <StatCard label="Dismissed" value={safeStats.dismissedCases} icon={Shield} />
        <StatCard label="OOS Investigators" value={investigators.length} icon={Users} accent="slate" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3 shadow-[0_4px_20px_rgba(0,0,0,0.4)]">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <FolderOpen size={14} className="text-purple-400" />
              <h3 className="font-bold text-sm text-white uppercase tracking-tighter">Active Investigations</h3>
            </div>
            {canReview && (
              <button className="text-[10px] text-purple-400 font-bold hover:text-purple-300 flex items-center gap-1">
                View all <ArrowRight size={12} />
              </button>
            )}
          </div>
          <div className="space-y-2">
            <div className="text-center py-6 text-slate-500 text-xs">
              <Shield size={20} className="mx-auto mb-2 opacity-30" />
              <p>Use the Investigations section to view and manage active cases.</p>
            </div>
          </div>
        </div>

        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3 shadow-[0_4px_20px_rgba(0,0,0,0.4)]">
          <h3 className="font-bold text-sm text-white uppercase tracking-tighter mb-3 flex items-center gap-2">
            <Shield size={14} className="text-purple-400" /> Quick Actions
          </h3>
          <div className="space-y-1.5">
            {quickActions
              .filter(a => !a.perm || (p?.[a.perm as keyof any] || p?.isExecutive))
              .map((a) => (
                <button
                  key={a.key}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/50 text-left hover:bg-purple-500/5 hover:border-purple-500/20 transition-all text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 rounded border border-purple-500/20 bg-purple-500/5 flex items-center justify-center">
                      <a.icon size={11} className="text-purple-400" />
                    </div>
                    <div>
                      <div className="font-semibold text-xs text-white">{a.label}</div>
                      <div className="text-[9px] text-slate-500">{a.desc}</div>
                    </div>
                  </div>
                  <ArrowRight size={10} className="text-purple-500/30" />
                </button>
              ))}
          </div>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3 shadow-[0_4px_20px_rgba(0,0,0,0.4)]">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2">
            <Users size={14} className="text-purple-400" /> Investigator Activity
          </h3>
          <span className="text-[10px] text-slate-500">Subject to your access permissions</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                <th className="p-2.5">Investigator</th>
                <th className="p-2.5 font-mono">Employee ID</th>
                <th className="p-2.5">OOS Rank</th>
                <th className="p-2.5">Department Rank</th>
                <th className="p-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody>
              {investigators.length === 0 ? (
                <tr><td colSpan={5} className="p-3 text-center text-slate-500 text-xs">No active OOS investigators.</td></tr>
              ) : (
                investigators.map((inv) => (
                  <tr key={inv.id} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                    <td className="p-2.5 text-slate-300">{inv.display_name}</td>
                    <td className="p-2.5 font-mono text-slate-400">{inv.employee_id}</td>
                    <td className="p-2.5 text-purple-300 text-xs">{inv.oos_role || 'Agent'}</td>
                    <td className="p-2.5 text-slate-400">{inv.rank}</td>
                    <td className="p-2.5 text-right"><StatusBadge status="active" /></td>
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
