import { useEffect, useState } from 'react';
import { Shield, Users, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, LoadingBlock, StatusBadge } from '../../components/UI';

type Assignment = {
  id: number;
  case_id: string;
  case_title: string;
  case_status: string;
  case_priority: string;
  agent_id: number;
  agent_name: string;
  agent_employee_id: string;
  assigned_by_id?: number | null;
  assigned_by_name?: string;
  assigned_at?: string;
  workload_count: number;
  open_count: number;
};

type InvestigatorWorkload = {
  id: number;
  employee_id: string;
  display_name: string;
  rank: string;
  oos_role: string;
  total_cases: number;
  open_cases: number;
  high_priority: number;
  overdue_tasks: number;
};

export function OOSInvestigatorAssignments({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [workloads, setWorkloads] = useState<InvestigatorWorkload[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);
  const currentUserId = auth?.employee?.id;

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [aRes, wRes] = await Promise.all([
        api.get('/api/oos/cases'),
        api.get('/api/oos/analytics')
      ]);
      const cases = aRes.data || [];
      const workloadsData = wRes.data.investigatorWorkload || [];

      const caseAssignments: Assignment[] = cases.map((c: any) => {
        const assignedId = c.assigned_agent_id;
        const workload = workloadsData.find((w: any) => w.id === assignedId);
        return {
          id: c.id,
          case_id: c.case_id,
          case_title: c.title,
          case_status: c.status,
          case_priority: c.priority,
          agent_id: assignedId || 0,
          agent_name: c.investigator_name || 'Unassigned',
          agent_employee_id: c.subject_emp_code || '—',
          assigned_at: c.updated_at,
          workload_count: workload?.case_count || 0,
          open_count: workload?.open_count || 0
        };
      });

      setAssignments(caseAssignments);
      setWorkloads(workloadsData);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load assignments.');
      onMsg({ type: 'error', text: 'Failed to load investigator assignments.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = assignments.filter((a) => {
    const matchesSearch = !search ||
      a.case_id.toLowerCase().includes(search.toLowerCase()) ||
      a.case_title.toLowerCase().includes(search.toLowerCase()) ||
      a.agent_name.toLowerCase().includes(search.toLowerCase());
    const canSee = canReviewAll || a.agent_id === currentUserId || a.agent_id === 0;
    return matchesSearch && canSee;
  });

  const handleClaim = async (assignment: Assignment) => {
    if (!currentUserId) return;
    try {
      await api.post(`/api/oos/cases/${assignment.case_id}/assign`, { investigatorId: currentUserId });
      await loadData();
      onMsg({ type: 'success', text: `Claimed case ${assignment.case_id}.` });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to claim case.' });
    }
  };

  if (loading) return <LoadingBlock label="Loading investigator assignments…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2">
            <Users size={20} className="text-purple-400" /> Investigator Assignments
          </h2>
          <p className="text-xs text-slate-500 mt-1">Case assignments and investigator workload across OOS.</p>
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search cases, titles, or investigators…"
            className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {workloads.map((w) => {
          const isOverloaded = w.open_cases > 5;
          return (
            <div key={w.id} className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <p className="font-bold text-sm text-white">{w.display_name}</p>
                  <p className="text-[10px] text-slate-500">{w.employee_id} • {w.oos_role}</p>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${isOverloaded ? 'text-rose-400 border-rose-500/20 bg-rose-500/5' : 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5'}`}>
                  {w.oos_role}
                </span>
              </div>
              <div className="space-y-2 mb-3">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-500">Total Cases</span>
                  <span className="text-white font-bold">{w.total_cases}</span>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-500">Open Cases</span>
                  <span className={`font-bold ${isOverloaded ? 'text-rose-400' : 'text-emerald-400'}`}>{w.open_cases}</span>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-500">High Priority</span>
                  <span className="text-purple-400 font-bold">{w.high_priority}</span>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-500">Overdue Tasks</span>
                  <span className="text-orange-400 font-bold">{w.overdue_tasks}</span>
                </div>
              </div>
              <div className="h-1 bg-slate-800/30 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-500 ${isOverloaded ? 'bg-rose-500' : w.open_cases > 2 ? 'bg-orange-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, (w.open_cases / 10) * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-purple-500/10">
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Case ID</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Title</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Priority</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Assigned To</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Workload</th>
                <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-500/5">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500 text-xs">
                    <Shield size={32} className="mx-auto mb-3 opacity-20" />
                    <p>No assignments found.</p>
                  </td>
                </tr>
              ) : (
                filtered.map((a) => (
                  <tr key={a.case_id} className="group hover:bg-[#050508]/30 transition-colors">
                    <td className="py-3">
                      <span className="font-mono font-bold text-xs text-purple-300">{a.case_id}</span>
                    </td>
                    <td className="py-3">
                      <span className="font-bold text-sm text-slate-200">{a.case_title}</span>
                    </td>
                    <td className="py-3"><StatusBadge status={a.case_status} /></td>
                    <td className="py-3">
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${a.case_priority === 'Urgent' ? 'text-rose-400 border-rose-500/20 bg-rose-500/5' : a.case_priority === 'High' ? 'text-orange-400 border-orange-500/20 bg-orange-500/5' : 'text-slate-400 border-slate-500/20 bg-slate-500/5'}`}>{a.case_priority}</span>
                    </td>
                    <td className="py-3">
                      <span className={`font-bold text-sm ${a.agent_id === 0 ? 'text-rose-500' : 'text-white'}`}>{a.agent_name || 'Unassigned'}</span>
                    </td>
                    <td className="py-3">
                      <span className={`text-slate-400 font-mono text-xs ${a.open_count > 5 ? 'text-rose-400' : ''}`}>{a.open_count} open</span>
                    </td>
                    <td className="py-3 text-right">
                      {a.agent_id === 0 && (canReviewAll || currentUserId) && (
                        <button
                          onClick={() => handleClaim(a)}
                          className="text-[9px] font-bold text-blue-400 hover:text-blue-300 px-2 py-1 border border-blue-500/20 rounded hover:bg-blue-500/5"
                        >
                          Claim Case
                        </button>
                      )}
                      {a.agent_id > 0 && canReviewAll && (
                        <button
                          onClick={() => handleClaim(a)}
                          className="text-[9px] font-bold text-purple-400 hover:text-purple-300 px-2 py-1 border border-purple-500/20 rounded hover:bg-purple-500/5"
                        >
                          Reassign
                        </button>
                      )}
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