import { useEffect, useState } from 'react';
import { Shield, Clock, FileText, Users, AlertTriangle, PieChart, BarChart3 } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, LoadingBlock, StatCard, SimpleBarChart, StatPanel, SectionHeader } from '../../components/UI';

type EvidenceStats = {
  totalEvidence: number;
  awaitingReview: number;
  recentUploads: number;
  byCategory: Record<string, number>;
  byClassification: { restricted: number; unrestricted: number };
  linkedToActiveInvestigations: number;
  recentlyAccessed: number;
  requiringAttention: number;
};

export function ForensicEvidenceDashboard({ refreshSignal, onMsg }: { refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [stats, setStats] = useState<EvidenceStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('all');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/evidence/stats/dashboard');
      setStats(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load forensic dashboard statistics.');
      onMsg({ type: 'error', text: 'Failed to load forensic evidence dashboard.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  if (loading) return <LoadingBlock label="Loading forensic evidence dashboard…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }
  if (!stats) return null;

  const categories = Object.entries(stats.byCategory).map(([cat, count]) => ({ label: cat, value: count }));

  return (
    <div className="space-y-6">
      <SectionHeader title="Forensic Evidence Dashboard" subtitle="Real-time evidence intelligence and forensic oversight." />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Evidence" value={stats.totalEvidence} icon={Shield} accent="slate" />
        <StatCard label="Awaiting Review" value={stats.awaitingReview} icon={AlertTriangle} accent="orange" />
        <StatCard label="Recent Uploads (7d)" value={stats.recentUploads} icon={Clock} accent="blue" />
        <StatCard label="Requiring Attention" value={stats.requiringAttention} icon={AlertTriangle} accent="rose" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <PieChart size={18} className="text-purple-400" />
              <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Evidence by Classification</p>
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-slate-400">Restricted</span>
              <span className="text-xs font-bold text-rose-400">{stats.byClassification.restricted}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-slate-400">Unrestricted</span>
              <span className="text-xs font-bold text-emerald-400">{stats.byClassification.unrestricted}</span>
            </div>
          </div>
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <FileText size={18} className="text-purple-400" />
              <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Evidence by Category</p>
            </div>
            <div className="flex items-end justify-between gap-2">
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="pl-2 pr-8 py-1 rounded border border-purple-500/10 bg-[#050508]/30 text-[10px] text-slate-300 focus:outline-none focus:border-purple-500/50 appearance-none"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.label} value={c.label}>{c.label}</option>
                ))}
              </select>
            </div>
          </div>
          <SimpleBarChart title="Evidence by Category" data={categories} />
        </div>
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users size={18} className="text-purple-400" />
              <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Investigation Linkage</p>
            </div>
          </div>
          <StatPanel label="Linked to Active Cases" value={stats.linkedToActiveInvestigations} icon={FileText} accent="blue" />
          <StatPanel label="Recently Accessed" value={stats.recentlyAccessed} icon={Clock} accent="emerald" />
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Shield size={18} className="text-purple-400" />
            <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Quick Actions</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            onClick={() => onMsg({ type: 'success', text: 'Navigate to Evidence Gallery' })}
            className="p-4 rounded-lg border border-purple-500/20 bg-[#050508]/30 hover:bg-purple-500/5 hover:border-purple-500 transition-colors flex flex-col items-center gap-2"
          >
            <FileText size={16} className="text-purple-400" />
            <span className="text-[10px] font-bold text-slate-300">Evidence Gallery</span>
          </button>
          <button
            className="p-4 rounded-lg border border-purple-500/20 bg-[#050508]/30 hover:bg-purple-500/5 hover:border-purple-500 transition-colors flex flex-col items-center gap-2"
          >
            <Users size={16} className="text-blue-400" />
            <span className="text-[10px] font-bold text-slate-300">Chain of Custody</span>
          </button>
          <button
            className="p-4 rounded-lg border border-purple-500/20 bg-[#050508]/30 hover:bg-purple-500/5 hover:border-purple-500 transition-colors flex flex-col items-center gap-2"
          >
            <AlertTriangle size={16} className="text-orange-400" />
            <span className="text-[10px] font-bold text-slate-300">Verification</span>
          </button>
          <button
            className="p-4 rounded-lg border border-purple-500/20 bg-[#050508]/30 hover:bg-purple-500/5 hover:border-purple-500 transition-colors flex flex-col items-center gap-2"
          >
            <BarChart3 size={16} className="text-emerald-400" />
            <span className="text-[10px] font-bold text-slate-300">Comparison</span>
          </button>
        </div>
      </div>
    </div>
  );
}