import React, { useEffect, useState } from 'react';
import {
  Award, Calendar, Check, ClipboardList, Construction, FileText,
  GraduationCap, Plus, Search, Truck, Users, Wrench, X
} from 'lucide-react';
import { api, type AuthState, formatDateOnly, formatDateTime } from '../lib/api';
import { AlertBanner, LoadingBlock, Modal, SimpleBarChart, StatCard, StatusBadge, PageIntro, GuidancePanel } from '../components/UI';

export type ManagementTab =
  | 'mgmt_dashboard'
  | 'employees'
  | 'applications'
  | 'mgmt_attendance'
  | 'mgmt_loa'
  | 'mgmt_roadwork'
  | 'fto'
  | 'divisions_hub'
  | 'fleet'
  | 'scheduling'
  | 'announcements_docs'
  | 'analytics';

type DivisionSummary = {
  code: string;
  memberCount: number;
  myRole: string | null;
};

const RANKS = [
  'Probationary', 'Junior Operator', 'Operator', 'Senior Operator',
  'Specialist', 'Crew Supervisor', 'Field Supervisor', 'Trial Management',
  'Management', 'Executive', 'Chief of Operations', 'Deputy Director', 'Director'
];
const DIVISIONS = ['HOD', 'OOS', 'FTO', 'CCD', 'COD', 'DCC'];

export function ManagementPortal({ tab, auth, refreshSignal }: { tab: ManagementTab; auth: AuthState; refreshSignal: number }) {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Data stores
  const [employees, setEmployees] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [applications, setApplications] = useState<any[]>([]);
  const [loas, setLoas] = useState<any[]>([]);
  const [roadworks, setRoadworks] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any>(null);
  const [ftoData, setFtoData] = useState<any>(null);
  const [divisions, setDivisions] = useState<any[]>([]);
  const [selectedDivDetail, setSelectedDivDetail] = useState<any>(null);
  const [fleetData, setFleetData] = useState<any>({ vehicles: [], maintenance: [] });
  const [assignments, setAssignments] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);

  // Filters
  const [empSearch, setEmpSearch] = useState('');
  const [empRankFilter, setEmpRankFilter] = useState('');
  const [empDivFilter, setEmpDivFilter] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState('');
  const [anFilters, setAnFilters] = useState({ division: '', rank: '', startDate: '', endDate: '' });

  // Modals
  const [createEmpOpen, setCreateEmpOpen] = useState(false);
  const [newEmp, setNewEmp] = useState({ displayName: '', discordId: '', discordUsername: '', robloxUsername: '', rank: 'Probationary', division: 'HOD', callsign: '', notes: '' });

  const [selectedEmp, setSelectedEmp] = useState<any>(null);
  const [empDetail, setEmpDetail] = useState<any>(null);
  const [rankAction, setRankAction] = useState({ newRank: 'Junior Operator', reason: '' });
  const [transferAction, setTransferAction] = useState({ newDivision: 'HOD', reason: '' });
  const [statusAction, setStatusAction] = useState({ status: 'Active', reason: '' });

  const [corrOpen, setCorrOpen] = useState(false);
  const [corrForm, setCorrForm] = useState({ employeeId: '', sessionId: '', correctedMinutes: '60', reason: '', forceClockOut: false });

  // FTO Forms
  const [traineeForm, setTraineeForm] = useState({ employeeId: '', ftoEmployeeId: '', stage: 'Phase 1' });
  const [sessionForm, setSessionForm] = useState({ traineeEmployeeId: '', topic: '', durationMinutes: '30', score: '90', result: 'Pass', evaluationNotes: '' });
  const [certForm, setCertForm] = useState({ employeeId: '', certificationName: 'Basic Traffic Control', notes: '' });

  // Fleet Forms
  const [vehForm, setVehForm] = useState({ vehicleId: '', name: '', type: 'Tow Truck', division: 'HOD', equipment: '' });
  const [assignVehModal, setAssignVehModal] = useState<any>(null);
  const [assignVehEmp, setAssignVehEmp] = useState('');

  // Scheduling & Assignments
  const [asnForm, setAsnForm] = useState({ assignedTo: '', title: '', location: '', priority: 'Normal', description: '' });
  const [schForm, setSchForm] = useState({ title: '', eventType: 'Shift', divisionCode: 'HOD', startTime: '', location: '', description: '' });

  // Announcements & Docs
  const [annForm, setAnnForm] = useState({ title: '', content: '', divisionCode: '', isPublic: true, postToDiscord: true });
  const [docForm, setDocForm] = useState({ title: '', category: 'SOP', divisionCode: '', content: '', url: '', minRankLevel: 1 });

  // Division edit
  const [divEdit, setDivEdit] = useState({ code: '', description: '', leadership_text: '', can_clock_in: true });
  const [membershipForm, setMembershipForm] = useState({ employeeId: '', role: 'Member', isPrimary: false });

  async function loadData() {
    setLoading(true);
    try {
      if (tab === 'mgmt_dashboard' || tab === 'analytics') {
        const q = new URLSearchParams();
        if (anFilters.division) q.set('division', anFilters.division);
        if (anFilters.rank) q.set('rank', anFilters.rank);
        if (anFilters.startDate) q.set('startDate', anFilters.startDate);
        if (anFilters.endDate) q.set('endDate', anFilters.endDate);
        setAnalytics(await api.get(`/api/executive/analytics?${q.toString()}`).then(r => r.data));
      }
      if (['mgmt_dashboard', 'employees', 'mgmt_attendance', 'fto', 'fleet', 'scheduling'].includes(tab)) {
        const q = new URLSearchParams();
        if (empSearch) q.set('q', empSearch);
        if (empRankFilter) q.set('rank', empRankFilter);
        if (empDivFilter) q.set('division', empDivFilter);
        if (empStatusFilter) q.set('status', empStatusFilter);
        setEmployees(await api.get(`/api/employees?${q.toString()}`).then(r => r.data));
      }
      if (tab === 'mgmt_dashboard' || tab === 'applications') {
        setApplications(await api.get('/api/applications').then(r => r.data));
      }
      if (tab === 'mgmt_dashboard' || tab === 'mgmt_loa') {
        setLoas(await api.get('/api/loa').then(r => r.data));
      }
      if (tab === 'mgmt_dashboard' || tab === 'mgmt_roadwork') {
        setRoadworks(await api.get('/api/roadwork').then(r => r.data));
      }
      if (tab === 'mgmt_attendance') {
        setAttendance(await api.get('/api/attendance/all').then(r => r.data));
      }
      if (tab === 'fto') {
        setFtoData(await api.get('/api/fto/dashboard').then(r => r.data));
      }
      if (tab === 'divisions_hub') {
        const allDivisions = await api.get<DivisionSummary[]>('/api/divisions').then(r => r.data);
        const divs = auth.permissions.isExecutive
          ? allDivisions
          : allDivisions.filter((division) => Boolean(division.myRole));
        setDivisions(divs);
        if (divs.length && !divs.some((division) => division.code === divEdit.code)) {
          loadDivisionDetail(divs[0].code);
        }
      }
      if (tab === 'fleet') {
        setFleetData(await api.get('/api/fleet').then(r => r.data));
      }
      if (tab === 'scheduling') {
        const [a, s] = await Promise.all([
          api.get('/api/operations/assignments').then(r => r.data),
          api.get('/api/operations/schedules').then(r => r.data)
        ]);
        setAssignments(a);
        setSchedules(s);
      }
      if (tab === 'announcements_docs') {
        const [an, docs] = await Promise.all([
          api.get('/api/operations/announcements?all=1').then(r => r.data),
          api.get('/api/operations/documents').then(r => r.data)
        ]);
        setAnnouncements(an);
        setDocuments(docs);
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to load management data.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [tab, refreshSignal]);

  const selectedDivisionCode = selectedDivDetail?.division?.code;
  const selectedDivisionRole = selectedDivisionCode ? auth.permissions.divisionRoles?.[selectedDivisionCode] : null;
  const canManageSelectedDivision = Boolean(
    auth.permissions.isExecutive ||
    selectedDivisionRole === 'Director'
  );
  const canManageSelectedMembership = Boolean(
    canManageSelectedDivision ||
    (selectedDivisionCode === 'OOS' && auth.permissions.isOOSLead)
  );
  const canManageFTO = Boolean(
    auth.permissions.isExecutive ||
    ['Supervisor', 'Director'].includes(auth.permissions.divisionRoles?.FTO || '')
  );

  async function loadDivisionDetail(code: string) {
    try {
      const res = await api.get(`/api/divisions/${code}`);
      setSelectedDivDetail(res.data);
      setDivEdit({
        code,
        description: res.data.division.description || '',
        leadership_text: res.data.division.leadership_text || '',
        can_clock_in: res.data.division.can_clock_in !== 0
      });
    } catch (err: any) {
      setSelectedDivDetail({ restricted: err.response?.data?.error || 'Access restricted for this division.' });
    }
  }

  async function openEmployeeModal(emp: any) {
    setSelectedEmp(emp);
    setRankAction({ newRank: emp.rank, reason: '' });
    setTransferAction({ newDivision: emp.division || 'HOD', reason: '' });
    setStatusAction({ status: emp.status, reason: '' });
    const detail = await api.get(`/api/employees/${emp.employee_id}`).then(r => r.data).catch(() => null);
    setEmpDetail(detail);
  }

  async function handleCreateEmployee(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/employees', newEmp);
      setCreateEmpOpen(false);
      setNewEmp({ displayName: '', discordId: '', discordUsername: '', robloxUsername: '', rank: 'Probationary', division: 'HOD', callsign: '', notes: '' });
      setMsg({ type: 'success', text: 'Employee created and Discord roles queued for sync.' });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to create employee' });
    }
  }

  async function handleRankChange(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmp) return;
    try {
      await api.post(`/api/employees/${selectedEmp.employee_id}/rank`, rankAction);
      setMsg({ type: 'success', text: `Updated ${selectedEmp.display_name} to ${rankAction.newRank}.` });
      openEmployeeModal({ ...selectedEmp, rank: rankAction.newRank });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update rank' });
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmp) return;
    try {
      await api.post(`/api/employees/${selectedEmp.employee_id}/transfer`, transferAction);
      setMsg({ type: 'success', text: `Transferred ${selectedEmp.display_name} to ${transferAction.newDivision}.` });
      openEmployeeModal({ ...selectedEmp, division: transferAction.newDivision });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to transfer' });
    }
  }

  async function handleStatusChange(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmp) return;
    try {
      await api.post(`/api/employees/${selectedEmp.employee_id}/status`, statusAction);
      setMsg({ type: 'success', text: `Status updated to ${statusAction.status}.` });
      openEmployeeModal({ ...selectedEmp, status: statusAction.status });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update status' });
    }
  }

  async function handleApplicationReview(applicationId: string, status: string) {
    const notes = window.prompt(`Optional notes for ${status}:`) || '';
    try {
      const res = await api.post(`/api/applications/${applicationId}/review`, { status, notes });
      setMsg({ type: 'success', text: `Application ${applicationId} -> ${status}${res.data.createdEmployee ? ` (Created ${res.data.createdEmployee.employee_id})` : ''}` });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to review application' });
    }
  }

  async function handleLoaAction(requestId: string, action: string) {
    const notes = window.prompt(`Optional notes for LOA ${action}:`) || '';
    try {
      await api.post('/api/loa/action', { requestId, action, notes });
      setMsg({ type: 'success', text: `LOA ${requestId} updated (${action}).` });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'LOA action failed' });
    }
  }

  async function handleRoadworkAction(requestId: string, status: string) {
    const notes = window.prompt(`Notes for roadwork ${status} (optional):`) || '';
    try {
      await api.post(`/api/roadwork/${requestId}/review`, { status, notes });
      setMsg({ type: 'success', text: `Roadwork ${requestId} marked ${status}.` });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Roadwork update failed' });
    }
  }

  async function handleSubmitCorrection(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/attendance/corrections', {
        ...corrForm,
        correctedMinutes: Number(corrForm.correctedMinutes)
      });
      setCorrOpen(false);
      setCorrForm({ employeeId: '', sessionId: '', correctedMinutes: '60', reason: '', forceClockOut: false });
      setMsg({ type: 'success', text: 'Immutable attendance correction logged and hours recalculated.' });
      loadData();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Correction failed' });
    }
  }

  return (
    <div className="space-y-6">
      {msg && <AlertBanner type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      {/* ==================== MANAGEMENT DASHBOARD ==================== */}
      {tab === 'mgmt_dashboard' && (
        loading ? <LoadingBlock /> : (
          <div className="space-y-6">
            <PageIntro
              title="Management Overview"
              subtitle="Department Command Dashboard"
              who="Management and above"
              what="Department-wide analytics, personnel counts, duty status, pending applications, LOAs, and roadwork requests."
              next="Review department stats, check pending items requiring your attention, and navigate to specific management functions using the sidebar."
            />
            <GuidancePanel
              title="Management Dashboard Guide"
              sections={[
                {
                  heading: 'Key Metrics',
                  items: [
                    { label: 'Total Personnel', description: 'Count of all active employees in the department.' },
                    { label: 'On Duty Now', description: 'Employees currently clocked in and on duty.' },
                    { label: 'Pending Apps', description: 'Recruitment applications awaiting review.' },
                    { label: 'Pending LOAs', description: 'Leave of Absence requests awaiting approval.' },
                    { label: 'Pending Roadwork', description: 'Roadwork requests awaiting approval.' },
                  ]
                },
                {
                  heading: 'What You Can Do',
                  items: [
                    { label: 'Employee Directory', description: 'View and manage all employees, ranks, divisions, and status.' },
                    { label: 'Applications', description: 'Review and approve/deny recruitment applications.' },
                    { label: 'LOA Reviews', description: 'Approve or decline Leave of Absence requests.' },
                    { label: 'Roadwork Approvals', description: 'Review and approve roadwork requests.' },
                    { label: 'Announcements & Docs', description: 'Publish announcements to website and Discord.' },
                    { label: 'Fleet Management', description: 'Manage vehicles and maintenance records.' },
                  ]
                }
              ]}
              open={false}
            />
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <StatCard label="Total Personnel" value={analytics?.department?.totalEmployees ?? 0} icon={Users} />
              <StatCard label="On Duty Now" value={analytics?.department?.onDutyEmployees ?? 0} icon={Check} accent="emerald" />
              <StatCard label="Pending Apps" value={applications.filter(a => ['Submitted', 'Under Review'].includes(a.status)).length} icon={ClipboardList} accent="blue" />
              <StatCard label="Pending LOAs" value={loas.filter(l => l.status === 'Pending').length} icon={Calendar} accent="orange" />
              <StatCard label="Pending Roadwork" value={roadworks.filter(r => ['Submitted', 'Pending Approval'].includes(r.status)).length} icon={Construction} accent="rose" />
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h3 className="font-bold text-sm uppercase tracking-wider text-slate-500">Currently On Duty</h3>
                {employees.filter(e => e.is_on_duty).length === 0 ? (
                  <p className="text-xs text-slate-400">No personnel currently on duty.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {employees.filter(e => e.is_on_duty).map(e => (
                      <div key={e.employee_id} className="flex justify-between items-center p-2.5 rounded bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                        <span className="font-bold">{e.display_name} ({e.employee_id})</span>
                        <span>{e.rank} • {e.division}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <SimpleBarChart
                title="Hours Logged by Division"
                valueSuffix="h"
                data={(analytics?.divisions || []).map((d: any) => ({ label: d.division || 'Unassigned', value: Number(d.hours || 0) }))}
              />
            </div>

            <AlertBanner type="info" message="Note: Management oversees operations, hiring, schedules, and roadwork. Disciplinary investigations & punishments remain strictly governed by the Office of Standards (OOS) permission chain." />
          </div>
        )
      )}

      {/* ==================== EMPLOYEE DIRECTORY & MANAGEMENT ==================== */}
      {tab === 'employees' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap gap-3 items-center justify-between">
            <div className="flex flex-wrap gap-2 items-center flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
                <input value={empSearch} onChange={e => setEmpSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && loadData()} placeholder="Search name, ID, callsign, Discord..." className="w-full pl-9 pr-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <select value={empRankFilter} onChange={e => setEmpRankFilter(e.target.value)} className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">All Ranks</option>
                {RANKS.map(r => <option key={r}>{r}</option>)}
              </select>
              <select value={empDivFilter} onChange={e => setEmpDivFilter(e.target.value)} className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">All Divisions</option>
                {DIVISIONS.map(d => <option key={d}>{d}</option>)}
              </select>
              <select value={empStatusFilter} onChange={e => setEmpStatusFilter(e.target.value)} className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">All Statuses</option>
                <option>Active</option><option>LOA</option><option>Suspended</option><option>Inactive</option><option>Archived</option><option>Terminated</option>
              </select>
              <button onClick={loadData} className="px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded">Filter</button>
            </div>
            <button onClick={() => setCreateEmpOpen(true)} className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded flex items-center gap-1.5">
              <Plus size={15} /> Hire / Create Employee
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase">
                  <tr><th className="p-3">ID</th><th className="p-3">Name</th><th className="p-3">Callsign</th><th className="p-3">Rank</th><th className="p-3">Division</th><th className="p-3">Hours</th><th className="p-3">Status</th><th className="p-3">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {employees.map(e => (
                    <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="p-3 font-mono font-bold">{e.employee_id}</td>
                      <td className="p-3 font-semibold">{e.display_name} {e.is_on_duty ? <span className="ml-1 text-emerald-600">●</span> : null}</td>
                      <td className="p-3 font-mono">{e.callsign || '—'}</td>
                      <td className="p-3">{e.rank}</td>
                      <td className="p-3">{e.division}</td>
                      <td className="p-3 font-mono">{(e.total_hours || 0).toFixed(1)}h</td>
                      <td className="p-3"><StatusBadge status={e.status} /></td>
                      <td className="p-3">
                        <button onClick={() => openEmployeeModal(e)} className="px-2.5 py-1 bg-slate-900 dark:bg-slate-800 text-white rounded font-semibold">Manage</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Create Employee Modal */}
          <Modal open={createEmpOpen} title="Hire / Create Employee Record" onClose={() => setCreateEmpOpen(false)}>
            <form onSubmit={handleCreateEmployee} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Display Name *" value={newEmp.displayName} onChange={e => setNewEmp({ ...newEmp, displayName: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input placeholder="Discord User ID" value={newEmp.discordId} onChange={e => setNewEmp({ ...newEmp, discordId: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input placeholder="Discord Username" value={newEmp.discordUsername} onChange={e => setNewEmp({ ...newEmp, discordUsername: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input placeholder="Roblox Username" value={newEmp.robloxUsername} onChange={e => setNewEmp({ ...newEmp, robloxUsername: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <select value={newEmp.rank} onChange={e => setNewEmp({ ...newEmp, rank: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {RANKS.map(r => <option key={r}>{r}</option>)}
                </select>
                <select value={newEmp.division} onChange={e => setNewEmp({ ...newEmp, division: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {DIVISIONS.map(d => <option key={d}>{d}</option>)}
                </select>
              </div>
              <input placeholder="Callsign (auto-generated if blank)" value={newEmp.callsign} onChange={e => setNewEmp({ ...newEmp, callsign: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <textarea rows={2} placeholder="Administrative Notes" value={newEmp.notes} onChange={e => setNewEmp({ ...newEmp, notes: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded">Create Employee Profile</button>
            </form>
          </Modal>

          {/* Manage Employee Modal */}
          <Modal open={Boolean(selectedEmp)} title={`Employee Profile: ${selectedEmp?.display_name || ''} (${selectedEmp?.employee_id || ''})`} onClose={() => setSelectedEmp(null)} maxWidth="max-w-3xl">
            {selectedEmp && (
              <div className="space-y-5 text-xs">
                <div className="grid md:grid-cols-3 gap-4">
                  <form onSubmit={handleRankChange} className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="font-bold uppercase text-slate-500">Promote / Change Rank</p>
                    <select value={rankAction.newRank} onChange={e => setRankAction({ ...rankAction, newRank: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      {RANKS.map(r => <option key={r}>{r}</option>)}
                    </select>
                    <input placeholder="Reason" value={rankAction.reason} onChange={e => setRankAction({ ...rankAction, reason: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <button type="submit" className="w-full py-1.5 bg-orange-600 text-white font-bold rounded">Update Rank</button>
                  </form>

                  <form onSubmit={handleTransfer} className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="font-bold uppercase text-slate-500">Transfer Division</p>
                    <select value={transferAction.newDivision} onChange={e => setTransferAction({ ...transferAction, newDivision: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      {DIVISIONS.map(d => <option key={d}>{d}</option>)}
                    </select>
                    <input placeholder="Reason" value={transferAction.reason} onChange={e => setTransferAction({ ...transferAction, reason: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <button type="submit" className="w-full py-1.5 bg-slate-900 text-white font-bold rounded">Transfer</button>
                  </form>

                  <form onSubmit={handleStatusChange} className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="font-bold uppercase text-slate-500">Employment Status</p>
                    <select value={statusAction.status} onChange={e => setStatusAction({ ...statusAction, status: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option>Active</option><option>LOA</option><option>Inactive</option><option>Archived</option>
                      {auth.permissions?.isOOS || auth.permissions?.isExecutive ? (<><option>Suspended</option><option>Terminated</option><option>Blacklisted</option></>) : null}
                    </select>
                    <input placeholder="Reason" value={statusAction.reason} onChange={e => setStatusAction({ ...statusAction, reason: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <button type="submit" className="w-full py-1.5 bg-indigo-600 text-white font-bold rounded">Apply Status</button>
                  </form>
                </div>

                <div>
                  <p className="font-bold uppercase text-slate-500 mb-2">Permanent Employee History</p>
                  <div className="max-h-48 overflow-y-auto space-y-1.5 border border-slate-200 dark:border-slate-800 rounded p-2.5">
                    {(empDetail?.history || []).length === 0 ? <p className="text-slate-400">No history entries yet.</p> : empDetail.history.map((h: any) => (
                      <div key={h.history_id} className="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1">
                        <span><strong>{h.change_type}</strong>: {h.previous_value ? `${h.previous_value} → ` : ''}{h.new_value} {h.reason ? `(${h.reason})` : ''}</span>
                        <span className="text-slate-400">{formatDateOnly(h.created_at)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </Modal>
        </div>
      )}

      {/* ==================== APPLICATIONS ==================== */}
      {tab === 'applications' && (
        <div className="space-y-4">
          {applications.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 p-8 rounded-lg border border-slate-200 dark:border-slate-800 text-sm text-slate-500">No applications submitted yet.</div>
          ) : applications.map(a => (
            <div key={a.application_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-slate-500 mr-2">{a.application_id}</span>
                  <span className="font-bold text-base">{a.discord_username}</span>
                  <span className="text-xs text-slate-500 ml-2">({a.type})</span>
                </div>
                <StatusBadge status={a.status} />
              </div>
              <div className="grid md:grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-950 p-3 rounded border border-slate-200 dark:border-slate-800">
                {Object.entries(a.answersObj || {}).map(([k, v]) => (
                  <div key={k}><strong className="uppercase text-slate-500">{k}:</strong> <span>{String(v)}</span></div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <button onClick={() => handleApplicationReview(a.application_id, 'Under Review')} className="px-3 py-1.5 rounded bg-slate-200 dark:bg-slate-800 font-semibold">Mark Under Review</button>
                <button onClick={() => handleApplicationReview(a.application_id, 'Interview Required')} className="px-3 py-1.5 rounded bg-amber-600 text-white font-semibold">Schedule Interview</button>
                <button onClick={() => handleApplicationReview(a.application_id, 'Accepted')} className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold">Accept & Hire</button>
                <button onClick={() => handleApplicationReview(a.application_id, 'Denied')} className="px-3 py-1.5 rounded bg-rose-600 text-white font-semibold">Deny</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ==================== ATTENDANCE MANAGEMENT ==================== */}
      {tab === 'mgmt_attendance' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-base">Department Attendance & Immutable Corrections</h3>
            <button onClick={() => setCorrOpen(true)} className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded flex items-center gap-1.5">
              <Plus size={14} /> Log Attendance Correction
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase">
                  <tr><th className="p-3">Session</th><th className="p-3">Employee</th><th className="p-3">Type</th><th className="p-3">In</th><th className="p-3">Out</th><th className="p-3">Mins</th><th className="p-3">Status</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(attendance?.sessions || []).map((s: any) => (
                    <tr key={s.id}>
                      <td className="p-3 font-mono">{s.session_id || s.id}</td>
                      <td className="p-3 font-semibold">{s.display_name} ({s.emp_code})</td>
                      <td className="p-3">{s.shift_type}</td>
                      <td className="p-3">{formatDateTime(s.clock_in)}</td>
                      <td className="p-3">{formatDateTime(s.clock_out)}</td>
                      <td className="p-3 font-mono">{s.duration_minutes}m</td>
                      <td className="p-3"><StatusBadge status={s.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <Modal open={corrOpen} title="Create Immutable Attendance Correction" onClose={() => setCorrOpen(false)}>
            <form onSubmit={handleSubmitCorrection} className="space-y-3 text-xs">
              <select required value={corrForm.employeeId} onChange={e => setCorrForm({ ...corrForm, employeeId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select Employee...</option>
                {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>)}
              </select>
              <input placeholder="Session ID (optional — blank creates manual adjustment)" value={corrForm.sessionId} onChange={e => setCorrForm({ ...corrForm, sessionId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <input required type="number" min={0} placeholder="Corrected Duration (Minutes)" value={corrForm.correctedMinutes} onChange={e => setCorrForm({ ...corrForm, correctedMinutes: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <label className="flex items-center gap-2"><input type="checkbox" checked={corrForm.forceClockOut} onChange={e => setCorrForm({ ...corrForm, forceClockOut: e.target.checked })} /> Force clock-out active session</label>
              <textarea required rows={3} placeholder="Mandatory Correction Reason" value={corrForm.reason} onChange={e => setCorrForm({ ...corrForm, reason: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2.5 bg-orange-600 text-white font-bold rounded">Record Correction</button>
            </form>
          </Modal>
        </div>
      )}

      {/* ==================== LOA MANAGEMENT ==================== */}
      {tab === 'mgmt_loa' && (
        <div className="space-y-3">
          {loas.length === 0 ? <div className="bg-white dark:bg-slate-900 p-8 rounded-lg border border-slate-200 dark:border-slate-800 text-sm text-slate-500">No LOA requests found.</div> : loas.map(l => (
            <div key={l.request_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2"><span className="font-mono font-bold">{l.request_id}</span><span className="font-bold text-sm">{l.display_name} ({l.rank})</span><StatusBadge status={l.status} /></div>
                <p>Reason: <strong>{l.reason}</strong> • {l.start_date} → {l.expected_return}</p>
              </div>
              <div className="flex gap-2">
                {l.status === 'Pending' && (
                  <>
                    <button onClick={() => handleLoaAction(l.request_id, 'approve')} className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded">Approve</button>
                    <button onClick={() => handleLoaAction(l.request_id, 'decline')} className="px-3 py-1.5 bg-rose-600 text-white font-bold rounded">Decline</button>
                  </>
                )}
                {l.status === 'Approved' && (
                  <button onClick={() => handleLoaAction(l.request_id, 'return')} className="px-3 py-1.5 bg-sky-600 text-white font-bold rounded">Mark Returned</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ==================== ROADWORK MANAGEMENT ==================== */}
      {tab === 'mgmt_roadwork' && (
        <div className="space-y-3">
          {roadworks.length === 0 ? <div className="bg-white dark:bg-slate-900 p-8 rounded-lg border border-slate-200 dark:border-slate-800 text-sm text-slate-500">No roadwork requests found.</div> : roadworks.map(r => (
            <div key={r.request_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2 text-xs">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div><span className="font-mono font-bold mr-2">{r.request_id}</span><strong className="text-sm">{r.location}</strong> <span className="text-slate-500">({r.work_type}) by {r.requester_name}</span></div>
                <StatusBadge status={r.status} />
              </div>
              <p className="text-slate-600 dark:text-slate-300">{r.description}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button onClick={() => handleRoadworkAction(r.request_id, 'Approved')} className="px-3 py-1 bg-emerald-600 text-white font-bold rounded">Approve</button>
                <button onClick={() => handleRoadworkAction(r.request_id, 'Scheduled')} className="px-3 py-1 bg-sky-600 text-white font-bold rounded">Schedule</button>
                <button onClick={() => handleRoadworkAction(r.request_id, 'In Progress')} className="px-3 py-1 bg-orange-600 text-white font-bold rounded">In Progress</button>
                <button onClick={() => handleRoadworkAction(r.request_id, 'Completed')} className="px-3 py-1 bg-slate-900 text-white font-bold rounded">Complete</button>
                <button onClick={() => handleRoadworkAction(r.request_id, 'Rejected')} className="px-3 py-1 bg-rose-600 text-white font-bold rounded">Reject</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ==================== FTO TRAINING MANAGEMENT ==================== */}
      {tab === 'fto' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Trainees" value={ftoData?.statistics?.totalTrainees ?? 0} icon={GraduationCap} />
            <StatCard label="Active Trainees" value={ftoData?.statistics?.activeTrainees ?? 0} accent="orange" />
            <StatCard label="Sessions Logged" value={ftoData?.statistics?.totalSessions ?? 0} accent="blue" />
            <StatCard label="Pass Rate" value={`${ftoData?.statistics?.passRate ?? 0}%`} accent="emerald" />
          </div>

          {canManageFTO ? <div className="grid lg:grid-cols-3 gap-4">
            <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/fto/trainees', traineeForm); setMsg({ type: 'success', text: 'Trainee enrolled.' }); loadData(); }} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2 text-xs">
              <p className="font-bold uppercase text-slate-500">Enroll Trainee</p>
              <select required value={traineeForm.employeeId} onChange={e => setTraineeForm({ ...traineeForm, employeeId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select Employee...</option>
                {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name} ({e.rank})</option>)}
              </select>
              <input value={traineeForm.stage} onChange={e => setTraineeForm({ ...traineeForm, stage: e.target.value })} placeholder="Stage (e.g. Phase 1)" className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2 bg-orange-600 text-white font-bold rounded">Enroll</button>
            </form>

            <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/fto/sessions', sessionForm); setMsg({ type: 'success', text: 'Training session logged.' }); loadData(); }} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2 text-xs">
              <p className="font-bold uppercase text-slate-500">Log Session / Evaluation</p>
              <select required value={sessionForm.traineeEmployeeId} onChange={e => setSessionForm({ ...sessionForm, traineeEmployeeId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select Trainee...</option>
                {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name}</option>)}
              </select>
              <input required placeholder="Topic" value={sessionForm.topic} onChange={e => setSessionForm({ ...sessionForm, topic: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" placeholder="Score %" value={sessionForm.score} onChange={e => setSessionForm({ ...sessionForm, score: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <select value={sessionForm.result} onChange={e => setSessionForm({ ...sessionForm, result: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"><option>Pass</option><option>Fail</option></select>
              </div>
              <button type="submit" className="w-full py-2 bg-slate-900 text-white font-bold rounded">Log Evaluation</button>
            </form>

            <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/fto/certifications', certForm); setMsg({ type: 'success', text: 'Certification awarded.' }); loadData(); }} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2 text-xs">
              <p className="font-bold uppercase text-slate-500">Award Certification</p>
              <select required value={certForm.employeeId} onChange={e => setCertForm({ ...certForm, employeeId: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select Employee...</option>
                {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name}</option>)}
              </select>
              <select value={certForm.certificationName} onChange={e => setCertForm({ ...certForm, certificationName: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {(ftoData?.certDefs || []).map((c: any) => <option key={c.code} value={c.name}>{c.name}</option>)}
              </select>
              <button type="submit" className="w-full py-2 bg-emerald-600 text-white font-bold rounded flex items-center justify-center gap-1"><Award size={14} /> Award</button>
            </form>
          </div> : <AlertBanner type="info" message="FTO membership grants access to training records. Only FTO Supervisors, FTO Directors, and Executive Board can manage trainees, evaluations, or certifications." />}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="font-bold text-sm">Trainee Roster & Completion</h3>
            {(ftoData?.trainees || []).map((t: any) => (
              <div key={t.record_id} className="p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2 text-xs">
                <div>
                  <span className="font-mono font-bold mr-2">{t.record_id}</span>
                  <strong>{t.trainee_name}</strong> ({t.stage}) — FTO: {t.fto_name || 'Unassigned'}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={t.status} />
                  {canManageFTO && t.status === 'In Progress' && (
                    <>
                      <button onClick={async () => { await api.post('/api/fto/complete', { recordId: t.record_id, decision: 'Pass' }); loadData(); }} className="px-2.5 py-1 bg-emerald-600 text-white font-bold rounded">Pass</button>
                      <button onClick={async () => { await api.post('/api/fto/complete', { recordId: t.record_id, decision: 'Fail' }); loadData(); }} className="px-2.5 py-1 bg-rose-600 text-white font-bold rounded">Fail</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== DIVISIONS HUB (HOD, OOS, FTO, CCD, COD) ==================== */}
      {tab === 'divisions_hub' && (
        <div className="space-y-6">
          {divisions.length === 0 && <AlertBanner type="info" message="No division memberships are assigned to your account yet." />}
          <div className="flex flex-wrap gap-2">
            {divisions.map(d => (
              <button
                key={d.code}
                onClick={() => loadDivisionDetail(d.code)}
                className={`px-4 py-2 rounded text-xs font-bold border ${divEdit.code === d.code ? 'bg-orange-600 text-white border-orange-600' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'}`}
              >
                {d.code} ({d.memberCount})
              </button>
            ))}
          </div>

          {selectedDivDetail?.restricted ? (
            <AlertBanner type="error" message={selectedDivDetail.restricted} />
          ) : selectedDivDetail?.division ? (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
                <h3 className="font-bold text-base">{selectedDivDetail.division.code} — {selectedDivDetail.division.name}</h3>
                {canManageSelectedDivision ? (
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    await api.patch(`/api/divisions/${divEdit.code}`, divEdit);
                    setMsg({ type: 'success', text: `Saved ${divEdit.code} configuration.` });
                    loadDivisionDetail(divEdit.code);
                  }} className="space-y-3">
                    <div>
                      <label className="block font-bold uppercase text-slate-500 mb-1">Description</label>
                      <textarea rows={3} value={divEdit.description} onChange={e => setDivEdit({ ...divEdit, description: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    </div>
                    <div>
                      <label className="block font-bold uppercase text-slate-500 mb-1">Leadership</label>
                      <input value={divEdit.leadership_text} onChange={e => setDivEdit({ ...divEdit, leadership_text: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    </div>
                    <label className="flex items-center gap-2 font-semibold">
                      <input type="checkbox" checked={divEdit.can_clock_in} onChange={e => setDivEdit({ ...divEdit, can_clock_in: e.target.checked })} />
                      Allow Division Members to Clock In
                    </label>
                    <button type="submit" className="px-4 py-2 bg-orange-600 text-white font-bold rounded">Save Division Settings</button>
                  </form>
                ) : (
                  <p className="text-slate-500">Your {selectedDivisionRole || 'member'} access is read-only.</p>
                )}
              </div>
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
                <h4 className="font-bold text-sm">Assigned Division Roster ({selectedDivDetail.members.length})</h4>
                {canManageSelectedMembership && (
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api.post(`/api/divisions/${selectedDivisionCode}/memberships`, membershipForm);
                      setMembershipForm({ employeeId: '', role: 'Member', isPrimary: false });
                      setMsg({ type: 'success', text: `Updated ${selectedDivisionCode} membership.` });
                      await loadDivisionDetail(selectedDivisionCode);
                    } catch (err: any) {
                      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update division membership.' });
                    }
                  }} className="grid sm:grid-cols-4 gap-2">
                    <input required value={membershipForm.employeeId} onChange={e => setMembershipForm({ ...membershipForm, employeeId: e.target.value })} placeholder="Employee ID / Discord ID" className="sm:col-span-2 p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <select value={membershipForm.role} onChange={e => setMembershipForm({ ...membershipForm, role: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option>Member</option><option>Supervisor</option>
                      {auth.permissions.isExecutive && <option>Director</option>}
                    </select>
                    <button type="submit" className="px-3 py-2 bg-slate-900 text-white font-bold rounded">Assign</button>
                    <label className="sm:col-span-4 flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <input type="checkbox" checked={membershipForm.isPrimary} onChange={e => setMembershipForm({ ...membershipForm, isPrimary: e.target.checked })} />
                      Set as employee's primary division (use only when transferring them)
                    </label>
                  </form>
                )}
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {selectedDivDetail.members.map((m: any) => (
                    <div key={m.employee_id} className="flex flex-wrap justify-between items-center gap-2 p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <span className="font-bold">{m.display_name} ({m.employee_id})</span>
                      <span>{m.rank} • {m.role_in_division} • {(m.total_hours || 0).toFixed(1)}h {m.is_on_duty ? '🟢' : ''}</span>
                      {canManageSelectedMembership && m.has_membership && m.division !== selectedDivisionCode && (
                        <button onClick={async () => {
                          try {
                            await api.delete(`/api/divisions/${selectedDivisionCode}/memberships/${m.employee_id}`);
                            await loadDivisionDetail(selectedDivisionCode);
                            setMsg({ type: 'success', text: `Removed ${m.display_name} from ${selectedDivisionCode}.` });
                          } catch (err: any) {
                            setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to remove division membership.' });
                          }
                        }} className="text-rose-600 font-bold">Remove</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* ==================== FLEET MANAGEMENT ==================== */}
      {tab === 'fleet' && (
        <div className="space-y-6">
          <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/fleet', vehForm); setVehForm({ vehicleId: '', name: '', type: 'Tow Truck', division: 'HOD', equipment: '' }); setMsg({ type: 'success', text: 'Vehicle added.' }); loadData(); }} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 grid sm:grid-cols-5 gap-2 text-xs">
            <input placeholder="Unit ID (e.g. DOT-101)" value={vehForm.vehicleId} onChange={e => setVehForm({ ...vehForm, vehicleId: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input required placeholder="Vehicle Name *" value={vehForm.name} onChange={e => setVehForm({ ...vehForm, name: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input required placeholder="Type *" value={vehForm.type} onChange={e => setVehForm({ ...vehForm, type: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <select value={vehForm.division} onChange={e => setVehForm({ ...vehForm, division: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {DIVISIONS.map(d => <option key={d}>{d}</option>)}
            </select>
            <button type="submit" className="bg-orange-600 text-white font-bold rounded flex items-center justify-center gap-1"><Truck size={14} /> Add Vehicle</button>
          </form>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {fleetData.vehicles.map((v: any) => (
              <div key={v.vehicle_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2 text-xs">
                <div className="flex justify-between items-center"><span className="font-mono font-bold">{v.vehicle_id}</span><StatusBadge status={v.status} /></div>
                <p className="font-bold text-sm">{v.name}</p>
                <p className="text-slate-500">{v.type} • {v.division} • Condition: {v.condition}</p>
                <p>Assigned: <strong>{v.assigned_employee_name || 'Unassigned'}</strong></p>
                <div className="flex gap-2 pt-2">
                  <button onClick={() => setAssignVehModal(v)} className="px-2.5 py-1 bg-slate-900 text-white rounded font-semibold">Assign</button>
                  {v.assigned_to && <button onClick={async () => { await api.patch(`/api/fleet/${v.vehicle_id}`, { assignedTo: null }); loadData(); }} className="px-2.5 py-1 bg-slate-200 dark:bg-slate-800 rounded font-semibold">Unassign</button>}
                  <button onClick={async () => {
                    const issue = window.prompt('Describe maintenance issue:');
                    if (issue) { await api.post(`/api/fleet/${v.vehicle_id}/maintenance`, { issueDescription: issue, setVehicleStatus: 'Maintenance' }); loadData(); }
                  }} className="px-2.5 py-1 bg-amber-600 text-white rounded font-semibold flex items-center gap-1"><Wrench size={12} /> Maint</button>
                </div>
              </div>
            ))}
          </div>

          <Modal open={Boolean(assignVehModal)} title={`Assign Vehicle ${assignVehModal?.vehicle_id || ''}`} onClose={() => setAssignVehModal(null)}>
            <form onSubmit={async (e) => { e.preventDefault(); await api.patch(`/api/fleet/${assignVehModal.vehicle_id}`, { assignedTo: assignVehEmp }); setAssignVehModal(null); loadData(); }} className="space-y-3 text-xs">
              <select required value={assignVehEmp} onChange={e => setAssignVehEmp(e.target.value)} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Select Employee...</option>
                {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>)}
              </select>
              <button type="submit" className="w-full py-2 bg-orange-600 text-white font-bold rounded">Confirm Assignment</button>
            </form>
          </Modal>
        </div>
      )}

      {/* ==================== SCHEDULING & ASSIGNMENTS ==================== */}
      {tab === 'scheduling' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
            <h3 className="font-bold text-base">Create Employee Assignment</h3>
            <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/operations/assignments', asnForm); setAsnForm({ assignedTo: '', title: '', location: '', priority: 'Normal', description: '' }); setMsg({ type: 'success', text: 'Assignment created & notified.' }); loadData(); }} className="space-y-2">
              <select required value={asnForm.assignedTo} onChange={e => setAsnForm({ ...asnForm, assignedTo: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Assign To Employee...</option>
                {employees.map(e => <option key={e.id} value={e.employee_id}>{e.display_name} ({e.rank})</option>)}
              </select>
              <input required placeholder="Assignment Title *" value={asnForm.title} onChange={e => setAsnForm({ ...asnForm, title: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Location" value={asnForm.location} onChange={e => setAsnForm({ ...asnForm, location: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <select value={asnForm.priority} onChange={e => setAsnForm({ ...asnForm, priority: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"><option>Low</option><option>Normal</option><option>High</option><option>Urgent</option></select>
              </div>
              <textarea rows={2} placeholder="Instructions" value={asnForm.description} onChange={e => setAsnForm({ ...asnForm, description: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2 bg-orange-600 text-white font-bold rounded">Assign & Notify</button>
            </form>
            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800 max-h-64 overflow-y-auto">
              {assignments.map(a => (
                <div key={a.assignment_id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800 flex justify-between items-center">
                  <div><strong>{a.title}</strong> → {a.assignee_name} <StatusBadge status={a.status} /></div>
                  {a.status !== 'Cancelled' && <button onClick={async () => { await api.delete(`/api/operations/assignments/${a.assignment_id}`); loadData(); }} className="text-rose-600"><X size={14} /></button>}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
            <h3 className="font-bold text-base">Department Calendar & Shift Schedule</h3>
            <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/operations/schedules', schForm); setSchForm({ title: '', eventType: 'Shift', divisionCode: 'HOD', startTime: '', location: '', description: '' }); setMsg({ type: 'success', text: 'Schedule event added.' }); loadData(); }} className="space-y-2">
              <input required placeholder="Event / Shift Title *" value={schForm.title} onChange={e => setSchForm({ ...schForm, title: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <div className="grid grid-cols-2 gap-2">
                <select value={schForm.eventType} onChange={e => setSchForm({ ...schForm, eventType: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"><option>Shift</option><option>Training</option><option>Roadwork</option><option>Department Meeting</option></select>
                <input required type="datetime-local" value={schForm.startTime} onChange={e => setSchForm({ ...schForm, startTime: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <input placeholder="Location" value={schForm.location} onChange={e => setSchForm({ ...schForm, location: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2 bg-slate-900 text-white font-bold rounded">Add Calendar Event</button>
            </form>
            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800 max-h-64 overflow-y-auto">
              {schedules.map(s => (
                <div key={s.schedule_id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between font-bold"><span>{s.title}</span><StatusBadge status={s.event_type} /></div>
                  <p className="text-slate-500">{s.start_time} {s.location ? `• ${s.location}` : ''}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== ANNOUNCEMENTS & DOCUMENTS ==================== */}
      {tab === 'announcements_docs' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
            <h3 className="font-bold text-base">Publish Announcement (Website + Discord)</h3>
            <form onSubmit={async (e) => { e.preventDefault(); try { const r = await api.post('/api/operations/announcements', annForm); const ds = r.data?.discordSync || { status: 'skipped' }; let text = 'Announcement published to website.'; if (ds.status === 'completed') text += ' Synced to Discord.'; else if (ds.status === 'failed') text += ' Discord sync failed, will retry automatically.'; else if (ds.status === 'skipped') text += ' Discord sync disabled.'; setAnnForm({ title: '', content: '', divisionCode: '', isPublic: true, postToDiscord: true }); setMsg({ type: 'success', text }); loadData(); } catch (err: any) { setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to publish announcement.' }); } }} className="space-y-2">
              <input required placeholder="Title *" value={annForm.title} onChange={e => setAnnForm({ ...annForm, title: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <select value={annForm.divisionCode} onChange={e => setAnnForm({ ...annForm, divisionCode: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Department-Wide</option>
                {DIVISIONS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
              <textarea required rows={3} placeholder="Announcement Body *" value={annForm.content} onChange={e => setAnnForm({ ...annForm, content: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <div className="flex gap-4">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={annForm.isPublic} onChange={e => setAnnForm({ ...annForm, isPublic: e.target.checked })} /> Public Homepage</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={annForm.postToDiscord} onChange={e => setAnnForm({ ...annForm, postToDiscord: e.target.checked })} /> Sync to Discord</label>
              </div>
              <button type="submit" className="w-full py-2 bg-orange-600 text-white font-bold rounded">Publish</button>
            </form>
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 max-h-56 overflow-y-auto">
              {announcements.map(a => (
                <div key={a.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
                  <div className="font-bold">{a.title}</div>
                  <p className="text-slate-500 line-clamp-2">{a.content}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
            <h3 className="font-bold text-base flex items-center gap-2"><FileText size={16} /> Department Documents & SOPs</h3>
            <form onSubmit={async (e) => { e.preventDefault(); await api.post('/api/operations/documents', docForm); setDocForm({ title: '', category: 'SOP', divisionCode: '', content: '', url: '', minRankLevel: 1 }); setMsg({ type: 'success', text: 'Document saved.' }); loadData(); }} className="space-y-2">
              <input required placeholder="Document Title *" value={docForm.title} onChange={e => setDocForm({ ...docForm, title: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Category (SOP/Policy)" value={docForm.category} onChange={e => setDocForm({ ...docForm, category: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="number" min={1} max={13} placeholder="Min Rank Level" value={docForm.minRankLevel} onChange={e => setDocForm({ ...docForm, minRankLevel: Number(e.target.value) })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <textarea required rows={3} placeholder="Document Content *" value={docForm.content} onChange={e => setDocForm({ ...docForm, content: e.target.value })} className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2 bg-slate-900 text-white font-bold rounded">Save Document</button>
            </form>
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 max-h-56 overflow-y-auto">
              {documents.map(d => (
                <div key={d.doc_id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between font-bold"><span>{d.title}</span><span className="text-slate-400">{d.category}</span></div>
                  <p className="text-slate-500 mt-1">{d.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== ANALYTICS (REAL DATABASE CHARTS) ==================== */}
      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap gap-2 items-center text-xs">
            <select value={anFilters.division} onChange={e => setAnFilters({ ...anFilters, division: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="">All Divisions</option>
              {DIVISIONS.map(d => <option key={d}>{d}</option>)}
            </select>
            <select value={anFilters.rank} onChange={e => setAnFilters({ ...anFilters, rank: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="">All Ranks</option>
              {RANKS.map(r => <option key={r}>{r}</option>)}
            </select>
            <input type="date" value={anFilters.startDate} onChange={e => setAnFilters({ ...anFilters, startDate: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input type="date" value={anFilters.endDate} onChange={e => setAnFilters({ ...anFilters, endDate: e.target.value })} className="p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <button onClick={loadData} className="px-4 py-2 bg-orange-600 text-white font-bold rounded">Apply Filters</button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Avg Shift Duration" value={`${analytics?.attendance?.avgShiftMinutes ?? 0}m`} />
            <StatCard label="Total Logged Hours" value={`${analytics?.department?.totalHours ?? 0}h`} accent="orange" />
            <StatCard label="Roadwork Approved" value={analytics?.roadwork?.approved ?? 0} accent="emerald" />
            <StatCard label="Applications Accepted" value={analytics?.applications?.accepted ?? 0} accent="blue" />
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <SimpleBarChart
              title="Daily Attendance Hours (Real DB)"
              valueSuffix="h"
              data={(analytics?.attendance?.byDay || []).map((d: any) => ({ label: d.day, value: Number(d.hours || 0) }))}
            />
            <SimpleBarChart
              title="Active Staff by Division"
              data={(analytics?.divisions || []).map((d: any) => ({ label: d.division || 'Unassigned', value: Number(d.count || 0) }))}
            />
          </div>
        </div>
      )}
    </div>
  );
}
