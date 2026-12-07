import { useEffect, useState } from 'react';
import { Users, Clock, Plus, Search, ShieldCheck } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

type Handover = {
  id: number;
  handover_id: string;
  case_id: number;
  case_id_code?: string;
  from_agent_id?: number | null;
  from_agent_name?: string;
  to_agent_id: number;
  to_agent_name: string;
  to_supervisor_id?: number | null;
  to_supervisor_name?: string;
  summary: string;
  outstanding_tasks?: string | null;
  outstanding_leads?: string | null;
  pending_interviews?: string | null;
  status: string;
  confirmed_at?: string | null;
  confirmed_by_name?: string;
  created_at: string;
};

type Employee = {
  id: number;
  employee_id: string;
  display_name: string;
  oos_role?: string;
};

const HANDOVER_STATUS_COLORS: Record<string, string> = {
  Pending: 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400 border-orange-200 dark:border-orange-800',
  Confirmed: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
};

export function OOSCaseHandover({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);
  const currentUserId = auth?.employee?.id;

  const [newHandoverOpen, setNewHandoverOpen] = useState(false);
  const [newHandoverForm, setNewHandoverForm] = useState({
    caseId: '',
    toAgentId: '',
    toSupervisorId: '',
    summary: '',
    outstandingTasks: '',
    outstandingLeads: '',
    pendingInterviews: ''
  });
  const [confirmHandoverId, setConfirmHandoverId] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, eRes] = await Promise.all([
        api.get('/api/oos/cases'),
        api.get('/api/employees')
      ]);
      const cases = cRes.data || [];
      const caseMap: Record<number, string> = {};
      cases.forEach((c: any) => { caseMap[c.id] = c.case_id; });

      const employeesData = (eRes.data || []).filter((e: any) => {
        const isOOS = Boolean(e.is_oos || e.division === 'OOS');
        return isOOS && e.status === 'Active';
      });
      setEmployees(employeesData.map((e: any) => ({ id: e.id, employee_id: e.employee_id, display_name: e.display_name, oos_role: e.oos_role })));

      const allHandovers: Handover[] = [];
      for (const c of cases) {
        try {
          const hRes = await api.get(`/api/oos/cases/${c.case_id}/handover`);
          const hs = hRes.data.handovers || [];
          hs.forEach((h: any) => allHandovers.push({ ...h, case_id_code: c.case_id }));
        } catch {}
      }
      setHandovers(allHandovers.sort((a, b) => b.created_at.localeCompare(a.created_at)));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load handovers.');
      onMsg({ type: 'error', text: 'Failed to load case handovers.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = handovers.filter((h) => {
    const matchesSearch = !search ||
      h.case_id_code?.toLowerCase().includes(search.toLowerCase()) ||
      h.from_agent_name?.toLowerCase().includes(search.toLowerCase()) ||
      h.to_agent_name.toLowerCase().includes(search.toLowerCase());
    const canSee = canReviewAll || h.from_agent_id === currentUserId || h.to_agent_id === currentUserId;
    return matchesSearch && canSee;
  });

  const canConfirm = (h: Handover) => h.status === 'Pending' && (h.to_agent_id === currentUserId || canReviewAll);

  const handleCreateHandover = async () => {
    if (!newHandoverForm.caseId || !newHandoverForm.toAgentId || !newHandoverForm.summary.trim()) return;
    try {
      const toAgentId = parseInt(newHandoverForm.toAgentId, 10);
      const toSupervisorId = newHandoverForm.toSupervisorId ? parseInt(newHandoverForm.toSupervisorId, 10) : undefined;
      const outstandingTasks = newHandoverForm.outstandingTasks.trim() ? [newHandoverForm.outstandingTasks] : [];
      const outstandingLeads = newHandoverForm.outstandingLeads.trim() ? [newHandoverForm.outstandingLeads] : [];
      const pendingInterviews = newHandoverForm.pendingInterviews.trim() ? [newHandoverForm.pendingInterviews] : [];

      await api.post(`/api/oos/cases/${newHandoverForm.caseId}/handover`, {
        toAgentId,
        toSupervisorId,
        summary: newHandoverForm.summary,
        outstandingTasks,
        outstandingLeads,
        pendingInterviews
      });
      setNewHandoverOpen(false);
      setNewHandoverForm({ caseId: '', toAgentId: '', toSupervisorId: '', summary: '', outstandingTasks: '', outstandingLeads: '', pendingInterviews: '' });
      await loadData();
      onMsg({ type: 'success', text: 'Case handover initiated.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to initiate handover.' });
    }
  };

  const handleConfirmHandover = async () => {
    if (!confirmHandoverId) return;
    try {
      const h = handovers.find(x => x.handover_id === confirmHandoverId);
      if (!h) return;
      await api.patch(`/api/oos/cases/${h.case_id_code}/handover/${confirmHandoverId}/confirm`, {});
      setConfirmHandoverId(null);
      await loadData();
      onMsg({ type: 'success', text: 'Handover confirmed.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to confirm handover.' });
    }
  };

  if (loading) return <LoadingBlock label="Loading case handovers…" />;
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
            <Users size={20} className="text-purple-400" /> Case Handover
          </h2>
          <p className="text-xs text-slate-500 mt-1">Transfer case ownership between investigators with supervisor oversight.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setNewHandoverOpen(true)}
            className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
          >
            <Plus size={13} className="text-purple-300" /> Initiate Handover
          </button>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search handovers by case, from agent, or to agent…"
              className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
            />
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <StatCard label="Total" value={filtered.length} icon={Users} accent="slate" />
            <StatCard label="Pending" value={filtered.filter(h => h.status === 'Pending').length} icon={Clock} accent="orange" />
            <StatCard label="Confirmed" value={filtered.filter(h => h.status === 'Confirmed').length} icon={ShieldCheck} accent="emerald" />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-purple-500/10">
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Case</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">From Agent</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">To Agent</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Supervisor</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Created</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/5">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500 text-xs">
                  <Users size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No case handovers found.</p>
                </td>
              </tr>
            ) : (
              filtered.map((h) => (
                <tr key={h.handover_id} className="group hover:bg-[#050508]/30 transition-colors">
                  <td className="py-3">
                    <span className="font-mono font-bold text-xs text-purple-300">{h.case_id_code || '—'}</span>
                    <p className="text-[9px] text-slate-500 mt-1">{h.summary?.slice(0, 60) || ''}{h.summary?.length > 60 ? '…' : ''}</p>
                  </td>
                  <td className="py-3">
                    <span className="text-sm text-slate-300 font-mono">{h.from_agent_name || '—'}</span>
                  </td>
                  <td className="py-3">
                    <span className={`font-bold text-sm ${h.to_agent_id === currentUserId ? 'text-blue-400' : 'text-white'}`}>{h.to_agent_name}</span>
                  </td>
                  <td className="py-3">
                    <span className={`text-[9px] ${h.to_supervisor_name ? 'text-purple-400' : 'text-slate-500'}`}>{h.to_supervisor_name || '—'}</span>
                  </td>
                  <td className="py-3 text-right">
                    <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${HANDOVER_STATUS_COLORS[h.status] || HANDOVER_STATUS_COLORS.Pending}`}>{h.status}</span>
                  </td>
                  <td className="py-3 text-right">
                    <span className="text-[10px] font-mono text-slate-500">{formatDateTime(h.created_at)}</span>
                  </td>
                  <td className="py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {canConfirm(h) && (
                        <button
                          onClick={() => setConfirmHandoverId(h.handover_id)}
                          className="text-[9px] font-bold text-emerald-400 hover:text-emerald-300 px-2 py-1 border border-emerald-500/20 rounded hover:bg-emerald-500/5"
                        >
                          Confirm
                        </button>
                      )}
                      <button
                        onClick={() => {}}
                        className="text-[9px] font-bold text-purple-400 hover:text-purple-300 px-2 py-1 border border-purple-500/20 rounded hover:bg-purple-500/5"
                      >
                        Details
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={newHandoverOpen} title="Initiate Case Handover" onClose={() => setNewHandoverOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); handleCreateHandover(); }} className="space-y-4 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Case *</p>
            <select required value={newHandoverForm.caseId} onChange={(e) => setNewHandoverForm({ ...newHandoverForm, caseId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">Select a case</option>
              {[...new Set(handovers.map(h => h.case_id_code).filter(Boolean))].map(cid => (
                <option key={cid} value={cid}>{cid}</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Receiving Investigator *</p>
            <select required value={newHandoverForm.toAgentId} onChange={(e) => setNewHandoverForm({ ...newHandoverForm, toAgentId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">Select receiving investigator</option>
              {employees.map((e) => (
                <option key={e.id} value={String(e.id)}>{e.display_name} ({e.employee_id})</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Supervisor (optional)</p>
            <select value={newHandoverForm.toSupervisorId} onChange={(e) => setNewHandoverForm({ ...newHandoverForm, toSupervisorId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">No supervisor</option>
              {employees.filter(e => e.oos_role && (e.oos_role.includes('Lead') || e.oos_role.includes('Supervisor') || e.oos_role.includes('Department'))).map((e) => (
                <option key={e.id} value={String(e.id)}>{e.display_name} ({e.employee_id})</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Handover Summary *</p>
            <textarea rows={4} required value={newHandoverForm.summary} onChange={(e) => setNewHandoverForm({ ...newHandoverForm, summary: e.target.value })} placeholder="Summary of case status, key findings, and reason for handover…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Outstanding Tasks</p>
              <input value={newHandoverForm.outstandingTasks} onChange={(e) => setNewHandoverForm({ ...newHandoverForm, outstandingTasks: e.target.value })} placeholder="Comma-separated task IDs" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Outstanding Leads</p>
              <input value={newHandoverForm.outstandingLeads} onChange={(e) => setNewHandoverForm({ ...newHandoverForm, outstandingLeads: e.target.value })} placeholder="Comma-separated lead IDs" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Pending Interviews</p>
              <input value={newHandoverForm.pendingInterviews} onChange={(e) => setNewHandoverForm({ ...newHandoverForm, pendingInterviews: e.target.value })} placeholder="Comma-separated interview IDs" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewHandoverOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Initiate Handover</button>
          </div>
        </form>
      </Modal>

      {confirmHandoverId && (
        <Modal open={Boolean(confirmHandoverId)} title="Confirm Handover" onClose={() => setConfirmHandoverId(null)} maxWidth="max-w-md">
          <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">Confirm this case handover and transfer case ownership to the receiving investigator.</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmHandoverId(null)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button onClick={handleConfirmHandover} className="px-4 py-2 text-sm font-bold rounded bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)]">Confirm Handover</button>
          </div>
        </Modal>
      )}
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
      {Icon && <div className={`w-7 h-7 rounded flex items-center justify-center ${accentClasses[accent]}`}><Icon size={12} /></div>}
      <div>
        <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="text-xl font-black text-white tabular-nums">{value}</p>
      </div>
    </div>
  );
}