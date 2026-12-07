import { useEffect, useState } from 'react';
import { BarChart3, Users, Clock, GraduationCap, Activity, FileText } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, SectionHeader, SimpleBarChart, StatPanel, LoadingBlock, EmptyState } from '../../components/UI';

export function PersonnelAnalytics({ auth: _auth, refreshSignal, onMsg: _onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/personnel/analytics');
      setData(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load personnel analytics.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  if (loading) return <LoadingBlock label="Loading personnel analytics…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }
  if (!data) return <EmptyState title="No Data" subtitle="Unable to load analytics." />;

  const d = data.distribution;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2"><BarChart3 size={20} className="text-purple-400" /> Personnel Analytics</h2>
          <p className="text-xs text-slate-500 mt-1">OOS personnel distribution, training completion, and promotion trends from live database records.</p>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatPanel label="By Rank" value={d.byRank?.reduce((sum: number, r: any) => sum + r.value, 0) || 0} icon={Users} accent="purple" />
        <StatPanel label="By Division" value={d.byDivision?.reduce((sum: number, r: any) => sum + r.value, 0) || 0} icon={Activity} accent="blue" />
        <StatPanel label="Training Completion" value={`${data.trainingCompletion.rate}%`} icon={GraduationCap} accent="emerald" />
        <StatPanel label="Promotion History" value={data.promotionHistory?.length || 0} icon={Clock} accent="rose" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Personnel by Rank" subtitle="Distribution across OOS ranks" icon={Users} />
          <SimpleBarChart title="Rank Distribution" data={d.byRank || []} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Personnel by Division" subtitle="Division assignments" icon={Activity} />
          <SimpleBarChart title="Division Distribution" data={d.byDivision || []} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Personnel by Status" subtitle="Employment status breakdown" icon={Clock} />
          <SimpleBarChart title="Status Distribution" data={d.byStatus || []} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Certification Distribution" subtitle="Active certifications" icon={GraduationCap} />
          <SimpleBarChart title="Certifications" data={data.certificationDistribution || []} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Membership Growth" subtitle="OOS membership over time" icon={Users} />
          <SimpleBarChart title="Monthly Growth" data={data.membershipGrowth || []} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <SectionHeader title="Promotion History" subtitle="New ranks achieved" icon={Clock} />
          <SimpleBarChart title="Promotions by New Rank" data={data.promotionHistory || []} />
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <SectionHeader title="Training Readiness" subtitle="Certification completion rate" icon={GraduationCap} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <StatPanel label="Completed" value={data.trainingCompletion.completed} icon={GraduationCap} accent="emerald" />
          <StatPanel label="Total Records" value={data.trainingCompletion.total} icon={FileText} accent="slate" />
          <StatPanel label="Completion Rate" value={`${data.trainingCompletion.rate}%`} icon={Activity} accent="blue" />
        </div>
      </div>
    </div>
  );
}
