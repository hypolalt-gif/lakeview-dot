import { useEffect, useState } from 'react';
import { AlertTriangle, FileText, FolderOpen, Gavel, Lock, Plus, Shield, Users } from 'lucide-react';
import { api, type AuthState, formatDateOnly, formatDateTime } from '../lib/api';
import { AlertBanner, ConfirmDialog, LoadingBlock, Modal, StatCard, StatusBadge } from '../components/UI';

type OOSInvestigator = { id: number; employee_id?: string; display_name: string; discord_id?: string | null; oos_role?: string; rank?: string; status?: string };

export function OOSPortal({ auth, refreshSignal }: { auth: AuthState; refreshSignal: number }) {
  const [subTab, setSubTab] = useState<'overview' | 'complaints' | 'cases' | 'disciplinary' | 'directory'>('overview');
  const [dashboard, setDashboard] = useState<any>(null);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [cases, setCases] = useState<any[]>([]);
  const [actions, setActions] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [removeConfirm, setRemoveConfirm] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [addForm, setAddForm] = useState({ employeeId: '', oosRole: 'Trainee Agent' });

  // Selected Case Modal
  const [caseDetail, setCaseDetail] = useState<any>(null);
  const [evForm, setEvForm] = useState({ evidenceType: 'Link', url: '', content: '', description: '' });
  const [repForm, setRepForm] = useState({ findings: '', recommendation: '' });
  const [assignInv, setAssignInv] = useState('');

  // New Case / New Disciplinary Proposal
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [caseForm, setCaseForm] = useState({ title: '', subjectEmployeeId: '', priority: 'Normal', summary: '' });
  const [propOpen, setPropOpen] = useState(false);
  const [propForm, setPropForm] = useState({ targetEmployeeId: '', actionType: 'Verbal Warning', reason: '', caseId: '', evidence: '' });

  async function loadAll() {
    setLoading(true);
    setDirError(null);
    try {
      const [d, cmp, cs, act, emps] = await Promise.all([
        api.get('/api/oos/dashboard').then(r => r.data),
        api.get('/api/complaints').then(r => r.data),
        api.get('/api/oos/cases').then(r => r.data),
        auth.permissions.canReviewOOS
          ? api.get('/api/oos/disciplinary').then(r => r.data)
          : Promise.resolve([]),
        api.get('/api/employees').then(r => r.data)
      ]);
      setDashboard(d);
      setComplaints(cmp);
      setCases(cs);
      setActions(act);
      setEmployees(emps);
      try {
        const m = await api.get('/api/oos/members').then(r => r.data);
        const rows = m && m.members ? m.members : Array.isArray(m) ? m : [];
        setMembers(rows);
        setDirError(null);
      } catch (err: any) {
        setMembers([]);
        setDirError(err.response?.data?.error || 'Unable to load the investigator directory.');
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'OOS authorization required.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadAll(); }, [refreshSignal]);

  async function addMember() {
    setDirLoading(true);
    setDirError(null);
    try {
      await api.post('/api/oos/members', { employee_id: addForm.employeeId, oos_role: addForm.oosRole });
      setMsg({ type: 'success', text: 'Member added to the OOS directory.' });
      setAddOpen(false);
      setAddForm({ employeeId: '', oosRole: 'Trainee Agent' });
      await loadAll();
    } catch (err: any) {
      setDirError(err.response?.data?.error || 'Failed to add member.');
    } finally {
      setDirLoading(false);
    }
  }

  async function removeMember() {
    if (!removeConfirm) return;
    setDirLoading(true);
    setDirError(null);
    try {
      await api.delete(`/api/oos/members/${removeConfirm}`);
      setMsg({ type: 'success', text: 'Member removed from the OOS directory.' });
      setRemoveConfirm(null);
      setRemoving(null);
      await loadAll();
    } catch (err: any) {
      setDirError(err.response?.data?.error || 'Failed to remove member.');
      setRemoveConfirm(null);
      setRemoving(null);
    } finally {
      setDirLoading(false);
    }
  }

  if (!auth.permissions?.isOOS && !auth.permissions?.isExecutive) {
    return (
      <AlertBanner
        type="error"
        message="Access Denied: Office of Standards (OOS) records and disciplinary tools are strictly restricted to authorized OOS personnel, Deputy Director, and Director."
      />
    );
  }

  async function openCase(caseId: string) {
    const res = await api.get(`/api/oos/cases/${caseId}`).then(r => r.data);
    setCaseDetail(res);
    setAssignInv(res.oosCase.assigned_agent_id ? String(res.oosCase.assigned_agent_id) : '');
  }

  async function reviewDisciplinary(actionId: string, decision: 'approve' | 'reject', stage: 'secondary' | 'lead') {
    const notes = window.prompt(`Enter ${stage} review notes for ${decision}:`) || '';
    try {
      await api.post(`/api/oos/disciplinary/${actionId}/review`, { decision, notes, stage });
      setMsg({ type: 'success', text: `Disciplinary ${actionId} ${decision}d at ${stage} stage.` });
      loadAll();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Review failed' });
    }
  }

  const visibleTabs: Array<'overview' | 'complaints' | 'cases' | 'disciplinary' | 'directory'> = ['overview', 'complaints', 'cases'];
  if (auth.permissions.canReviewOOS) visibleTabs.push('disciplinary');
  if (auth.permissions.isOOSLead || auth.permissions.isExecutive) visibleTabs.push('directory');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight flex items-center gap-2"><Shield className="text-purple-600" size={20} /> Office of Standards (OOS)</h2>
          <p className="text-xs text-slate-500">Isolated internal accountability, restricted evidence vault, and multi-stage disciplinary chain.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {visibleTabs.map(t => (
            <button key={t} onClick={() => setSubTab(t)} className={`px-3.5 py-2 rounded capitalize ${subTab === t ? 'bg-purple-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      {msg && <AlertBanner type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      {loading ? <LoadingBlock /> : (
        <>
          {subTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <StatCard label="Open Cases" value={dashboard?.stats?.openCases ?? 0} icon={FolderOpen} accent="orange" />
                <StatCard label="Total Complaints" value={dashboard?.stats?.totalComplaints ?? 0} icon={AlertTriangle} />
                <StatCard label="Pending Secondary" value={dashboard?.stats?.pendingSecondary ?? 0} icon={Gavel} accent="blue" />
                <StatCard label="Pending Lead Agent" value={dashboard?.stats?.pendingLead ?? 0} icon={Lock} accent="rose" />
                <StatCard label="Executed Actions" value={dashboard?.stats?.totalDisciplinary ?? 0} accent="emerald" />
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 text-xs space-y-2">
                <h3 className="font-bold text-sm uppercase text-slate-500">Enforced Disciplinary Approval Chain</h3>
                <p>1. Only <strong>OOS Supervisors, OOS Directors, or Executive Board</strong> may propose disciplinary actions.</p>
                <p>2. Every proposal requires <strong>Secondary Supervisor Review</strong> — self-approval is strictly blocked on the backend.</p>
                <p>3. Severe actions (<strong>Suspension, Demotion, Termination, Blacklist</strong>) additionally require <strong>Lead Agent / Deputy / Director Approval</strong> before execution.</p>
              </div>
            </div>
          )}

          {subTab === 'complaints' && (
            <div className="space-y-3">
              {complaints.map(c => (
                <div key={c.complaint_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs space-y-1.5">
                  <div className="flex justify-between items-center">
                    <div><span className="font-mono font-bold mr-2">{c.complaint_id}</span><strong>{c.category}</strong> — Subject: {c.subject_name}</div>
                    <StatusBadge status={c.case_status || c.status} />
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{c.description}</p>
                  <div className="flex justify-between items-center pt-1 text-slate-500">
                    <span>Complainant: {c.complainant_name || 'Anonymous'} • {formatDateOnly(c.created_at)}</span>
                    {c.case_id && <button onClick={() => openCase(c.case_id)} className="px-3 py-1 bg-purple-700 text-white font-bold rounded">Open Case {c.case_id}</button>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'cases' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <div className="flex gap-2">
                  {auth.permissions.canReviewOOS && <button onClick={() => setPropOpen(true)} className="px-4 py-2 bg-rose-600 text-white text-xs font-bold rounded flex items-center gap-1.5"><Gavel size={14} /> Propose Discipline</button>}
                  <button onClick={() => setNewCaseOpen(true)} className="px-4 py-2 bg-purple-700 text-white text-xs font-bold rounded flex items-center gap-1.5"><Plus size={14} /> Open New Case</button>
                </div>
              </div>
              <div className="space-y-3">
                {cases.map(c => (
                  <div key={c.case_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap justify-between items-center gap-3 text-xs">
                    <div>
                      <div className="flex items-center gap-2"><span className="font-mono font-bold">{c.case_id}</span><strong className="text-sm">{c.title}</strong><StatusBadge status={c.status} /></div>
                      <p className="text-slate-500 mt-1">Investigator: {c.investigator_name || 'Unassigned'} • Priority: {c.priority}</p>
                    </div>
                    <button onClick={() => openCase(c.case_id)} className="px-3 py-1.5 bg-slate-900 text-white font-bold rounded">Case Details & Evidence</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === 'disciplinary' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button onClick={() => setPropOpen(true)} className="px-4 py-2 bg-rose-600 text-white text-xs font-bold rounded flex items-center gap-1.5"><Gavel size={14} /> Propose Disciplinary Action</button>
              </div>
              <div className="space-y-3">
                {actions.map(a => {
                  const isProposer = auth.employee?.id === a.proposed_by;
                  return (
                    <div key={a.action_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs space-y-2">
                      <div className="flex flex-wrap justify-between items-center gap-2">
                        <div>
                          <span className="font-mono font-bold mr-2">{a.action_id}</span>
                          <strong className="text-sm">{a.action_type}</strong> → <strong>{a.target_name}</strong> ({a.target_emp_code})
                          {a.is_severe ? <span className="ml-2 px-2 py-0.5 bg-rose-100 text-rose-700 rounded font-bold">SEVERE</span> : null}
                        </div>
                        <StatusBadge status={a.status} />
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">Reason: {a.reason}</p>
                      <p className="text-slate-500">Proposed by: {a.proposed_by_name} {a.secondary_reviewer_name ? `• Secondary: ${a.secondary_reviewer_name}` : ''} {a.lead_agent_name ? `• Lead Agent: ${a.lead_agent_name}` : ''}</p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {auth.permissions.canReviewOOS && a.status === 'Pending Secondary Review' && !isProposer && (
                          <>
                            <button onClick={() => reviewDisciplinary(a.action_id, 'approve', 'secondary')} className="px-3 py-1 bg-emerald-600 text-white font-bold rounded">Approve (Secondary)</button>
                            <button onClick={() => reviewDisciplinary(a.action_id, 'reject', 'secondary')} className="px-3 py-1 bg-rose-600 text-white font-bold rounded">Reject</button>
                          </>
                        )}
                        {a.status === 'Pending Lead Agent Approval' && auth.permissions.canLeadOOS && !isProposer && (
                          <>
                            <button onClick={() => reviewDisciplinary(a.action_id, 'approve', 'lead')} className="px-3 py-1 bg-purple-700 text-white font-bold rounded">Final Lead Agent Approval</button>
                            <button onClick={() => reviewDisciplinary(a.action_id, 'reject', 'lead')} className="px-3 py-1 bg-rose-600 text-white font-bold rounded">Reject</button>
                          </>
                        )}
                        {isProposer && a.status.startsWith('Pending') && (
                          <span className="text-[11px] text-amber-600 font-semibold">Self-approval locked (awaiting another reviewer)</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {subTab === 'directory' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-sm uppercase tracking-tight text-slate-500 flex items-center gap-2"><Users size={16} className="text-purple-600" /> Confidential Investigator Directory</h3>
                  <p className="text-xs text-slate-500">Officially registered OOS members. Directory access and membership changes are restricted to OOS Lead Agents, Department Oversight, and Executive Board.</p>
                </div>
                {(auth.permissions.isOOSLead || auth.permissions.isExecutive) && (
                  <button
                    onClick={() => { setAddOpen(true); setDirError(null); }}
                    disabled={dirLoading}
                    className="px-4 py-2 bg-purple-700 text-white text-xs font-bold rounded flex items-center gap-1.5 disabled:opacity-70"
                  >
                    {dirLoading ? 'Adding...' : <Plus size={14} />} Add Member
                  </button>
                )}
              </div>

              {dirError && <AlertBanner type="error" message={dirError} onClose={() => setDirError(null)} />}

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs">
                {members.length === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-slate-500 text-sm">No registered OOS investigators in the directory.</p>
                    <p className="text-[10px] text-slate-400 mt-1">Use "Add Member" to enroll an employee in OOS.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800">
                          <th className="p-3 text-slate-500 font-semibold text-[10px] uppercase">Employee</th>
                          <th className="p-3 text-slate-500 font-semibold text-[10px] uppercase">Employee ID</th>
                          <th className="p-3 text-slate-500 font-semibold text-[10px] uppercase">Discord ID</th>
                          <th className="p-3 text-slate-500 font-semibold text-[10px] uppercase">OOS Rank</th>
                          <th className="p-3 text-slate-500 font-semibold text-[10px] uppercase">Rank</th>
                          <th className="p-3 text-slate-500 font-semibold text-[10px] uppercase">Status</th>
                          {(auth.permissions.isOOSLead || auth.permissions.isExecutive) && (
                            <th className="p-3 text-slate-500 font-semibold text-[10px] uppercase">Action</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((m) => (
                          <tr key={m.id} className="border-b border-slate-100 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3">{m.display_name}</td>
                            <td className="p-3 font-mono">{m.employee_id}</td>
                            <td className="p-3 font-mono text-slate-500">{m.discord_id || '—'}</td>
                            <td className="p-3">{m.oos_role || 'Agent'}</td>
                            <td className="p-3">{m.rank || '—'}</td>
                            <td className="p-3"><StatusBadge status={m.status} /></td>
                            {(auth.permissions.isOOSLead || auth.permissions.isExecutive) && (
                              <td className="p-3">
                                <button
                                  onClick={() => { setRemoving(m.id); setRemoveConfirm(m.id); }}
                                  disabled={removing === m.id}
                                  className="px-3 py-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold rounded border border-rose-200 dark:border-rose-800 disabled:opacity-50"
                                >
                                  {removing === m.id ? 'Removing...' : 'Remove'}
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Case Details & Restricted Evidence Modal */}
      <Modal open={Boolean(caseDetail)} title={`OOS Case ${caseDetail?.oosCase?.case_id || ''}`} onClose={() => setCaseDetail(null)} maxWidth="max-w-3xl">
        {caseDetail && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h4 className="font-bold text-base">{caseDetail.oosCase.title}</h4>
                <p className="text-slate-500">Subject: {caseDetail.oosCase.subject_employee_name || caseDetail.oosCase.subject_name}</p>
              </div>
              <StatusBadge status={caseDetail.oosCase.status} />
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              {auth.permissions.canReviewOOS || !caseDetail.oosCase.assigned_agent_id ? (
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-bold uppercase text-slate-500">{auth.permissions.canReviewOOS ? 'Assign Investigator' : 'Claim Case'}</p>
                <div className="flex gap-2">
                  <select value={assignInv} onChange={e => setAssignInv(e.target.value)} className="flex-1 p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="">Select Investigator...</option>
                    {(dashboard?.investigators || [])
                      .filter((inv: OOSInvestigator) => auth.permissions.canReviewOOS || inv.id === auth.employee?.id)
                      .map((inv: OOSInvestigator) => <option key={inv.id} value={inv.id}>{inv.display_name}</option>)}
                  </select>
                  <button onClick={async () => {
                    try {
                      await api.post(`/api/oos/cases/${caseDetail.oosCase.case_id}/assign`, { investigatorId: assignInv || undefined });
                      await openCase(caseDetail.oosCase.case_id);
                      loadAll();
                    } catch (err: any) {
                      setMsg({ type: 'error', text: err.response?.data?.error || 'Could not assign this case.' });
                    }
                  }} className="px-3 py-1.5 bg-purple-700 text-white font-bold rounded">{auth.permissions.canReviewOOS ? 'Assign' : 'Claim'}</button>
                </div>
              </div>
              ) : null}
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2">
              <p className="font-bold uppercase text-slate-500">Case Status</p>
              <div className="flex flex-wrap gap-1.5">
                {(auth.permissions.canReviewOOS ? ['Under Investigation', 'Completed', 'Dismissed'] : ['Under Investigation']).map(st => (
                    <button key={st} onClick={async () => { await api.patch(`/api/oos/cases/${caseDetail.oosCase.case_id}`, { status: st }); openCase(caseDetail.oosCase.case_id); loadAll(); }} className="px-2.5 py-1 bg-slate-900 text-white rounded font-semibold">{st}</button>
                  ))}
                </div>
              </div>
            </div>

            {/* Restricted Evidence */}
            <div className="space-y-2">
              <p className="font-bold uppercase text-slate-500 flex items-center gap-1"><Lock size={13} /> Restricted Evidence Vault ({caseDetail.evidence.length})</p>
              <form onSubmit={async (e) => { e.preventDefault(); await api.post(`/api/oos/cases/${caseDetail.oosCase.case_id}/evidence`, evForm); setEvForm({ evidenceType: 'Link', url: '', content: '', description: '' }); openCase(caseDetail.oosCase.case_id); }} className="grid sm:grid-cols-4 gap-2">
                <select value={evForm.evidenceType} onChange={e => setEvForm({ ...evForm, evidenceType: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"><option>Link</option><option>Screenshot</option><option>Statement</option><option>Discord Log</option></select>
                <input placeholder="URL (optional)" value={evForm.url} onChange={e => setEvForm({ ...evForm, url: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input required placeholder="Description / Statement *" value={evForm.description} onChange={e => setEvForm({ ...evForm, description: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <button type="submit" className="bg-purple-700 text-white font-bold rounded">Add Evidence</button>
              </form>
              {caseDetail.evidence.map((ev: any) => (
                <div key={ev.id} className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="font-bold mr-2">[{ev.evidence_type}]</span>{ev.description} {ev.url && <a href={ev.url} target="_blank" rel="noreferrer" className="text-orange-600 underline ml-2">Open Link</a>}
                  <span className="text-slate-400 ml-2">by {ev.added_by_name} • {formatDateTime(ev.created_at)}</span>
                </div>
              ))}
            </div>

            {/* Investigation Report */}
            <div className="space-y-2">
              <p className="font-bold uppercase text-slate-500 flex items-center gap-1"><FileText size={13} /> Submit Investigation Report</p>
              <form onSubmit={async (e) => { e.preventDefault(); await api.post(`/api/oos/cases/${caseDetail.oosCase.case_id}/reports`, repForm); setRepForm({ findings: '', recommendation: '' }); openCase(caseDetail.oosCase.case_id); }} className="space-y-2">
                <textarea required rows={2} placeholder="Findings *" value={repForm.findings} onChange={e => setRepForm({ ...repForm, findings: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <div className="flex gap-2">
                  <input placeholder="Recommendation" value={repForm.recommendation} onChange={e => setRepForm({ ...repForm, recommendation: e.target.value })} className="flex-1 p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <button type="submit" className="px-4 py-2 bg-slate-900 text-white font-bold rounded">Submit Report</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Modal>

      {/* Open New Case Modal */}
      <Modal open={newCaseOpen} title="Open New OOS Case" onClose={() => setNewCaseOpen(false)}>
        <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/oos/cases', caseForm); setNewCaseOpen(false); setCaseForm({ title: '', subjectEmployeeId: '', priority: 'Normal', summary: '' }); loadAll(); }} className="space-y-3 text-xs">
          <input required placeholder="Case Title *" value={caseForm.title} onChange={e => setCaseForm({ ...caseForm, title: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <select value={caseForm.subjectEmployeeId} onChange={e => setCaseForm({ ...caseForm, subjectEmployeeId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="">Subject Employee (optional)...</option>
            {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>)}
          </select>
          <textarea rows={3} placeholder="Case Summary" value={caseForm.summary} onChange={e => setCaseForm({ ...caseForm, summary: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <button type="submit" className="w-full py-2 bg-purple-700 text-white font-bold rounded">Create Case</button>
        </form>
      </Modal>

      {/* Propose Disciplinary Modal */}
      <Modal open={propOpen} title="Propose Disciplinary Action" onClose={() => setPropOpen(false)}>
        <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/oos/disciplinary', propForm); setPropOpen(false); setPropForm({ targetEmployeeId: '', actionType: 'Verbal Warning', reason: '', caseId: '', evidence: '' }); setMsg({ type: 'success', text: 'Proposal created — awaiting Secondary Review.' }); loadAll(); }} className="space-y-3 text-xs">
          <select required value={propForm.targetEmployeeId} onChange={e => setPropForm({ ...propForm, targetEmployeeId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="">Target Employee...</option>
            {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>)}
          </select>
          <select value={propForm.actionType} onChange={e => setPropForm({ ...propForm, actionType: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option>Verbal Warning</option><option>Written Warning</option><option>Strike</option>
            <option>Suspension</option><option>Demotion</option><option>Termination</option><option>Blacklist</option>
          </select>
          <select value={propForm.caseId} onChange={e => setPropForm({ ...propForm, caseId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="">Link to OOS Case (optional)...</option>
            {cases.map(c => <option key={c.case_id} value={c.case_id}>{c.case_id} — {c.title}</option>)}
          </select>
          <textarea required rows={3} placeholder="Detailed Reason *" value={propForm.reason} onChange={e => setPropForm({ ...propForm, reason: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <button type="submit" className="w-full py-2 bg-rose-600 text-white font-bold rounded">Submit Proposal for Secondary Review</button>
        </form>
      </Modal>

      {/* Add OOS Member Modal */}
      <Modal open={addOpen} title="Add OOS Investigator" onClose={() => setAddOpen(false)} maxWidth="max-w-md">
        <form onSubmit={async (e) => { e.preventDefault(); await addMember(); }} className="space-y-3 text-xs">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Employee</p>
            <select required value={addForm.employeeId} onChange={e => setAddForm({ ...addForm, employeeId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="">Select an employee...</option>
              {employees
                .filter((e: any) => !e.is_oos)
                .sort((a: any, b: any) => String(a.display_name).localeCompare(String(b.display_name)))
                .map((e: any) => (
                  <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>
                ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">OOS Rank</p>
            <select value={addForm.oosRole} onChange={e => setAddForm({ ...addForm, oosRole: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option>Trainee Agent</option>
              <option>Agent</option>
              <option>Senior Agent</option>
              <option>Supervisory Agent</option>
              <option>Supervisor</option>
              <option>Lead Agent</option>
              <option>Department Oversight</option>
            </select>
          </div>
          <p className="text-[10px] text-slate-500">Enrolling a member grants them OOS portal access. Removing a member revokes that access. All changes are audit logged.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setAddOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800">Cancel</button>
            <button type="submit" disabled={dirLoading || !addForm.employeeId} className="px-4 py-2 text-sm font-semibold rounded text-white bg-purple-700 hover:bg-purple-800 disabled:opacity-50">Add Member</button>
          </div>
        </form>
      </Modal>

      {/* Remove Member Confirmation */}
      <ConfirmDialog
        open={Boolean(removeConfirm)}
        title="Remove OOS Member"
        message="Removing this member revokes their OOS access and removes them from the confidential directory. The change is recorded in the audit log."
        confirmLabel="Remove Member"
        danger
        onConfirm={removeMember}
        onCancel={() => setRemoveConfirm(null)}
      />
    </div>
  );
}
