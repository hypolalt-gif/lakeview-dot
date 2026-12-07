import { useEffect, useState } from 'react';
import { Shield, ShieldAlert, FileText, Clock, Search, Plus } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

type CaseClosure = {
  id: number;
  closure_id: string;
  case_id: number;
  case_id_code?: string;
  requested_by?: number | null;
  requested_by_name?: string;
  closure_summary: string;
  outstanding_items?: string | null;
  status: string;
  reviewer_id?: number | null;
  reviewer_name?: string;
  reviewer_decision?: string | null;
  reviewer_notes?: string | null;
  rejection_reason?: string | null;
  reviewed_at?: string | null;
  created_at: string;
};

const CLOSURE_STATUS_COLORS: Record<string, string> = {
  'Pending Review': 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400 border-orange-200 dark:border-orange-800',
  Approved: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
  Rejected: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400 border-rose-200 dark:border-rose-800'
};

export function OOSCaseClosure({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [closures, setClosures] = useState<CaseClosure[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);
  const currentUserId = auth?.employee?.id;

  const [newClosureOpen, setNewClosureOpen] = useState(false);
  const [newClosureForm, setNewClosureForm] = useState({
    caseId: '',
    closureSummary: '',
    outstandingItems: ''
  });
  const [reviewClosureId, setReviewClosureId] = useState<string | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approve' | 'reject' | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes] = await Promise.all([
        api.get('/api/oos/cases')
      ]);
      const cases = cRes.data || [];

      const allClosures: CaseClosure[] = [];
      for (const c of cases) {
        try {
          const clRes = await api.get(`/api/oos/cases/${c.case_id}/closure`);
          const cls = clRes.data.requests || [];
          cls.forEach((cl: any) => allClosures.push({ ...cl, case_id_code: c.case_id }));
        } catch {}
      }
      setClosures(allClosures.sort((a, b) => b.created_at.localeCompare(a.created_at)));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load closure requests.');
      onMsg({ type: 'error', text: 'Failed to load case closure requests.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = closures.filter((cl) => {
    const matchesSearch = !search ||
      cl.case_id_code?.toLowerCase().includes(search.toLowerCase()) ||
      cl.requested_by_name?.toLowerCase().includes(search.toLowerCase()) ||
      cl.closure_summary.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || cl.status === statusFilter;
    const canSee = canReviewAll || cl.requested_by === currentUserId;
    return matchesSearch && matchesStatus && canSee;
  });

  const canReview = (cl: CaseClosure) => cl.status === 'Pending Review' && canReviewAll;

  const handleCreateClosure = async () => {
    if (!newClosureForm.caseId || !newClosureForm.closureSummary.trim()) return;
    try {
      const outstandingItems = newClosureForm.outstandingItems.trim() ? newClosureForm.outstandingItems.split(',').map(s => s.trim()).filter(Boolean) : [];
      await api.post(`/api/oos/cases/${newClosureForm.caseId}/closure`, {
        closureSummary: newClosureForm.closureSummary,
        outstandingItems
      });
      setNewClosureOpen(false);
      setNewClosureForm({ caseId: '', closureSummary: '', outstandingItems: '' });
      await loadData();
      onMsg({ type: 'success', text: 'Case closure requested.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to request case closure.' });
    }
  };

  const handleReviewClosure = async () => {
    if (!reviewClosureId || !reviewDecision) return;
    if (reviewDecision === 'reject' && !reviewNotes.trim()) {
      onMsg({ type: 'error', text: 'A rejection reason is required.' });
      return;
    }
    try {
      const cl = closures.find(x => x.closure_id === reviewClosureId);
      if (!cl) return;
      await api.patch(`/api/oos/cases/${cl.case_id_code}/closure/${reviewClosureId}/review`, {
        decision: reviewDecision,
        notes: reviewNotes
      });
      setReviewClosureId(null);
      setReviewDecision(null);
      setReviewNotes('');
      await loadData();
      onMsg({ type: 'success', text: `Case closure ${reviewDecision === 'approve' ? 'approved' : 'rejected'}.` });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to review case closure.' });
    }
  };

  if (loading) return <LoadingBlock label="Loading case closure requests…" />;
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
            <Shield size={20} className="text-purple-400" /> Supervisor Review &amp; Closure
          </h2>
          <p className="text-xs text-slate-500 mt-1">Review and approve case closure requests. Requires OOS supervisory authorization.</p>
        </div>
        <div className="flex items-center gap-2">
          {canReviewAll && (
            <button
              onClick={() => setNewClosureOpen(true)}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
            >
              <Plus size={13} className="text-purple-300" /> Request Closure
            </button>
          )}
        </div>
      </div>

      {canReviewAll && (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search closure requests by case or investigator…"
                className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 transition-all appearance-none"
            >
              <option value="all">All Statuses</option>
              <option value="Pending Review">Pending Review</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
            <div className="flex items-center gap-4 text-xs text-slate-500">
              <StatCard label="Pending" value={filtered.filter(cl => cl.status === 'Pending Review').length} icon={Clock} accent="orange" />
              <StatCard label="Approved" value={filtered.filter(cl => cl.status === 'Approved').length} icon={ShieldAlert} accent="emerald" />
              <StatCard label="Rejected" value={filtered.filter(cl => cl.status === 'Rejected').length} icon={FileText} accent="rose" />
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-purple-500/10">
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Case</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Requested By</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Reviewer</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Requested</th>
              <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/5">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500 text-xs">
                  <Shield size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No case closure requests found.</p>
                </td>
              </tr>
            ) : (
              filtered.map((cl) => (
                <tr key={cl.closure_id} className="group hover:bg-[#050508]/30 transition-colors">
                  <td className="py-3">
                    <span className="font-mono font-bold text-xs text-purple-300">{cl.case_id_code || '—'}</span>
                    <p className="text-[9px] text-slate-500 mt-1 line-clamp-1">{cl.closure_summary}</p>
                  </td>
                  <td className="py-3">
                    <span className="text-sm text-slate-300 font-mono">{cl.requested_by_name || '—'}</span>
                  </td>
                  <td className="py-3 text-right">
                    <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${CLOSURE_STATUS_COLORS[cl.status] || CLOSURE_STATUS_COLORS['Pending Review']}`}>{cl.status}</span>
                  </td>
                  <td className="py-3 text-right">
                    <span className={`text-[10px] font-mono ${cl.reviewer_name ? 'text-purple-400' : 'text-slate-500'}`}>{cl.reviewer_name || '—'}</span>
                  </td>
                  <td className="py-3 text-right">
                    <span className="text-[10px] font-mono text-slate-500">{formatDateTime(cl.created_at)}</span>
                  </td>
                  <td className="py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {canReview(cl) && (
                        <>
                          <button
                            onClick={() => { setReviewClosureId(cl.closure_id); setReviewDecision('approve'); setReviewNotes(''); }}
                            className="text-[9px] font-bold text-emerald-400 hover:text-emerald-300 px-2 py-1 border border-emerald-500/20 rounded hover:bg-emerald-500/5"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => { setReviewClosureId(cl.closure_id); setReviewDecision('reject'); setReviewNotes(''); }}
                            className="text-[9px] font-bold text-rose-400 hover:text-rose-300 px-2 py-1 border border-rose-500/20 rounded hover:bg-rose-500/5"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {!canReviewAll && (
                        <button
                          onClick={() => {}}
                          className="text-[9px] font-bold text-purple-400 hover:text-purple-300 px-2 py-1 border border-purple-500/20 rounded hover:bg-purple-500/5"
                        >
                          View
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

      {canReviewAll && (
        <Modal open={newClosureOpen} title="Request Case Closure" onClose={() => setNewClosureOpen(false)} maxWidth="max-w-lg">
          <form onSubmit={(e) => { e.preventDefault(); handleCreateClosure(); }} className="space-y-4 text-sm">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Case *</p>
              <select required value={newClosureForm.caseId} onChange={(e) => setNewClosureForm({ ...newClosureForm, caseId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option value="">Select a case</option>
                {[...new Set(closures.map(cl => cl.case_id_code).filter(Boolean))].map(cid => (
                  <option key={cid} value={cid}>{cid}</option>
                ))}
              </select>
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Closure Summary *</p>
              <textarea rows={4} required value={newClosureForm.closureSummary} onChange={(e) => setNewClosureForm({ ...newClosureForm, closureSummary: e.target.value })} placeholder="Summary of investigation outcome and reason for closure…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Outstanding Items (optional)</p>
              <input value={newClosureForm.outstandingItems} onChange={(e) => setNewClosureForm({ ...newClosureForm, outstandingItems: e.target.value })} placeholder="Comma-separated outstanding items" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNewClosureOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Request Closure</button>
            </div>
          </form>
        </Modal>
      )}

      {reviewClosureId && canReviewAll && (
        <Modal open={Boolean(reviewClosureId)} title={`Review Case Closure`} onClose={() => setReviewClosureId(null)} maxWidth="max-w-md">
          <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">Review and decide on this case closure request.</p>
          <div className="space-y-3 mb-5">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-1">Decision</p>
              <div className="flex gap-3">
                <label className="flex items-center gap-2 cursor-pointer p-3 rounded border transition-all">
                  <input type="radio" name="decision" value="approve" checked={reviewDecision === 'approve'} onChange={() => setReviewDecision('approve')} className="text-purple-600" />
                  <span className="text-sm font-semibold">Approve</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer p-3 rounded border transition-all">
                  <input type="radio" name="decision" value="reject" checked={reviewDecision === 'reject'} onChange={() => setReviewDecision('reject')} className="text-rose-600" />
                  <span className="text-sm font-semibold">Reject</span>
                </label>
              </div>
            </div>
            {reviewDecision === 'reject' && (
              <div>
                <p className="font-bold uppercase text-slate-500 text-[10px] mb-1">Rejection Reason *</p>
                <textarea rows={3} value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} placeholder="Reason for rejecting this closure request…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setReviewClosureId(null)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button onClick={handleReviewClosure} disabled={!reviewDecision || (reviewDecision === 'reject' && !reviewNotes.trim())} className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">
              {reviewDecision === 'approve' ? 'Approve Closure' : 'Reject Closure'}
            </button>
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