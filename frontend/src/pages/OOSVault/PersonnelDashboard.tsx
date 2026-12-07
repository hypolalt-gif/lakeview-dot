import { useEffect, useState } from 'react';
import { Users, Clock, Shield, Activity, GraduationCap, ArrowRight, FileText } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, IntelligenceCard, SimpleBarChart, StatPanel, SectionHeader, LoadingBlock, EmptyState } from '../../components/UI';

export function PersonnelDashboard({ auth: _auth, refreshSignal, onMsg: _onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/personnel/dashboard');
      setStats(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load personnel dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  if (loading) return <LoadingBlock label="Loading personnel intelligence…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }
  if (!stats) return <EmptyState title="No Data" subtitle="Unable to load personnel statistics." />;

  const s = stats.stats;
  const c = stats.charts;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2"><Shield size={20} className="text-purple-400" /> Personnel Intelligence</h2>
          <p className="text-xs text-slate-500 mt-1">OOS personnel distribution, activity, and readiness metrics from live database records.</p>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <IntelligenceCard
          title="Total Personnel"
          subtitle="Active OOS members"
          icon={Users}
          value={s.totalPersonnel}
          accent="purple"
        />
        <IntelligenceCard
          title="Active Investigators"
          subtitle="Ready for assignment"
          icon={Shield}
          value={s.activeInvestigators}
          accent="emerald"
        />
        <IntelligenceCard
          title="Trainees"
          subtitle="In training program"
          icon={GraduationCap}
          value={s.trainees}
          accent="blue"
        />
        <IntelligenceCard
          title="On Leave / Inactive"
          subtitle="Not available for duty"
          icon={Clock}
          value={s.onLeave + s.inactivePersonnel}
          accent="rose"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Personnel by Rank" subtitle="Distribution across OOS ranks" icon={Users} />
          <SimpleBarChart title="Rank Distribution" data={c.byRank || []} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Personnel by Division" subtitle="Division assignments" icon={Activity} />
          <SimpleBarChart title="Division Distribution" data={c.byDivision || []} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Training Readiness" subtitle="Certification completion" icon={GraduationCap} />
          <div className="space-y-3">
            <StatPanel label="Completed" value={s.trainingCompletion.completed} icon={GraduationCap} accent="emerald" />
            <StatPanel label="In Progress" value={s.trainingCompletion.inProgress} icon={Clock} accent="blue" />
            <StatPanel label="Failed" value={s.trainingCompletion.failed} icon={Shield} accent="rose" />
            <StatPanel label="Total Records" value={s.trainingCompletion.total} icon={FileText} accent="slate" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Recently Added Members" subtitle="Newest OOS personnel" icon={ArrowRight} />
          <div className="space-y-3">
            {(stats.recentlyAdded || []).length === 0 ? (
              <EmptyState title="No Recent Additions" subtitle="No new OOS members added recently." />
            ) : (
              <>
                {(stats.recentlyAdded || []).map((m: any) => (
                  <div key={m.id} className="flex items-center gap-3 p-3 bg-[#050508]/20 rounded-lg border border-purple-500/5">
                    <div className="w-8 h-8 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400 text-xs font-bold">
                      {m.display_name?.charAt(0) || '?'}
                    </div>
                    <div className="flex-1">
                      <div className="text-sm font-semibold text-white">{m.display_name}</div>
                      <div className="text-xs text-slate-400 font-mono">{m.employee_id || '—'}</div>
                    </div>
                    <span className="text-xs font-bold text-purple-300">{m.oos_role || 'Agent'}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Recent Rank Changes" subtitle="Promotions and demotions" icon={Activity} />
          <div className="space-y-3">
            {(stats.recentRankChanges || []).length === 0 ? (
              <EmptyState title="No Rank Changes" subtitle="No recent rank changes recorded." />
            ) : (
              <>
                {(stats.recentRankChanges || []).map((m: any) => (
                  <div key={m.id} className="flex items-center gap-3 p-3 bg-[#050508]/20 rounded-lg border border-purple-500/5">
                    <div className="w-8 h-8 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400 text-xs font-bold">
                      {m.display_name?.charAt(0) || '?'}
                    </div>
                    <div className="flex-1">
                      <div className="text-sm font-semibold text-white">{m.display_name}</div>
                      <div className="text-xs text-slate-400 font-mono">{m.employee_id || '—'}</div>
                    </div>
                    <div className="text-xs text-slate-300">{m.old_rank || '—'} → <span className="text-emerald-400">{m.new_rank}</span></div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <SectionHeader title="Pending Personnel Actions" subtitle="Items requiring attention" icon={Shield} />
        <StatPanel label="Pending Disciplinary Reviews" value={s.pendingActions} icon={Shield} accent={s.pendingActions > 0 ? 'rose' : 'emerald'} />
        <p className="text-xs text-slate-500 mt-3">Disciplinary actions awaiting secondary review. OOS Lead Agents and Executive Board can review these in the Disciplinary Reviews section.</p>
      </div>
    </div>
  );
}
