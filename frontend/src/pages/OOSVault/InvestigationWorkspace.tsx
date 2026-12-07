import { useEffect, useState } from 'react';
import { FileText, FolderOpen, History, Plus, Shield, ShieldAlert, ShieldCheck, Users, Activity, UserPlus, Target, MessageCircle, LayoutList } from 'lucide-react';
import { api, formatDateTime, formatDateOnly } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal, StatusBadge } from '../../components/UI';

type OOSCase = {
  id: number;
  case_id: string;
  title: string;
  status: string;
  priority: string;
  subject_employee_id?: number | null;
  subject_name?: string | null;
  subject_employee_name?: string | null;
  subject_emp_code?: string | null;
  assigned_agent_id?: number | null;
  lead_agent_id?: number | null;
  investigator_name?: string | null;
  lead_agent_name?: string | null;
  summary?: string | null;
  findings?: string | null;
  outcome?: string | null;
  created_at?: string;
  updated_at?: string;
  closed_at?: string;
  complaint_id?: number | null;
  complaint_code?: string | null;
};

type CaseNote = {
  id: number;
  note_id: string;
  case_id: number;
  author_id: number;
  author_name?: string;
  category: string;
  content: string;
  is_private: number;
  created_at: string;
  updated_at: string;
};

type CaseLead = {
  id: number;
  lead_id: string;
  case_id: number;
  title: string;
  description: string;
  status: string;
  assigned_to?: number | null;
  assigned_name?: string;
  linked_evidence_id?: number | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
};

type CaseFinding = {
  id: number;
  finding_id: string;
  case_id: number;
  title: string;
  description: string;
  linked_evidence_id?: number | null;
  recorded_by: number;
  recorded_by_name?: string;
  created_at: string;
};

type CaseIndividual = {
  id: number;
  individual_id: string;
  case_id: number;
  full_name: string;
  role_in_case: string;
  employee_id?: string | null;
  contact_info?: string | null;
  notes?: string | null;
  added_by: number;
  created_at: string;
};

type CaseTask = {
  id: number;
  task_id: string;
  case_id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  assigned_to?: number | null;
  assigned_name?: string;
  due_date?: string | null;
  completed_at?: string | null;
  created_by: number;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
};

type CaseEvidence = {
  id: number;
  evidence_id: string;
  case_id: number;
  evidence_type: string;
  description: string;
  url?: string | null;
  content?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  mime_type?: string | null;
  disk_hash?: string | null;
  added_by?: number | null;
  added_by_name?: string;
  created_at: string;
  has_file: boolean;
  download_url?: string | null;
};

type CaseReport = {
  id: number;
  report_id: string;
  case_id: number;
  author_id: number;
  author_name?: string;
  findings: string;
  recommendation?: string | null;
  status: string;
  reviewed_by?: number | null;
  reviewer_name?: string;
  created_at: string;
};

type CaseInterview = {
  id: number;
  interview_id: string;
  case_id: number;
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

type TimelineEvent = {
  id: string;
  type: string;
  title: string;
  description: string;
  timestamp: string;
  actor?: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  accent: string;
};

type CaseDetail = {
  oosCase: OOSCase;
  evidence: CaseEvidence[];
  reports: CaseReport[];
  actions: any[];
  notes: CaseNote[];
  leads: CaseLead[];
  findings: CaseFinding[];
  individuals: CaseIndividual[];
  tasks: CaseTask[];
  interviews: CaseInterview[];
};

type TabKey = 'overview' | 'timeline' | 'notes' | 'leads' | 'individuals' | 'tasks' | 'interviews' | 'evidence' | 'reports';

const TAB_LABELS: Record<TabKey, { label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  overview: { label: 'Overview', icon: Shield },
  timeline: { label: 'Timeline', icon: History },
  notes: { label: 'Investigative Notes', icon: MessageCircle },
  leads: { label: 'Leads & Findings', icon: Target },
  individuals: { label: 'Involved Individuals', icon: Users },
  tasks: { label: 'Tasks', icon: LayoutList },
  interviews: { label: 'Interviews', icon: Activity },
  evidence: { label: 'Evidence', icon: FolderOpen },
  reports: { label: 'Reports', icon: FileText }
};

const CASE_STATUS_PRIORITY_COLORS: Record<string, string> = {
  Submitted: 'text-slate-400 border-slate-500/20 bg-slate-500/5',
  'Awaiting Review': 'text-blue-400 border-blue-500/20 bg-blue-500/5',
  Assigned: 'text-purple-400 border-purple-500/20 bg-purple-500/5',
  'Under Investigation': 'text-purple-400 border-purple-500/20 bg-purple-500/5',
  'Awaiting Supervisor Review': 'text-orange-400 border-orange-500/20 bg-orange-500/5',
  'Awaiting Lead Agent Approval': 'text-orange-400 border-orange-500/20 bg-orange-500/5',
  Completed: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
  Dismissed: 'text-slate-500 border-slate-500/20 bg-slate-500/5'
};

export function OOSInvestigationWorkspace({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [caseIdParam] = useState<string>('');
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [newNoteOpen, setNewNoteOpen] = useState(false);
  const [newNoteForm, setNewNoteForm] = useState({ category: 'General', content: '' });
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [newLeadForm, setNewLeadForm] = useState({ title: '', description: '', assignedTo: '', linkedEvidenceId: '' });
  const [newIndividualOpen, setNewIndividualOpen] = useState(false);
  const [newIndividualForm, setNewIndividualForm] = useState({ fullName: '', roleInCase: '', employeeId: '', contactInfo: '', notes: '' });
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTaskForm, setNewTaskForm] = useState({ title: '', description: '', assignedTo: '', dueDate: '', priority: 'Normal' });
  const [newInterviewOpen, setNewInterviewOpen] = useState(false);
  const [newInterviewForm, setNewInterviewForm] = useState({ title: '', participantName: '', participantRole: '', interviewDate: '', location: '', method: '', interviewerId: '', notes: '' });
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteForm, setEditNoteForm] = useState({ category: '', content: '' });
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [editLeadForm, setEditLeadForm] = useState({ title: '', description: '', status: '', assignedTo: '' });
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskForm, setEditTaskForm] = useState({ title: '', description: '', status: '', priority: '', assignedTo: '', dueDate: '' });
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);
  const currentUserId = auth?.employee?.id;
  const employees: Array<{ id: number; employee_id: string; display_name: string }> = [];

  const loadDetail = async (cid: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/oos/cases/${cid}`);
      const data = res.data as CaseDetail;
      setDetail(data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load case details.');
      onMsg({ type: 'error', text: 'Failed to load case.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (caseIdParam) loadDetail(caseIdParam);
  }, [caseIdParam, refreshSignal]);

  const c = detail?.oosCase;
  if (!c) return null;

  const timelineEvents: TimelineEvent[] = [];
  if (detail) {
    detail.notes.forEach(n => {
      timelineEvents.push({
        id: `note-${n.note_id}`,
        type: 'note',
        title: `Note: ${n.category}`,
        description: n.content,
        timestamp: n.created_at,
        actor: n.author_name,
        icon: MessageCircle,
        accent: 'purple'
      });
    });
    detail.leads.forEach(l => {
      timelineEvents.push({
        id: `lead-${l.lead_id}`,
        type: 'lead',
        title: `Lead: ${l.title}`,
        description: l.description,
        timestamp: l.created_at,
        actor: l.assigned_name,
        icon: Target,
        accent: 'blue'
      });
    });
    detail.findings.forEach(f => {
      timelineEvents.push({
        id: `finding-${f.finding_id}`,
        type: 'finding',
        title: `Finding: ${f.title}`,
        description: f.description,
        timestamp: f.created_at,
        actor: f.recorded_by_name,
        icon: ShieldCheck,
        accent: 'emerald'
      });
    });
    detail.reports.forEach(r => {
      timelineEvents.push({
        id: `report-${r.report_id}`,
        type: 'report',
        title: `Report: ${r.report_id}`,
        description: r.findings,
        timestamp: r.created_at,
        actor: r.author_name,
        icon: FileText,
        accent: 'slate'
      });
    });
    detail.interviews.forEach(i => {
      timelineEvents.push({
        id: `interview-${i.interview_id}`,
        type: 'interview',
        title: `Interview: ${i.title}`,
        description: i.participant_name,
        timestamp: i.created_at,
        actor: i.interviewer_name,
        icon: Activity,
        accent: 'slate'
      });
    });
  }
  timelineEvents.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const handleCreateNote = async () => {
    if (!newNoteForm.content.trim()) return;
    try {
      await api.post(`/api/oos/cases/${c.case_id}/notes`, newNoteForm);
      setNewNoteOpen(false);
      setNewNoteForm({ category: 'General', content: '' });
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Note added.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to add note.' });
    }
  };

  const handleUpdateNote = async () => {
    if (!editingNoteId) return;
    try {
      await api.patch(`/api/oos/cases/${c.case_id}/notes/${editingNoteId}`, editNoteForm);
      setEditingNoteId(null);
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Note updated.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update note.' });
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!confirm('Delete this note?')) return;
    try {
      await api.delete(`/api/oos/cases/${c.case_id}/notes/${noteId}`);
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Note deleted.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to delete note.' });
    }
  };

  const handleCreateLead = async () => {
    if (!newLeadForm.title.trim()) return;
    try {
      await api.post(`/api/oos/cases/${c.case_id}/leads`, newLeadForm);
      setNewLeadOpen(false);
      setNewLeadForm({ title: '', description: '', assignedTo: '', linkedEvidenceId: '' });
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Lead created.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to create lead.' });
    }
  };

  const handleUpdateLead = async (leadId: string) => {
    try {
      await api.patch(`/api/oos/cases/${c.case_id}/leads/${leadId}`, editLeadForm);
      setEditingLeadId(null);
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Lead updated.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update lead.' });
    }
  };

  const handleCreateIndividual = async () => {
    if (!newIndividualForm.fullName.trim()) return;
    try {
      await api.post(`/api/oos/cases/${c.case_id}/involved`, newIndividualForm);
      setNewIndividualOpen(false);
      setNewIndividualForm({ fullName: '', roleInCase: '', employeeId: '', contactInfo: '', notes: '' });
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Individual added.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to add individual.' });
    }
  };

  const handleDeleteIndividual = async (individualId: string) => {
    if (!confirm('Remove this individual from the case?')) return;
    try {
      await api.delete(`/api/oos/cases/${c.case_id}/involved/${individualId}`);
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Individual removed.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to remove individual.' });
    }
  };

  const handleCreateTask = async () => {
    if (!newTaskForm.title.trim()) return;
    try {
      await api.post(`/api/oos/cases/${c.case_id}/tasks`, newTaskForm);
      setNewTaskOpen(false);
      setNewTaskForm({ title: '', description: '', assignedTo: '', dueDate: '', priority: 'Normal' });
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Task created.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to create task.' });
    }
  };

  const handleUpdateTask = async (taskId: string) => {
    try {
      await api.patch(`/api/oos/cases/${c.case_id}/tasks/${taskId}`, editTaskForm);
      setEditingTaskId(null);
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Task updated.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update task.' });
    }
  };

  const handleCreateInterview = async () => {
    if (!newInterviewForm.title.trim() || !newInterviewForm.participantName.trim()) return;
    try {
      await api.post(`/api/oos/cases/${c.case_id}/interviews`, newInterviewForm);
      setNewInterviewOpen(false);
      setNewInterviewForm({ title: '', participantName: '', participantRole: '', interviewDate: '', location: '', method: '', interviewerId: '', notes: '' });
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Interview scheduled.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to schedule interview.' });
    }
  };

  const handleUpdateInterview = async (interviewId: string) => {
    try {
      await api.patch(`/api/oos/cases/${c.case_id}/interviews/${interviewId}`, { status: 'Completed', outcome: 'Interview completed' });
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: 'Interview updated.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update interview.' });
    }
  };

  const handleUpdateCaseStatus = async (status: string) => {
    try {
      await api.patch(`/api/oos/cases/${c.case_id}`, { status });
      await loadDetail(c.case_id);
      onMsg({ type: 'success', text: `Case status updated to ${status}.` });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update case status.' });
    }
  };

  if (loading) return <LoadingBlock label="Loading case workspace…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6 flex flex-col items-center justify-center min-h-[400px]">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${CASE_STATUS_PRIORITY_COLORS[c.status] || CASE_STATUS_PRIORITY_COLORS.Submitted}`}>
                {c.status}
              </span>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${priorityColors(c.priority)}`}>
                {c.priority}
              </span>
            </div>
            <h2 className="text-xl font-black text-white uppercase tracking-tighter">{c.case_id}</h2>
            <h3 className="text-lg font-bold text-slate-200 mt-1">{c.title}</h3>
            <p className="text-xs text-slate-500 mt-1">
              Subject: {c.subject_name || c.subject_employee_name || 'Unspecified'} ({c.subject_emp_code || '—'}) •
              Investigator: {c.investigator_name || 'Unassigned'} • Lead Agent: {c.lead_agent_name || '—'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-end gap-1">
              <span className="text-[10px] text-slate-500 font-mono">Opened</span>
              <span className="text-sm font-mono text-white">{formatDateOnly(c.created_at)}</span>
            </div>
            {c.closed_at && (
              <div className="flex items-end gap-1">
                <span className="text-[10px] text-slate-500 font-mono">Closed</span>
                <span className="text-sm font-mono text-emerald-400">{formatDateOnly(c.closed_at)}</span>
              </div>
            )}
          </div>
        </div>

        <div className="bg-[#050508]/30 border border-purple-500/5 rounded-lg p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">Case Summary</p>
          <p className="text-slate-300 text-sm whitespace-pre-wrap">{c.summary || 'No summary provided.'}</p>
          {c.findings && (
            <div className="mt-3 pt-3 border-t border-purple-500/5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Findings</p>
              <p className="text-slate-300 text-sm whitespace-pre-wrap">{c.findings}</p>
            </div>
          )}
          {c.outcome && (
            <div className="mt-3 pt-3 border-t border-purple-500/5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Outcome</p>
              <p className="text-slate-300 text-sm whitespace-pre-wrap">{c.outcome}</p>
            </div>
          )}
        </div>

        {canReviewAll && (
          <div className="mt-4 bg-[#050508]/30 border border-purple-500/5 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Update Status</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {['Under Investigation', 'Awaiting Supervisor Review', 'Awaiting Lead Agent Approval', 'Completed', 'Dismissed'].map((st) => (
                <button
                  key={st}
                  onClick={() => handleUpdateCaseStatus(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${c.status === st ? 'bg-purple-600 border-purple-500 text-white' : 'border-purple-500/20 text-slate-400 hover:border-purple-500/50 hover:text-purple-300'}`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border-b border-purple-500/10 pb-2">
        <div className="flex gap-1 overflow-x-auto pb-2 scrollbar-hide">
          {Object.entries(TAB_LABELS).map(([key, tab]) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                onClick={() => setActiveTab(key as TabKey)}
                className={`px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-all border-b-2 ${isActive
                  ? 'border-purple-500 text-purple-300 bg-purple-500/5'
                  : 'border-transparent text-slate-500 hover:text-slate-300 hover:bg-[#050508]/30'}`}
              >
                {tab.icon && <tab.icon size={13} className="mr-1.5" />}
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <History size={18} className="text-purple-400" />
                <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Case Timeline</p>
              </div>
              {timelineEvents.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  <Shield size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No timeline events recorded.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {timelineEvents.map((ev) => (
                    <div key={ev.id} className="flex gap-3 p-3 rounded-lg border border-purple-500/5 bg-[#050508]/30">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${ev.accent === 'purple' ? 'bg-purple-500/10 border border-purple-500/20 text-purple-400' : ev.accent === 'blue' ? 'bg-blue-500/10 border border-blue-500/20 text-blue-400' : ev.accent === 'emerald' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-slate-500/10 border border-slate-500/20 text-slate-400'}`}>
                        <ev.icon size={12} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <div className="font-bold text-sm text-white">{ev.title}</div>
                          <span className="text-[9px] text-slate-500 font-mono">{formatDateOnly(ev.timestamp)}</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1 line-clamp-2">{ev.description}</p>
                        {ev.actor && (
                          <p className="text-[9px] text-slate-600 mt-1">by {ev.actor}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-6">
            {detail.evidence.length > 0 && (
              <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
                <div className="flex items-center gap-2 mb-4">
                  <ShieldAlert size={18} className="text-purple-400" />
                  <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Restricted Evidence ({detail.evidence.length})</p>
                </div>
                <div className="space-y-2">
                  {detail.evidence.map((ev) => (
                    <div key={ev.evidence_id || ev.id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/20">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-mono text-xs text-purple-300">{ev.evidence_id}</span>
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${evidenceTypeColor(ev.evidence_type)}`}>{ev.evidence_type}</span>
                      </div>
                      <p className="text-sm text-slate-300">{ev.description}</p>
                      <p className="text-[10px] text-slate-500 mt-1">
                        {ev.file_name ? 'File: ' + ev.file_name + ' (' + ((ev.file_size || 0) / 1024).toFixed(1) + ' KB)' : 'Link-based'}
                        {ev.disk_hash ? ` • Hash: ${ev.disk_hash.slice(0, 16)}…` : ''}
                        {ev.has_file && ev.download_url ? (
                          <a href={ev.download_url} target="_blank" rel="noreferrer" className="ml-2 text-xs text-purple-400 underline hover:text-purple-300">Download</a>
                        ) : null}
                        by {ev.added_by_name || 'Unknown'} • {formatDateTime(ev.created_at)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {detail.reports.length > 0 && (
              <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
                <div className="flex items-center gap-2 mb-4">
                  <FileText size={18} className="text-purple-400" />
                  <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Investigation Reports ({detail.reports.length})</p>
                </div>
                <div className="space-y-2">
                  {detail.reports.map((r) => (
                    <div key={r.report_id || r.id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/20">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-mono text-xs text-purple-300">{r.report_id}</span>
                        <StatusBadge status={r.status} />
                      </div>
                      <p className="text-sm text-slate-300">{r.findings}</p>
                      <p className="text-[10px] text-slate-500 mt-1">
                        by {r.author_name || 'Unknown'} • {formatDateTime(r.created_at)}
                        {r.recommendation ? ` • Rec: {r.recommendation}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <MessageCircle size={18} className="text-purple-400" />
                  <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Investigative Notes ({detail.notes.length})</p>
                </div>
                <button
                  onClick={() => setNewNoteOpen(true)}
                  className="px-3 py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-all"
                >
                  <Plus size={13} /> Add Note
                </button>
              </div>
              {detail.notes.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  <Shield size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No investigative notes recorded.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.notes.map((n) => {
                    const isOwner = n.author_id === currentUserId;
                    const canEdit = canReviewAll || isOwner;
                    return (
                      <div key={n.note_id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-slate-200">{n.category}</span>
                            <span className={`px-1.5 py-0 rounded border text-[9px] font-bold ${n.is_private ? 'text-rose-400 border-rose-500/20 bg-rose-500/5' : 'text-slate-400 border-slate-500/20 bg-slate-500/5'}`}>
                              {n.is_private ? 'Private' : 'Standard'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            {canEdit && (
                              <button onClick={() => { setEditingNoteId(n.note_id); setEditNoteForm({ category: n.category, content: n.content }); }} className="text-[9px] text-purple-400 hover:text-purple-300">Edit</button>
                            )}
                            {canEdit && (
                              <button onClick={() => handleDeleteNote(n.note_id)} className="text-[9px] text-rose-400 hover:text-rose-300">Delete</button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm text-slate-300 whitespace-pre-wrap">{n.content}</p>
                        <p className="text-[9px] text-slate-600 mt-1">by {n.author_name || 'Unknown'} • {formatDateTime(n.created_at)}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-4">
            <Modal open={newNoteOpen} title="Add Investigative Note" onClose={() => setNewNoteOpen(false)} maxWidth="max-w-lg">
              <form onSubmit={(e) => { e.preventDefault(); handleCreateNote(); }} className="space-y-4 text-sm">
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Category</p>
                  <select value={newNoteForm.category} onChange={(e) => setNewNoteForm({ ...newNoteForm, category: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                    <option value="General">General</option>
                    <option value="Observation">Observation</option>
                    <option value="Lead">Lead</option>
                    <option value="Interview">Interview</option>
                    <option value="Evidence">Evidence</option>
                  </select>
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Content *</p>
                  <textarea rows={4} value={newNoteForm.content} onChange={(e) => setNewNoteForm({ ...newNoteForm, content: e.target.value })} placeholder="Enter your investigative note…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setNewNoteOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Save Note</button>
                </div>
              </form>
            </Modal>
            {editingNoteId && (
              <Modal open={Boolean(editingNoteId)} title="Edit Note" onClose={() => setEditingNoteId(null)} maxWidth="max-w-lg">
                <form onSubmit={(e) => { e.preventDefault(); handleUpdateNote(); }} className="space-y-4 text-sm">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Category</p>
                    <select value={editNoteForm.category} onChange={(e) => setEditNoteForm({ ...editNoteForm, category: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                      <option value="General">General</option>
                      <option value="Observation">Observation</option>
                      <option value="Lead">Lead</option>
                      <option value="Interview">Interview</option>
                      <option value="Evidence">Evidence</option>
                    </select>
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Content</p>
                    <textarea rows={4} value={editNoteForm.content} onChange={(e) => setEditNoteForm({ ...editNoteForm, content: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setEditingNoteId(null)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                    <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Save Changes</button>
                  </div>
                </form>
              </Modal>
            )}
          </div>
        </div>
      )}

      {activeTab === 'leads' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Target size={18} className="text-purple-400" />
                  <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Investigative Leads ({detail.leads.length})</p>
                </div>
                <button
                  onClick={() => setNewLeadOpen(true)}
                  className="px-3 py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-all"
                >
                  <Plus size={13} /> Add Lead
                </button>
              </div>
              {detail.leads.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  <Shield size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No investigative leads recorded.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.leads.map((l) => {
                    const isOwner = l.assigned_to === currentUserId || canReviewAll;
                    return (
                      <div key={l.lead_id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                        <div className="flex items-center justify-between mb-1">
                          <h4 className="font-bold text-sm text-white">{l.title}</h4>
                          <StatusBadge status={l.status} />
                        </div>
                        <p className="text-sm text-slate-300 mb-2">{l.description}</p>
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="text-slate-500">Assigned: {l.assigned_name || 'Unassigned'}</span>
                          <span className="text-slate-500">Linked Evidence: {l.linked_evidence_id || '—'}</span>
                        </div>
                        {isOwner && (
                          <div className="mt-3 flex gap-2">
                             <button
                               className="text-[9px] text-purple-400 hover:text-purple-300 px-2 py-1 border border-purple-500/20 rounded hover:bg-purple-500/5"
                               onClick={() => {
                                 setEditingLeadId(l.lead_id);
                                 setEditLeadForm({
                                   title: l.title,
                                   description: l.description,
                                   status: l.status,
                                   assignedTo: String(l.assigned_to || '')
                                 });
                               }}
                             >
                               Edit
                             </button>
                            <button
                              onClick={() => { api.patch(`/api/oos/cases/${c.case_id}/leads/${l.lead_id}`, { status: 'Resolved' }).then(() => { setEditingLeadId(null); loadDetail(c.case_id); onMsg({ type: 'success', text: 'Lead resolved.' }); }).catch(() => onMsg({ type: 'error', text: 'Failed to resolve lead.' })); }} className="text-[9px] text-emerald-400 hover:text-emerald-300 px-2 py-1 border border-emerald-500/20 rounded hover:bg-emerald-500/5">Resolve</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-4">
            <Modal open={newLeadOpen} title="Create Investigative Lead" onClose={() => setNewLeadOpen(false)} maxWidth="max-w-lg">
              <form onSubmit={(e) => { e.preventDefault(); handleCreateLead(); }} className="space-y-4 text-sm">
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Lead Title *</p>
                  <input required value={newLeadForm.title} onChange={(e) => setNewLeadForm({ ...newLeadForm, title: e.target.value })} placeholder="Enter lead title" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Description</p>
                  <textarea rows={3} value={newLeadForm.description} onChange={(e) => setNewLeadForm({ ...newLeadForm, description: e.target.value })} placeholder="Describe this investigative lead…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Assigned To</p>
                    <select value={newLeadForm.assignedTo} onChange={(e) => setNewLeadForm({ ...newLeadForm, assignedTo: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                      <option value="">Unassigned</option>
                      {employees.map((e) => (
                        <option key={e.id} value={String(e.id)}>{e.display_name} ({e.employee_id})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Linked Evidence ID</p>
                    <input value={newLeadForm.linkedEvidenceId} onChange={(e) => setNewLeadForm({ ...newLeadForm, linkedEvidenceId: e.target.value })} placeholder="Evidence ID" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setNewLeadOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Create Lead</button>
                </div>
              </form>
            </Modal>
            {editingLeadId && (
              <Modal open={Boolean(editingLeadId)} title="Edit Lead" onClose={() => setEditingLeadId(null)} maxWidth="max-w-lg">
                <form onSubmit={(e) => { e.preventDefault(); handleUpdateLead(editingLeadId); }} className="space-y-4 text-sm">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Lead Title</p>
                    <input value={editLeadForm.title} onChange={(e) => setEditLeadForm({ ...editLeadForm, title: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Description</p>
                    <textarea rows={3} value={editLeadForm.description} onChange={(e) => setEditLeadForm({ ...editLeadForm, description: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Status</p>
                      <select value={editLeadForm.status} onChange={(e) => setEditLeadForm({ ...editLeadForm, status: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                        <option value="">No change</option>
                        <option value="Open">Open</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Resolved">Resolved</option>
                        <option value="Closed">Closed</option>
                      </select>
                    </div>
                    <div>
                      <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Assigned To</p>
                      <select value={editLeadForm.assignedTo} onChange={(e) => setEditLeadForm({ ...editLeadForm, assignedTo: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                        <option value="">No change</option>
                        {employees.map((e) => (
                          <option key={e.id} value={String(e.id)}>{e.display_name} ({e.employee_id})</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setEditingLeadId(null)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                    <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Save Changes</button>
                  </div>
                </form>
              </Modal>
            )}
          </div>
        </div>
      )}

      {activeTab === 'individuals' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <UserPlus size={18} className="text-purple-400" />
                  <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Involved Individuals ({detail.individuals.length})</p>
                </div>
                <button
                  onClick={() => setNewIndividualOpen(true)}
                  className="px-3 py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-all"
                >
                  <Plus size={13} /> Add Individual
                </button>
              </div>
              {detail.individuals.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  <Shield size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No individuals recorded.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.individuals.map((ind) => (
                    <div key={ind.individual_id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                      <div className="flex items-center justify-between mb-1">
                        <h4 className="font-bold text-sm text-white">{ind.full_name}</h4>
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${ind.role_in_case ? 'text-blue-400 border-blue-500/20 bg-blue-500/5' : 'text-slate-400 border-slate-500/20 bg-slate-500/5'}`}>{ind.role_in_case || 'Unspecified'}</span>
                      </div>
                      {ind.employee_id && <p className="text-[10px] text-slate-500 mb-1">Employee ID: {ind.employee_id}</p>}
                      {ind.contact_info && <p className="text-[10px] text-slate-500 mb-1">Contact: {ind.contact_info}</p>}
                      {ind.notes && (
                        <div className="mt-2 pt-2 border-t border-purple-500/5">
                          <p className="text-[10px] text-slate-400">{ind.notes}</p>
                        </div>
                      )}
                      <p className="text-[9px] text-slate-600 mt-2">Added by OOS • {formatDateTime(ind.created_at)}</p>
                      <button
                        onClick={() => handleDeleteIndividual(ind.individual_id)}
                        className="mt-2 text-[9px] text-rose-400 hover:text-rose-300 font-bold"
                      >
                        Remove Individual
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-4">
            <Modal open={newIndividualOpen} title="Add Involved Individual" onClose={() => setNewIndividualOpen(false)} maxWidth="max-w-lg">
              <form onSubmit={(e) => { e.preventDefault(); handleCreateIndividual(); }} className="space-y-4 text-sm">
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Full Name *</p>
                  <input required value={newIndividualForm.fullName} onChange={(e) => setNewIndividualForm({ ...newIndividualForm, fullName: e.target.value })} placeholder="Enter full name" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Role in Case</p>
                  <input value={newIndividualForm.roleInCase} onChange={(e) => setNewIndividualForm({ ...newIndividualForm, roleInCase: e.target.value })} placeholder="e.g. Witness, Subject, Victim" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Employee ID</p>
                    <input value={newIndividualForm.employeeId} onChange={(e) => setNewIndividualForm({ ...newIndividualForm, employeeId: e.target.value })} placeholder="Employee ID (if applicable)" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Contact Info</p>
                    <input value={newIndividualForm.contactInfo} onChange={(e) => setNewIndividualForm({ ...newIndividualForm, contactInfo: e.target.value })} placeholder="Phone, email, or address" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Notes</p>
                  <textarea rows={3} value={newIndividualForm.notes} onChange={(e) => setNewIndividualForm({ ...newIndividualForm, notes: e.target.value })} placeholder="Additional notes about this individual…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setNewIndividualOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Add Individual</button>
                </div>
              </form>
            </Modal>
          </div>
        </div>
      )}

      {activeTab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <LayoutList size={18} className="text-purple-400" />
                  <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Case Tasks ({detail.tasks.length})</p>
                </div>
                <button
                  onClick={() => setNewTaskOpen(true)}
                  className="px-3 py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-all"
                >
                  <Plus size={13} /> Add Task
                </button>
              </div>
              {detail.tasks.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  <Shield size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No tasks recorded.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.tasks.map((t) => {
                    const isOverdue = t.due_date && t.status !== 'Completed' && new Date(t.due_date) < new Date();
                    return (
                      <div key={t.task_id} className={`p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30 ${isOverdue ? 'border-rose-500/20' : ''}`}>
                        <div className="flex items-center justify-between mb-1">
                          <h4 className={`font-bold text-sm ${isOverdue ? 'text-rose-400' : 'text-white'}`}>{t.title}</h4>
                          <StatusBadge status={t.status} />
                        </div>
                        <p className="text-sm text-slate-300 mb-2">{t.description}</p>
                        <div className="flex items-center gap-2 text-[10px] mb-1">
                          <span className="text-slate-500">Assigned: {t.assigned_name || 'Unassigned'}</span>
                          <span className={`text-slate-500 ${isOverdue ? 'text-rose-400 font-bold' : ''}`}>
                            {t.due_date ? `Due: {formatDateOnly(t.due_date)}` : 'No due date'} {isOverdue ? '⚠ Overdue' : ''}
                          </span>
                          <span className={`px-1.5 py-0 rounded border text-[9px] font-bold ${t.priority === 'Urgent' ? 'text-rose-400 border-rose-500/20 bg-rose-500/5' : t.priority === 'High' ? 'text-orange-400 border-orange-500/20 bg-orange-500/5' : 'text-slate-400 border-slate-500/20 bg-slate-500/5'}`}>{t.priority}</span>
                        </div>
                        {t.status !== 'Completed' && (
                          <button
                            onClick={() => { api.patch(`/api/oos/cases/${c.case_id}/tasks/${t.task_id}`, { status: 'Completed' }).then(() => { loadDetail(c.case_id); onMsg({ type: 'success', text: 'Task completed.' }); }).catch(() => onMsg({ type: 'error', text: 'Failed to complete task.' })); }} className="text-[9px] text-emerald-400 hover:text-emerald-300 font-bold px-2 py-1 border border-emerald-500/20 rounded hover:bg-emerald-500/5">Mark Complete</button>
                        )}
                        {t.completed_at && (
                          <p className="text-[9px] text-emerald-400 mt-1">Completed: {formatDateTime(t.completed_at)}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-4">
            <Modal open={newTaskOpen} title="Create Case Task" onClose={() => setNewTaskOpen(false)} maxWidth="max-w-lg">
              <form onSubmit={(e) => { e.preventDefault(); handleCreateTask(); }} className="space-y-4 text-sm">
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Task Title *</p>
                  <input required value={newTaskForm.title} onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })} placeholder="Enter task title" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Description</p>
                  <textarea rows={3} value={newTaskForm.description} onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })} placeholder="Describe this task…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Priority</p>
                    <select value={newTaskForm.priority} onChange={(e) => setNewTaskForm({ ...newTaskForm, priority: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                      <option value="Normal">Normal</option>
                      <option value="High">High</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Due Date</p>
                    <input type="date" value={newTaskForm.dueDate} onChange={(e) => setNewTaskForm({ ...newTaskForm, dueDate: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Assigned To</p>
                  <select value={newTaskForm.assignedTo} onChange={(e) => setNewTaskForm({ ...newTaskForm, assignedTo: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                    <option value="">Unassigned</option>
                    {employees.map((e) => (
                      <option key={e.id} value={String(e.id)}>{e.display_name} ({e.employee_id})</option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setNewTaskOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Create Task</button>
                </div>
              </form>
            </Modal>
            {editingTaskId && (
              <Modal open={Boolean(editingTaskId)} title="Edit Task" onClose={() => setEditingTaskId(null)} maxWidth="max-w-lg">
                <form onSubmit={(e) => { e.preventDefault(); handleUpdateTask(editingTaskId); }} className="space-y-4 text-sm">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Task Title</p>
                    <input value={editTaskForm.title} onChange={(e) => setEditTaskForm({ ...editTaskForm, title: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Description</p>
                    <textarea rows={3} value={editTaskForm.description} onChange={(e) => setEditTaskForm({ ...editTaskForm, description: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Status</p>
                      <select value={editTaskForm.status} onChange={(e) => setEditTaskForm({ ...editTaskForm, status: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                        <option value="">No change</option>
                        <option value="Open">Open</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Completed">Completed</option>
                        <option value="Blocked">Blocked</option>
                      </select>
                    </div>
                    <div>
                      <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Priority</p>
                      <select value={editTaskForm.priority} onChange={(e) => setEditTaskForm({ ...editTaskForm, priority: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                        <option value="">No change</option>
                        <option value="Normal">Normal</option>
                        <option value="High">High</option>
                        <option value="Urgent">Urgent</option>
                      </select>
                    </div>
                    <div>
                      <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Due Date</p>
                      <input type="date" value={editTaskForm.dueDate} onChange={(e) => setEditTaskForm({ ...editTaskForm, dueDate: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setEditingTaskId(null)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                    <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Save Changes</button>
                  </div>
                </form>
              </Modal>
            )}
          </div>
        </div>
      )}

      {activeTab === 'interviews' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Activity size={18} className="text-purple-400" />
                  <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Case Interviews ({detail.interviews.length})</p>
                </div>
                <button
                  onClick={() => setNewInterviewOpen(true)}
                  className="px-3 py-1.5 text-xs font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20 transition-all"
                >
                  <Plus size={13} /> Schedule Interview
                </button>
              </div>
              {detail.interviews.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  <Shield size={32} className="mx-auto mb-3 opacity-20" />
                  <p>No interviews scheduled.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.interviews.map((i) => (
                    <div key={i.interview_id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30">
                      <div className="flex items-center justify-between mb-1">
                        <h4 className="font-bold text-sm text-white">{i.title}</h4>
                        <StatusBadge status={i.status} />
                      </div>
                      <p className="text-sm text-slate-300 mb-2">Participant: {i.participant_name} ({i.participant_role || 'Unspecified'})</p>
                      <div className="flex items-center gap-2 text-[10px] mb-1">
                        <span className="text-slate-500">Interviewer: {i.interviewer_name || 'Unassigned'}</span>
                        <span className="text-slate-500">{i.interview_date ? formatDateOnly(i.interview_date) : 'Not scheduled'}</span>
                        <span className="text-slate-500">{i.location || 'Location TBD'}</span>
                        <span className="text-slate-500">{i.method || 'Method TBD'}</span>
                      </div>
                      {i.notes && (
                        <div className="mt-2 pt-2 border-t border-purple-500/5">
                          <p className="text-[10px] text-slate-400">{i.notes}</p>
                        </div>
                      )}
                      {i.status !== 'Completed' && (
                        <button
                          onClick={() => handleUpdateInterview(i.interview_id)}
                          className="text-[9px] text-emerald-400 hover:text-emerald-300 font-bold px-2 py-1 border border-emerald-500/20 rounded hover:bg-emerald-500/5">Mark Completed</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-4">
            <Modal open={newInterviewOpen} title="Schedule Interview" onClose={() => setNewInterviewOpen(false)} maxWidth="max-w-lg">
              <form onSubmit={(e) => { e.preventDefault(); handleCreateInterview(); }} className="space-y-4 text-sm">
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Interview Title *</p>
                  <input required value={newInterviewForm.title} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, title: e.target.value })} placeholder="Enter interview title" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Participant Name *</p>
                  <input required value={newInterviewForm.participantName} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, participantName: e.target.value })} placeholder="Enter participant name" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Participant Role</p>
                    <input value={newInterviewForm.participantRole} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, participantRole: e.target.value })} placeholder="e.g. Witness, Subject" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Interviewer</p>
                    <select value={newInterviewForm.interviewerId} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, interviewerId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                      <option value="">Self</option>
                      {employees.map((e) => (
                        <option key={e.id} value={String(e.id)}>{e.display_name} ({e.employee_id})</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Date</p>
                    <input type="date" value={newInterviewForm.interviewDate} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, interviewDate: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Location</p>
                    <input value={newInterviewForm.location} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, location: e.target.value })} placeholder="Location or method" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                  </div>
                  <div>
                    <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Method</p>
                    <select value={newInterviewForm.method} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, method: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                      <option value="">In Person</option>
                      <option value="Phone">Phone</option>
                      <option value="Video">Video Conference</option>
                      <option value="Written">Written Statement</option>
                    </select>
                  </div>
                </div>
                <div>
                  <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Notes</p>
                  <textarea rows={3} value={newInterviewForm.notes} onChange={(e) => setNewInterviewForm({ ...newInterviewForm, notes: e.target.value })} placeholder="Interview notes…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setNewInterviewOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
                  <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Schedule Interview</button>
                </div>
              </form>
            </Modal>
          </div>
        </div>
      )}

      {activeTab === 'evidence' && (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ShieldAlert size={18} className="text-purple-400" />
              <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Restricted Evidence ({detail.evidence.length})</p>
            </div>
          </div>
          {detail.evidence.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">
              <Shield size={32} className="mx-auto mb-3 opacity-20" />
              <p>No evidence attached to this case.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {detail.evidence.map((ev) => (
                <div key={ev.evidence_id || ev.id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/20">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-xs text-purple-300">{ev.evidence_id}</span>
                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${evidenceTypeColor(ev.evidence_type)}`}>{ev.evidence_type}</span>
                  </div>
                  <p className="text-sm text-slate-300">{ev.description}</p>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {ev.file_name ? 'File: ' + ev.file_name + ' (' + ev.mime_type || 'unknown' + ', ' + ((ev.file_size || 0) / 1024).toFixed(1) + ' KB)' : 'Link-based evidence'}
                    {ev.disk_hash ? ` • Hash: ${ev.disk_hash.slice(0, 16)}…` : ''}
                    {ev.has_file && ev.download_url ? (
                      <a href={ev.download_url} target="_blank" rel="noreferrer" className="ml-2 text-xs text-purple-400 underline hover:text-purple-300">Download</a>
                    ) : null}
                    by {ev.added_by_name || 'Unknown'} • {formatDateTime(ev.created_at)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'reports' && (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <FileText size={18} className="text-purple-400" />
              <p className="font-bold text-sm text-white uppercase tracking-tighter text-[10px]">Investigation Reports ({detail.reports.length})</p>
            </div>
          </div>
          {detail.reports.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">
              <Shield size={32} className="mx-auto mb-3 opacity-20" />
              <p>No investigation reports filed.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {detail.reports.map((r) => (
                <div key={r.report_id || r.id} className="p-3 rounded-lg border border-purple-500/10 bg-[#050508]/20">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-xs text-purple-300">{r.report_id}</span>
                    <StatusBadge status={r.status} />
                  </div>
                  <p className="text-sm text-slate-300">{r.findings}</p>
                  <p className="text-[10px] text-slate-500 mt-1">
                    by {r.author_name || 'Unknown'} • {formatDateTime(r.created_at)}
                    {r.recommendation ? ` • Recommendation: {r.recommendation}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function priorityColors(p: string) {
  const colors: Record<string, string> = {
    Urgent: 'text-rose-400 border-rose-500/20 bg-rose-500/5',
    High: 'text-orange-400 border-orange-500/20 bg-orange-500/5',
    Normal: 'text-slate-400 border-slate-500/20 bg-slate-500/5',
    Low: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5'
  };
  return colors[p] || colors.Normal;
}

function evidenceTypeColor(t: string) {
  const colors: Record<string, string> = {
    Link: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
    File: 'text-purple-400 border-purple-500/20 bg-purple-500/5',
    Photo: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
    Video: 'text-orange-400 border-orange-500/20 bg-orange-500/5',
    Document: 'text-slate-400 border-slate-500/20 bg-slate-500/5'
  };
  return colors[t] || colors.Document;
}



