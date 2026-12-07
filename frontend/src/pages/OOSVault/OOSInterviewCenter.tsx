import { useEffect, useState } from 'react';
import { Calendar, Activity, Search, Plus, Shield, ShieldCheck } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

type Interview = {
  id: number;
  interview_id: string;
  case_id: number;
  case_id_code?: string;
  title: string;
  participant_name: string;
  participant_role?: string | null;
  interview_date?: string | null;
  location?: string | null;
  method?: string | null;
  interviewer_id: number;
  interviewer_name?: string;
  status: string;
  notes?: string | null;
  outcome?: string | null;
  created_at: string;
  updated_at: string;
};

type Employee = {
  id: number;
  employee_id: string;
  display_name: string;
  rank?: string;
};

const INTERVIEW_STATUS_COLORS: Record<string, string> = {
  Scheduled: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 border-blue-200 dark:border-blue-800',
  'In Progress': 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400 border-orange-200 dark:border-orange-800',
  Completed: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
  Cancelled: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400 border-rose-200 dark:border-rose-800'
};

export function OOSInterviewCenter({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);
  const currentUserId = auth?.employee?.id;

  const [newInterviewOpen, setNewInterviewOpen] = useState(false);
  const [newInterviewForm, setNewInterviewForm] = useState({
    title: '',
    participantName: '',
    participantRole: '',
    interviewDate: '',
    location: '',
    method: '',
    interviewerId: '',
    notes: '',
    caseId: ''
  });
  const [editingInterviewId, setEditingInterviewId] = useState<string | null>(null);
  const [editInterviewForm, setEditInterviewForm] = useState({
    title: '', participantName: '', participantRole: '', interviewDate: '', location: '', method: '', status: '', notes: '', outcome: ''
  });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [iRes, eRes] = await Promise.all([
        api.get('/api/oos/cases'),
        api.get('/api/employees')
      ]);
      const cases = iRes.data || [];
      const caseMap: Record<number, string> = {};
      cases.forEach((c: any) => { caseMap[c.id] = c.case_id; });

      const employeesData = (eRes.data || []).filter((e: any) => {
        const isOOS = Boolean(e.is_oos || e.division === 'OOS');
        return isOOS && e.status === 'Active';
      });
      setEmployees(employeesData.map((e: any) => ({ id: e.id, employee_id: e.employee_id, display_name: e.display_name, rank: e.rank })));

      const interviewsData: Interview[] = [];
      for (const c of cases) {
        try {
          const intRes = await api.get(`/api/oos/cases/${c.case_id}/interviews`);
          const ints = intRes.data.interviews || [];
          ints.forEach((i: any) => interviewsData.push({ ...i, case_id_code: c.case_id }));
        } catch {}
      }
      setInterviews(interviewsData.sort((a, b) => b.created_at.localeCompare(a.created_at)));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load interviews.');
      onMsg({ type: 'error', text: 'Failed to load interview center.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = interviews.filter((i) => {
    const matchesSearch = !search ||
      i.title.toLowerCase().includes(search.toLowerCase()) ||
      i.participant_name.toLowerCase().includes(search.toLowerCase()) ||
      i.interviewer_name?.toLowerCase().includes(search.toLowerCase()) ||
      (i.case_id_code || '').toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || i.status === statusFilter;
    const canSee = canReviewAll || i.interviewer_id === currentUserId;
    return matchesSearch && matchesStatus && canSee;
  });

  const handleCreateInterview = async () => {
    if (!newInterviewForm.title.trim() || !newInterviewForm.participantName.trim()) return;
    try {
      const caseId = newInterviewForm.caseId;
      if (!caseId) {
        onMsg({ type: 'error', text: 'Please select a case for this interview.' });
        return;
      }
      await api.post(`/api/oos/cases/${caseId}/interviews`, {
        title: newInterviewForm.title,
        participantName: newInterviewForm.participantName,
        participantRole: newInterviewForm.participantRole,
        interviewDate: newInterviewForm.interviewDate,
        location: newInterviewForm.location,
        method: newInterviewForm.method,
        interviewerId: newInterviewForm.interviewerId || currentUserId,
        notes: newInterviewForm.notes
      });
      setNewInterviewOpen(false);
      setNewInterviewForm({ title: '', participantName: '', participantRole: '', interviewDate: '', location: '', method: '', interviewerId: '', notes: '', caseId: '' });
      await loadData();
      onMsg({ type: 'success', text: 'Interview scheduled.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to schedule interview.' });
    }
  };

  const handleUpdateInterview = async () => {
    if (!editingInterviewId) return;
    try {
      const int = interviews.find(i => i.interview_id === editingInterviewId);
      if (!int) return;
      await api.patch(`/api/oos/cases/${int.case_id}/interviews/${editingInterviewId}`, {
        status: editInterviewForm.status,
        notes: editInterviewForm.notes,
        outcome: editInterviewForm.outcome
      });
      setEditingInterviewId(null);
      await loadData();
      onMsg({ type: 'success', text: 'Interview updated.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update interview.' });
    }
  };

  if (loading) return <LoadingBlock label="Loading interview center…" />;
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
            <Activity size={20} className="text-purple-400" /> Interview Center
          </h2>
          <p className="text-xs text-slate-500 mt-1">Schedule, track, and manage case interviews across all OOS investigations.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setNewInterviewOpen(true)}
            className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
          >
            <Plus size={13} className="text-purple-300" /> Schedule Interview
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
              placeholder="Search interviews by title, participant, or case…"
              className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 transition-all appearance-none"
          >
            <option value="all">All Statuses</option>
            <option value="Scheduled">Scheduled</option>
            <option value="In Progress">In Progress</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <StatCard label="Total" value={filtered.length} icon={Shield} accent="slate" />
            <StatCard label="Scheduled" value={filtered.filter(i => i.status === 'Scheduled').length} icon={Calendar} accent="blue" />
            <StatCard label="Completed" value={filtered.filter(i => i.status === 'Completed').length} icon={ShieldCheck} accent="emerald" />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-purple-500/10">
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Case</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Interview</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Participant</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Role</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Date</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Interviewer</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Status</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/5">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-500 text-xs">
                  <Activity size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No interviews found.</p>
                </td>
              </tr>
            ) : (
              filtered.map((i) => (
                <tr key={i.interview_id} className="group hover:bg-[#050508]/30 transition-colors">
                  <td className="py-3">
                    <span className="font-mono font-bold text-xs text-purple-300">{i.case_id_code || '—'}</span>
                  </td>
                  <td className="py-3">
                    <span className="font-bold text-sm text-slate-200">{i.title}</span>
                  </td>
                  <td className="py-3">
                    <span className="text-sm text-white">{i.participant_name}</span>
                  </td>
                  <td className="py-3">
                    <span className={`text-[9px] ${i.participant_role ? 'text-blue-400' : 'text-slate-500'} font-mono`}>{i.participant_role || '—'}</span>
                  </td>
                  <td className="py-3">
                    <span className={`text-sm font-mono ${new Date(i.interview_date || 0) < new Date() && i.status !== 'Completed' ? 'text-rose-400' : 'text-slate-300'}`}>
                      {formatDateTime(i.interview_date) || 'Not set'}
                    </span>
                  </td>
                  <td className="py-3">
                    <span className="text-sm text-slate-300 font-mono">{i.interviewer_name || '—'}</span>
                  </td>
                  <td className="py-3 text-right">
                    <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${INTERVIEW_STATUS_COLORS[i.status] || INTERVIEW_STATUS_COLORS.Scheduled}`}>{i.status}</span>
                  </td>
                  <td className="py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {i.status !== 'Completed' && (canReviewAll || i.interviewer_id === currentUserId) && (
                        <button
                          onClick={() => { setEditingInterviewId(i.interview_id); setEditInterviewForm({ title: i.title, participantName: i.participant_name, participantRole: i.participant_role || '', interviewDate: i.interview_date || '', location: i.location || '', method: i.method || '', status: i.status, notes: i.notes || '', outcome: i.outcome || '' }); }}
                          className="text-[9px] font-bold text-purple-400 hover:text-purple-300 px-2 py-1 border border-purple-500/20 rounded hover:bg-purple-500/5"
                        >
                          Edit
                        </button>
                      )}
                      {i.status === 'Scheduled' && (canReviewAll || i.interviewer_id === currentUserId) && (
                        <button
                          onClick={() => {
                            api.patch(`/api/oos/cases/${i.case_id}/interviews/${i.interview_id}`, { status: 'Completed', outcome: 'Interview completed', notes: i.notes || '' })
                              .then(() => { loadData(); onMsg({ type: 'success', text: 'Interview marked as completed.' }); })
                              .catch(() => onMsg({ type: 'error', text: 'Failed to complete interview.' }));
                          }}
                          className="text-[9px] font-bold text-emerald-400 hover:text-emerald-300 px-2 py-1 border border-emerald-500/20 rounded hover:bg-emerald-500/5"
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={newInterviewOpen} title="Schedule New Interview" onClose={() => setNewInterviewOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); handleCreateInterview(); }} className="space-y-4 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Case *</p>
            <select required value={newInterviewForm.caseId} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, caseId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">Select a case</option>
              {employees.length > 0 && interviews.length > 0 && (
                <>
                  {[...new Set(interviews.map(i => i.case_id_code))].map(cid => (
                    <option key={cid} value={cid}>{cid}</option>
                  ))}
                </>
              )}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Interview Title *</p>
            <input required value={newInterviewForm.title} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, title: e.target.value })} placeholder="e.g. Witness Statement — John Doe" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Participant Name *</p>
            <input required value={newInterviewForm.participantName} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, participantName: e.target.value })} placeholder="Full name of interviewee" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Participant Role</p>
              <input value={newInterviewForm.participantRole} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, participantRole: e.target.value })} placeholder="e.g. Witness, Subject, Victim" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Method</p>
              <select value={newInterviewForm.method} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, method: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option value="">In-Person</option>
                <option value="Video Call">Video Call</option>
                <option value="Phone">Phone</option>
                <option value="Written Statement">Written Statement</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Interview Date</p>
              <input type="datetime-local" value={newInterviewForm.interviewDate} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, interviewDate: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Location</p>
              <input value={newInterviewForm.location} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, location: e.target.value })} placeholder="Room, precinct, or remote" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Interviewer</p>
              <select value={newInterviewForm.interviewerId} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, interviewerId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option value="">Self</option>
                {employees.map((e) => (
                  <option key={e.id} value={String(e.id)}>{e.display_name} ({e.employee_id})</option>
                ))}
              </select>
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Initial Notes</p>
              <input value={newInterviewForm.notes} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, notes: e.target.value })} placeholder="Optional notes" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewInterviewOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Schedule Interview</button>
          </div>
        </form>
      </Modal>

      {editingInterviewId && (
        <Modal open={Boolean(editingInterviewId)} title="Update Interview" onClose={() => setEditingInterviewId(null)} maxWidth="max-w-lg">
          <form onSubmit={(e) => { e.preventDefault(); handleUpdateInterview(); }} className="space-y-4 text-sm">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Status</p>
              <select value={editInterviewForm.status} onChange={(e) => setEditInterviewForm({ ...editInterviewForm, status: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option value="Scheduled">Scheduled</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Outcome</p>
              <input value={editInterviewForm.outcome} onChange={(e) => setEditInterviewForm({ ...editInterviewForm, outcome: e.target.value })} placeholder="Interview outcome summary" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Notes</p>
              <textarea rows={3} value={editInterviewForm.notes} onChange={(e) => setEditInterviewForm({ ...editInterviewForm, notes: e.target.value })} placeholder="Interview notes…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingInterviewId(null)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Save Changes</button>
            </div>
          </form>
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