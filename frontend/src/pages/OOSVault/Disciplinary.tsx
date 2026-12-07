import { useEffect, useState } from 'react';
import { AlertTriangle, ClipboardList, Shield, User } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal, StatCard, StatusBadge } from '../../components/UI';

type DisciplinaryAction = {
  id: number;
  action_id: string;
  case_id?: number | null;
  case_code?: string;
  case_title?: string;
  employee_id: number;
  target_name: string;
  target_emp_code?: string | null;
  target_rank?: string | null;
  action_type: string;
  reason: string;
  evidence?: string | null;
  status: string;
  proposed_by: number;
  proposed_by_name: string;
  secondary_reviewer_id?: number | null;
  secondary_reviewer_name?: string | null;
  lead_agent_id?: number | null;
  lead_agent_name?: string | null;
  is_severe: number;
  executive_override: number;
  created_at?: string;
};

export function OOSDisciplinary({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [actions, setActions] = useState<DisciplinaryAction[]>([]);
  const [cases, setCases] = useState<Array<{ case_id: string; title: string; id: number }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposeOpen, setProposeOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [selectedAction, setSelectedAction] = useState<DisciplinaryAction | null>(null);
  const [reviewForm, setReviewForm] = useState({ decision: 'approve' as 'approve' | 'reject', notes: '', stage: 'secondary' as 'secondary' | 'lead' });
  const [proposeForm, setProposeForm] = useState({ targetEmployeeId: '', actionType: 'Verbal Warning', reason: '', caseId: '', evidence: '' });
  const [submitting, setSubmitting] = useState(false);
  const p = auth?.permissions;
  const canReview = Boolean(p?.canReviewOOS || p?.isExecutive);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [aRes, cRes] = await Promise.all([
        api.get('/api/oos/disciplinary'),
        api.get('/api/oos/cases'),
      ]);
      const allCases = cRes.data as Array<{ id: number; case_id: string; title: string }>;
      setCases(allCases);
      const actList = aRes.data as DisciplinaryAction[];
      const withCases = actList.map((a) => {
        const c = allCases.find((cc) => cc.id === a.case_id);
        return { ...a, case_code: c?.case_id, case_title: c?.title };
      });
      setActions(withCases);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load disciplinary actions.');
      onMsg({ type: 'error', text: 'Failed to load disciplinary reviews.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  async function proposeDisciplinary() {
    if (!proposeForm.targetEmployeeId || !proposeForm.reason.trim()) return;
    setSubmitting(true);
    try {
      const body: any = {
        targetEmployeeId: proposeForm.targetEmployeeId,
        actionType: proposeForm.actionType,
        reason: proposeForm.reason,
        evidence: proposeForm.evidence,
      };
      if (proposeForm.caseId) body.caseId = proposeForm.caseId;
      await api.post('/api/oos/disciplinary', body);
      setProposeOpen(false);
      setProposeForm({ targetEmployeeId: '', actionType: 'Verbal Warning', reason: '', caseId: '', evidence: '' });
      await loadData();
      onMsg({ type: 'success', text: 'Disciplinary proposal submitted for review.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to propose disciplinary action.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function reviewAction(decision: 'approve' | 'reject') {
    if (!selectedAction) return;
    setSubmitting(true);
    try {
      await api.post(`/api/oos/disciplinary/${selectedAction.action_id}/review`, {
        decision,
        notes: reviewForm.notes,
        stage: reviewForm.stage,
      });
      setReviewOpen(false);
      setSelectedAction(null);
      setReviewForm({ decision: 'approve', notes: '', stage: 'secondary' });
      await loadData();
      onMsg({ type: 'success', text: `Disciplinary action ${decision}d at ${reviewForm.stage} stage.` });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Review failed.' });
    } finally {
      setSubmitting(false);
    }
  }

  const severeActions = ['Suspension', 'Demotion', 'Termination', 'Blacklist'];
  const allActions = ['Verbal Warning', 'Written Warning', 'Strike', 'Suspension', 'Demotion', 'Termination', 'Blacklist'];

  if (loading) return <LoadingBlock label="Loading disciplinary reviews…" />;

  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><Shield size={18} className="text-purple-400" /> Disciplinary Reviews</h2>
          <p className="text-[10px] text-slate-500 mt-1">Multi-stage disciplinary chain. Self-approval is blocked on the backend. Severe actions require Lead Agent approval.</p>
        </div>
        {canReview && (
          <button
            onClick={() => setProposeOpen(true)}
            className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold rounded flex items-center gap-2"
          >
            <AlertTriangle size={12} /> Propose Action
          </button>
        )}
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <StatCard label="Total Actions" value={actions.length} icon={ClipboardList} accent="rose" />
          <StatCard label="Pending Secondary" value={actions.filter(a => a.status === 'Pending Secondary Review').length} icon={AlertTriangle} accent="orange" />
          <StatCard label="Pending Lead" value={actions.filter(a => a.status === 'Pending Lead Agent Approval').length} icon={Shield} accent="slate" />
          <StatCard label="Executed" value={actions.filter(a => a.status === 'Executed').length} icon={User} accent="emerald" />
        </div>
      </div>

      <div className="space-y-2">
        {actions.length === 0 ? (
          <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-6 text-center">
            <Shield size={28} className="mx-auto mb-2 opacity-15 text-purple-500/40" />
            <p className="text-[10px] text-slate-500 uppercase tracking-wider">No disciplinary actions</p>
            <p className="text-[10px] text-slate-600 mt-1">Propose a disciplinary action to begin the review chain.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="p-2.5">Action ID</th>
                  <th className="p-2.5">Type</th>
                  <th className="p-2.5">Target</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5">Proposed By</th>
                  <th className="p-2.5 text-right">Date</th>
                </tr>
              </thead>
              <tbody>
                {actions.map((a) => {
                  const isSevere = severeActions.includes(a.action_type);
                  const isExecutiveOverride = a.executive_override === 1;
                  return (
                    <tr key={a.action_id} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                      <td className="p-2.5 font-mono text-slate-300">{a.action_id}</td>
                      <td className="p-2.5 text-[10px] text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-[10px]">{a.action_type}</span>
                          {isSevere && <span className="px-1.5 py-0.5 rounded border border-rose-500/20 bg-rose-500/5 text-[9px] text-rose-400 font-bold">SEVERE</span>}
                          {isExecutiveOverride && <span className="px-1.5 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[9px] text-purple-400 font-bold">EXEC OVERRIDE</span>}
                        </div>
                      </td>
                      <td className="p-2.5 text-[10px] text-slate-300">{a.target_name} ({a.target_emp_code || '—'})</td>
                      <td className="p-2.5"><StatusBadge status={a.status} /></td>
                      <td className="p-2.5 text-[10px] text-slate-300">{a.proposed_by_name}</td>
                      <td className="p-2.5 text-right text-[10px] font-mono text-slate-400">{formatDateTime(a.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={proposeOpen} title="Propose Disciplinary Action" onClose={() => setProposeOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); proposeDisciplinary(); }} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Target Employee *</p>
            <input required value={proposeForm.targetEmployeeId} onChange={(e) => setProposeForm({ ...proposeForm, targetEmployeeId: e.target.value })} placeholder="Employee ID or Discord ID" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Action Type *</p>
            <select required value={proposeForm.actionType} onChange={(e) => setProposeForm({ ...proposeForm, actionType: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              {allActions.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Case (optional)</p>
            <select value={proposeForm.caseId} onChange={(e) => setProposeForm({ ...proposeForm, caseId: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">No case linked</option>
              {cases.map((c) => (
                <option key={c.case_id} value={c.case_id}>{c.case_id} — {c.title}</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Detailed Reason *</p>
            <textarea required rows={4} value={proposeForm.reason} onChange={(e) => setProposeForm({ ...proposeForm, reason: e.target.value })} placeholder="Reason for this disciplinary action…" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Supporting Evidence (optional)</p>
            <input value={proposeForm.evidence} onChange={(e) => setProposeForm({ ...proposeForm, evidence: e.target.value })} placeholder="Evidence reference or description" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-2.5 mt-2">
            <p className="text-[9px] text-slate-500 mb-0.5">Severe actions (Suspension, Demotion, Termination, Blacklist) require Lead Agent approval after secondary review. Executives may override the secondary review stage.</p>
            <p className="text-[9px] text-slate-500">You cannot review or approve your own proposal — this is enforced on the backend.</p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setProposeOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" disabled={submitting} className="px-3 py-1.5 text-sm font-bold rounded bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50">
              {submitting ? 'Submitting…' : 'Submit Proposal'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={reviewOpen} title={`Review ${selectedAction?.action_id}`} onClose={() => { setReviewOpen(false); setSelectedAction(null); }} maxWidth="max-w-md">
        {selectedAction && (
          <div className="space-y-3 text-sm">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Action: {selectedAction.action_type}</p>
              <p className="text-[10px] text-slate-300">{selectedAction.reason}</p>
              <p className="text-[9px] text-slate-500 mt-1">Target: {selectedAction.target_name} ({selectedAction.target_emp_code})</p>
              <p className="text-[9px] text-slate-500">Stage: {reviewForm.stage === 'secondary' ? 'Secondary Review' : 'Lead Agent Approval'}</p>
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Review Notes</p>
              <textarea rows={3} value={reviewForm.notes} onChange={(e) => setReviewForm({ ...reviewForm, notes: e.target.value })} placeholder="Enter review notes…" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => { setReviewOpen(false); setSelectedAction(null); }} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
              <button onClick={() => reviewAction('reject')} className="px-3 py-1.5 text-sm font-bold rounded bg-rose-600 hover:bg-rose-500 text-white">Reject</button>
              <button onClick={() => reviewAction('approve')} className="px-3 py-1.5 text-sm font-bold rounded bg-emerald-600 hover:bg-emerald-500 text-white">Approve</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
