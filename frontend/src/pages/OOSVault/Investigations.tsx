import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, FileText, FolderOpen, Search, Shield } from 'lucide-react';
import { api, formatDateTime, formatDateOnly } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal, StatCard, StatusBadge } from '../../components/UI';

type OOSCase = {
  id: number;
  case_id: string;
  title: string;
  status: string;
  priority: string;
  subject_employee_name?: string | null;
  subject_emp_code?: string | null;
  investigator_name?: string | null;
  assigned_agent_id?: number | null;
  created_at?: string;
  complaint_code?: string | null;
  summary?: string | null;
  findings?: string | null;
  outcome?: string | null;
};

export function OOSInvestigations({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [cases, setCases] = useState<OOSCase[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [caseDetail, setCaseDetail] = useState<any>(null);
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [newCaseForm, setNewCaseForm] = useState({ title: '', subjectEmployeeId: '', priority: 'Normal', summary: '' });
  const [employees, setEmployees] = useState<Array<{ id: number; employee_id: string; display_name: string }>>([]);
  const p = auth?.permissions;
  const canCreateCase = Boolean(p?.isOOS || p?.isExecutive);
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [cRes, eRes] = await Promise.all([
        api.get('/api/oos/cases'),
        api.get('/api/employees'),
      ]);
      setCases(cRes.data);
      setEmployees(eRes.data || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load cases.');
      onMsg({ type: 'error', text: 'Failed to load investigations.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = cases.filter((c) => {
    const matchesSearch = !search ||
      c.case_id.toLowerCase().includes(search.toLowerCase()) ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.subject_employee_name?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    const canSee = canReviewAll || !c.assigned_agent_id || c.assigned_agent_id === auth.employee?.id;
    return matchesSearch && matchesStatus && canSee;
  });

  async function openCase(caseId: string) {
    try {
      const res = await api.get(`/api/oos/cases/${caseId}`);
      setCaseDetail(res.data);
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Could not open case.' });
    }
  }

  async function updateCaseStatus(caseId: string, status: string) {
    try {
      await api.patch(`/api/oos/cases/${caseId}`, { status });
      await loadData();
      if (caseDetail?.oosCase?.case_id === caseId) openCase(caseId);
      onMsg({ type: 'success', text: `Case ${caseId} status updated.` });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update case.' });
    }
  }

  async function createCase() {
    if (!newCaseForm.title.trim()) return;
    try {
      await api.post('/api/oos/cases', newCaseForm);
      setNewCaseOpen(false);
      setNewCaseForm({ title: '', subjectEmployeeId: '', priority: 'Normal', summary: '' });
      await loadData();
      onMsg({ type: 'success', text: 'New case created.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to create case.' });
    }
  }

  const statusOptions = ['Submitted', 'Awaiting Review', 'Assigned', 'Under Investigation', 'Awaiting Supervisor Review', 'Awaiting Lead Agent Approval', 'Completed', 'Dismissed'];

  if (loading) return <LoadingBlock label="Loading investigations…" />;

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
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><FolderOpen size={18} className="text-purple-400" /> Investigations</h2>
          <p className="text-[10px] text-slate-500 mt-1">OOS case management — access is restricted to your assigned cases unless you hold supervisory authority.</p>
        </div>
        <div className="flex items-center gap-2">
          {canCreateCase && (
            <button onClick={() => setNewCaseOpen(true)} className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold rounded flex items-center gap-2">
              <Shield size={12} className="text-purple-300" /> New Case
            </button>
          )}
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search cases by ID, title, or subject…"
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50 focus:bg-[#050508]/60 transition-all"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="pl-3 pr-9 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50 transition-all appearance-none"
          >
            <option value="all">All Statuses</option>
            {statusOptions.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <div className="flex items-end">
            <StatCard label="Total" value={filtered.length} icon={Shield} accent="slate" />
          </div>
          <div className="flex items-end">
            <StatCard label="Open" value={filtered.filter(c => !['Completed', 'Dismissed'].includes(c.status)).length} icon={AlertTriangle} accent="orange" />
          </div>
        </div>
      </div>

      <div className="space-y-2">
        {filtered.length === 0 ? (
          <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-6 text-center">
            <Shield size={28} className="mx-auto mb-2 opacity-15 text-purple-500/40" />
            <p className="text-[10px] text-slate-500 uppercase tracking-wider">No investigations found</p>
            <p className="text-[10px] text-slate-600 mt-1">Try adjusting your search or status filter.</p>
          </div>
        ) : (
          filtered.map((c) => (
            <div key={c.case_id} className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3 hover:border-purple-500/30 transition-all cursor-pointer group" onClick={() => openCase(c.case_id)}>
              <div className="flex flex-wrap justify-between items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="font-mono font-bold text-[10px] text-purple-400">{c.case_id}</span>
                    {c.complaint_code && <span className="px-1.5 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[9px] text-purple-400 font-bold">Complaint {c.complaint_code}</span>}
                  </div>
                  <h4 className="font-bold text-[11px] text-white leading-tight">{c.title}</h4>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Subject: {c.subject_employee_name || 'Unspecified'} ({c.subject_emp_code || '—'}) •
                    Investigator: {c.investigator_name || 'Unassigned'} • Priority: {c.priority}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={c.status} />
                  <span className="text-[10px] text-slate-600 font-mono">{formatDateOnly(c.created_at)}</span>
                  <ArrowRight size={12} className="text-slate-600 group-hover:text-purple-400" />
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <Modal open={newCaseOpen} title="Open New Investigation Case" onClose={() => setNewCaseOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); createCase(); }} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Case Title *</p>
            <input required value={newCaseForm.title} onChange={(e) => setNewCaseForm({ ...newCaseForm, title: e.target.value })} placeholder="Enter case title" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Subject Employee</p>
            <select value={newCaseForm.subjectEmployeeId} onChange={(e) => setNewCaseForm({ ...newCaseForm, subjectEmployeeId: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">No subject (general investigation)</option>
              {employees.map((e) => (
                <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Priority</p>
            <select value={newCaseForm.priority} onChange={(e) => setNewCaseForm({ ...newCaseForm, priority: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="Normal">Normal</option>
              <option value="High">High</option>
              <option value="Urgent">Urgent</option>
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Summary</p>
            <textarea rows={3} value={newCaseForm.summary} onChange={(e) => setNewCaseForm({ ...newCaseForm, summary: e.target.value })} placeholder="Case summary / initial findings" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setNewCaseOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-3 py-1.5 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white">Create Case</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(caseDetail)} title={`Case ${caseDetail?.oosCase?.case_id}`} onClose={() => setCaseDetail(null)} maxWidth="max-w-4xl">
        {caseDetail && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <p className="text-[9px] text-slate-500 uppercase tracking-wider font-bold">Case ID</p>
                <p className="font-mono font-bold text-[11px] text-purple-300">{caseDetail.oosCase.case_id}</p>
              </div>
              <div className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <p className="text-[9px] text-slate-500 uppercase tracking-wider font-bold">Status</p>
                <StatusBadge status={caseDetail.oosCase.status} />
              </div>
              <div className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <p className="text-[9px] text-slate-500 uppercase tracking-wider font-bold">Priority</p>
                <p className="font-bold text-[11px] text-white">{caseDetail.oosCase.priority}</p>
              </div>
              <div className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                <p className="text-[9px] text-slate-500 uppercase tracking-wider font-bold">Opened</p>
                <p className="font-mono text-[10px] text-slate-400">{formatDateTime(caseDetail.oosCase.created_at)}</p>
              </div>
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Case Details</p>
              <h4 className="font-bold text-sm text-white mb-1.5">{caseDetail.oosCase.title}</h4>
              <p className="text-slate-400 text-[11px]">{caseDetail.oosCase.summary || 'No summary provided.'}</p>
              <p className="text-slate-500 text-[10px] mt-2">
                Subject: {caseDetail.oosCase.subject_employee_name || 'Unspecified'} •
                Investigator: {caseDetail.oosCase.investigator_name || 'Unassigned'} • Lead Agent: {caseDetail.oosCase.lead_agent_name || '—'}
              </p>
              {caseDetail.oosCase.findings && (
                <div className="mt-2.5 pt-2.5 border-t border-purple-500/10">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Findings</p>
                  <p className="text-slate-300 text-[11px]">{caseDetail.oosCase.findings}</p>
                </div>
              )}
              {caseDetail.oosCase.outcome && (
                <div className="mt-2.5 pt-2.5 border-t border-purple-500/10">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">Outcome</p>
                  <p className="text-slate-300 text-[11px]">{caseDetail.oosCase.outcome}</p>
                </div>
              )}
            </div>

            {canReviewAll && (
              <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-2">Update Case Status</p>
                <div className="flex flex-wrap gap-1.5">
                  {['Under Investigation', 'Awaiting Supervisor Review', 'Awaiting Lead Agent Approval', 'Completed', 'Dismissed'].map((st) => (
                    <button key={st} onClick={() => updateCaseStatus(caseDetail.oosCase.case_id, st)} className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all ${st === caseDetail.oosCase.status ? 'bg-purple-600 border-purple-500 text-white' : 'border-purple-500/20 text-slate-400 hover:border-purple-500/50 hover:text-purple-300'}`}>
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <Shield size={12} className="text-purple-400" />
                  <p className="font-bold text-[11px] text-white uppercase tracking-tighter text-[9px]">Restricted Evidence ({caseDetail.evidence.length})</p>
                </div>
              </div>
              {caseDetail.evidence.length === 0 ? (
                <p className="text-[10px] text-slate-500 text-center py-4">No evidence attached to this case.</p>
              ) : (
                <div className="space-y-1.5">
                  {caseDetail.evidence.map((ev: any) => (
                    <div key={ev.evidence_id || ev.id} className="p-2 rounded-lg border border-purple-500/10 bg-[#050508]/20">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-mono text-[10px] text-purple-300">{ev.evidence_id}</span>
                        <span className="px-1.5 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[9px] text-purple-400 font-bold">{ev.evidence_type}</span>
                      </div>
                      <p className="text-[11px] text-slate-300">{ev.description}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {ev.file_name ? `File: {ev.file_name} ({ev.mime_type || 'unknown'}, ${(ev.file_size / 1024).toFixed(1)} KB)` : 'Link-based evidence'}
                        {ev.disk_hash ? ` • Hash: ${ev.disk_hash.slice(0, 16)}…` : ''}
                        {ev.has_file && ev.download_url ? (
                          <a href={ev.download_url} target="_blank" rel="noreferrer" className="ml-1.5 text-[10px] text-purple-400 underline hover:text-purple-300">Download</a>
                        ) : null}
                        by {ev.added_by_name || 'Unknown'} • {formatDateTime(ev.created_at)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <FileText size={12} className="text-purple-400" />
                  <p className="font-bold text-[11px] text-white uppercase tracking-tighter text-[9px]">Investigation Reports ({caseDetail.reports.length})</p>
                </div>
              </div>
              {caseDetail.reports.length === 0 ? (
                <p className="text-[10px] text-slate-500 text-center py-4">No investigation reports filed.</p>
              ) : (
                <div className="space-y-1.5">
                  {caseDetail.reports.map((r: any) => (
                    <div key={r.report_id || r.id} className="p-2 rounded-lg border border-purple-500/10 bg-[#050508]/20">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-mono text-[10px] text-purple-300">{r.report_id}</span>
                        <StatusBadge status={r.status} />
                      </div>
                      <p className="text-[11px] text-slate-300">{r.findings}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        by {r.author_name || 'Unknown'} • {formatDateTime(r.created_at)}
                        {r.recommendation ? ` • Recommendation: {r.recommendation}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
