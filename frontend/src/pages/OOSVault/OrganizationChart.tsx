import { useEffect, useState } from 'react';
import { Shield, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, SectionHeader, LoadingBlock, EmptyState } from '../../components/UI';

export function OrganizationChart({ auth: _auth, refreshSignal, onMsg: _onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [orgChart, setOrgChart] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/personnel/org-chart');
      setOrgChart(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load organizational chart.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  if (loading) return <LoadingBlock label="Loading organizational chart…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }
  if (!orgChart) return <EmptyState title="No Data" subtitle="Unable to load organizational chart." />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><Shield size={18} className="text-purple-400" /> Organizational Chart</h2>
          <p className="text-[10px] text-slate-500 mt-1">OOS hierarchy based on actual personnel assignments and supervisor relationships.</p>
        </div>
        <span className={`text-[9px] font-bold uppercase tracking-wider text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded`}>
          {orgChart.total_nodes} personnel
        </span>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3 overflow-x-auto">
        <div className="flex flex-col items-center gap-6">
          {(orgChart.org_chart || []).map((root: any) => (
            <div key={root.id} className="w-full max-w-[600px]">
              <OrgNode node={root} depth={0} />
            </div>
          ))}
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <SectionHeader title="Legend" subtitle="Role indicators" icon={Users} />
        <div className="flex gap-3 mt-2 text-[11px]">
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-purple-500" /> Executive Board / Lead Agent</div>
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Supervisory Agent / Supervisor</div>
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Senior Agent / Agent</div>
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Trainee Agent</div>
        </div>
      </div>
    </div>
  );
}

function OrgNode({ node, depth }: { node: any; depth: number }) {
  const isLead = node.is_lead;
  const isSupervisor = node.is_supervisor && !node.is_lead;
  const isTrainee = node.is_trainee;

  const badgeColor = isLead ? 'bg-purple-500/20 text-purple-400 border-purple-500/30' :
    isSupervisor ? 'bg-blue-500/20 text-blue-400 border-blue-500/30' :
    isTrainee ? 'bg-rose-500/20 text-rose-400 border-rose-500/30' :
    'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';

  const roleLabel = isLead ? 'LEAD' : isSupervisor ? 'SUPERVISOR' : isTrainee ? 'TRAINEE' : 'AGENT';

  const lineStyle = depth > 0 ? 'border-l border-purple-500/20 pl-4' : '';

  return (
    <div className={`flex flex-col items-center gap-1.5 ${lineStyle}`}>
      <div className="relative z-10">
        <div className={`inline-block p-2.5 rounded-lg border text-center min-w-[160px] ${badgeColor}`}>
          <div className="text-[9px] font-bold uppercase tracking-wider opacity-75">{roleLabel}</div>
          <div className="font-bold text-sm text-white">{node.name}</div>
          <div className="text-[10px] text-slate-400 font-mono">{node.employee_id || '—'}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">{node.rank}</div>
          <div className="text-[10px] text-slate-500">{node.status}</div>
        </div>
      </div>
      {(node.children || []).length > 0 && (
        <div className="w-1 h-3 bg-purple-500/20 mt-0.5 mb-0.5" />
      )}
      {(node.children || []).map((child: any) => (
        <div key={child.id} className="flex flex-col items-center gap-1.5">
          <OrgNode node={child} depth={depth + 1} />
        </div>
      ))}
    </div>
  );
}
