import React, { useEffect, useState } from 'react';
import {
  Award, Calendar, CheckCircle2, Clock, Construction, FileWarning,
  GraduationCap, Link2, Pause, Play, Shield, Square, UserCheck
} from 'lucide-react';
import { api, type AuthState, formatDateOnly, formatDateTime } from '../lib/api';
import { AlertBanner, LoadingBlock, SimpleBarChart, StatCard, StatusBadge, PageIntro, GuidancePanel } from '../components/UI';

export type EmployeeTab =
  | 'dashboard'
  | 'profile'
  | 'attendance'
  | 'assignments'
  | 'training'
  | 'loa'
  | 'roadwork'
  | 'complaints';

interface EmployeePortalProps {
  tab: EmployeeTab;
  auth: AuthState;
  onRefreshAuth: () => void;
  refreshSignal: number;
}

export function EmployeePortal({ tab, auth, onRefreshAuth, refreshSignal }: EmployeePortalProps) {
  const [dutyState, setDutyState] = useState<any>(null);
  const [profileData, setProfileData] = useState<any>(null);
  const [attendanceData, setAttendanceData] = useState<any>(null);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [trainingData, setTrainingData] = useState<any>(null);
  const [loas, setLoas] = useState<any[]>([]);
  const [roadworks, setRoadworks] = useState<any[]>([]);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Forms
  const [shiftType, setShiftType] = useState('On Duty');
  const [editProfile, setEditProfile] = useState({ display_name: auth.employee?.display_name || '', roblox_username: auth.employee?.roblox_username || '' });
  const [linkCode, setLinkCode] = useState('');
  const [credForm, setCredForm] = useState({ username: auth.user?.username || '', password: '' });
  const [loaForm, setLoaForm] = useState({ reason: '', startDate: '', expectedReturn: '', additionalInfo: '' });
  const [rwForm, setRwForm] = useState({ location: '', roadAffected: '', workType: 'Lane Restriction', description: '', proposedStart: '', proposedEnd: '', equipmentRequired: '', safetyInfo: '' });
  const [cmpForm, setCmpForm] = useState({ category: 'Employee Misconduct', subject: '', description: '' });

  async function loadTab() {
    if (!auth.employee) return;
    setLoading(true);
    try {
      const [st] = await Promise.all([
        api.get('/api/attendance/status').then(r => r.data).catch(() => null)
      ]);
      setDutyState(st);

      if (tab === 'dashboard' || tab === 'profile') {
        const p = await api.get('/api/employees/me').then(r => r.data);
        setProfileData(p);
        setEditProfile({ display_name: p.employee.display_name || '', roblox_username: p.employee.roblox_username || '' });
      }
      if (tab === 'dashboard' || tab === 'attendance') {
        const a = await api.get('/api/attendance/my').then(r => r.data);
        setAttendanceData(a);
      }
      if (tab === 'dashboard' || tab === 'assignments') {
        const [asns, sch] = await Promise.all([
          api.get('/api/operations/assignments/my').then(r => r.data),
          api.get('/api/operations/schedules').then(r => r.data)
        ]);
        setAssignments(asns);
        setSchedules(sch);
      }
      if (tab === 'dashboard' || tab === 'training') {
        const tr = await api.get('/api/fto/my').then(r => r.data);
        setTrainingData(tr);
      }
      if (tab === 'loa') {
        setLoas(await api.get('/api/loa/my').then(r => r.data));
      }
      if (tab === 'roadwork') {
        setRoadworks(await api.get('/api/roadwork/my').then(r => r.data));
      }
      if (tab === 'complaints') {
        setComplaints(await api.get('/api/complaints/my').then(r => r.data));
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to load portal data' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadTab(); }, [tab, refreshSignal, auth.employee?.id]);

  if (!auth.employee) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-3">
        <UserCheck size={36} className="mx-auto text-orange-600" />
        <h2 className="text-xl font-bold">No Employee Profile Linked Yet</h2>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          Your user account is authenticated, but you do not have an active Lakeview DOT Employee profile linked to your Discord ID yet. Submit a recruitment application or contact Department Management.
        </p>
      </div>
    );
  }

  const emp = auth.employee;

  async function handleDutyAction(action: 'clock-in' | 'pause' | 'resume' | 'clock-out') {
    setMsg(null);
    try {
      await api.post(`/api/attendance/${action}`, action === 'clock-in' ? { shiftType } : {});
      setMsg({ type: 'success', text: `Duty status updated (${action.replace('-', ' ')}).` });
      onRefreshAuth();
      loadTab();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Action failed' });
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.patch('/api/employees/me', editProfile);
      setMsg({ type: 'success', text: 'Permitted profile fields updated.' });
      onRefreshAuth();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Update failed' });
    }
  }

  async function handleLinkDiscord(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/auth/link-discord', { code: linkCode });
      setLinkCode('');
      setMsg({ type: 'success', text: 'Discord account linked successfully!' });
      onRefreshAuth();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to link Discord' });
    }
  }

  async function handleSetCreds(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/auth/set-credentials', credForm);
      setCredForm({ ...credForm, password: '' });
      setMsg({ type: 'success', text: 'Portal login credentials saved.' });
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to save credentials' });
    }
  }

  async function submitLoa(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.post('/api/loa/request', loaForm);
      setLoaForm({ reason: '', startDate: '', expectedReturn: '', additionalInfo: '' });
      setMsg({ type: 'success', text: `LOA Request ${res.data.requestId} submitted.` });
      loadTab();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'LOA submission failed' });
    }
  }

  async function submitRoadwork(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.post('/api/roadwork', rwForm);
      setRwForm({ location: '', roadAffected: '', workType: 'Lane Restriction', description: '', proposedStart: '', proposedEnd: '', equipmentRequired: '', safetyInfo: '' });
      setMsg({ type: 'success', text: `Roadwork Request ${res.data.requestId} submitted for approval.` });
      loadTab();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Roadwork submission failed' });
    }
  }

  async function submitComplaint(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.post('/api/complaints', { ...cmpForm, name: emp.display_name, complainantDiscordId: auth.user?.discord_id });
      setCmpForm({ category: 'Employee Misconduct', subject: '', description: '' });
      setMsg({ type: 'success', text: `Complaint ${res.data.complaintId} (Case ${res.data.caseId}) submitted to OOS.` });
      loadTab();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.error || 'Failed to submit complaint' });
    }
  }

  async function updateAssignmentStatus(assignmentId: string, status: string) {
    try {
      await api.patch(`/api/operations/assignments/${assignmentId}`, { status });
      loadTab();
    } catch {}
  }

  const activeSession = dutyState?.activeSession;

  return (
    <div className="space-y-6">
      {msg && <AlertBanner type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

      {/* ==================== EMPLOYEE DASHBOARD ==================== */}
      {tab === 'dashboard' && (
        <div className="space-y-6">
          <PageIntro
            title="Employee Dashboard"
            subtitle="Personal Workspace"
            who="All active employees"
            what="Your personal dashboard showing duty status, timeclock, hours, assignments, and quick access to all employee features."
            next="Use the dashboard to clock in/out, view your hours, check assignments, and access your profile, training, LOA, roadwork, and complaints."
          />
          <GuidancePanel
            title="Dashboard Guide"
            sections={[
              {
                heading: 'Employee ID Card',
                items: [
                  { label: 'Employee ID', description: 'Your unique employee identifier.' },
                  { label: 'Callsign', description: 'Your assigned radio callsign (if any).' },
                  { label: 'Discord', description: 'Linked Discord account or "Not Linked".' },
                  { label: 'Training', description: 'Current training status (Not Started, In Progress, Completed).' },
                ]
              },
              {
                heading: 'Duty Status & Timeclock',
                items: [
                  { label: 'Clock In', description: 'Start your shift. Select a shift type before clocking in.' },
                  { label: 'Pause / Resume', description: 'Pause your session for breaks and resume when ready.' },
                  { label: 'Clock Out', description: 'End your shift.' },
                  { label: 'Hours', description: 'Total, weekly, and monthly hours worked.' },
                ]
              },
              {
                heading: 'Quick Access',
                items: [
                  { label: 'Profile', description: 'View and edit your personal information.' },
                  { label: 'Attendance', description: 'View your attendance history and session logs.' },
                  { label: 'Assignments', description: 'View your assigned tasks and schedules.' },
                  { label: 'Training', description: 'View your training records and certifications.' },
                  { label: 'LOA', description: 'Request or view Leave of Absence.' },
                  { label: 'Roadwork', description: 'Submit or view roadwork requests.' },
                  { label: 'Complaints', description: 'File or track complaints.' },
                ]
              }
            ]}
            open={false}
          />
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Employee ID Card */}
            <div className="lg:col-span-4 bg-slate-900 text-white rounded-lg p-6 border-t-4 border-orange-500 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-orange-600 flex items-center justify-center font-black text-xl">
                  {emp.display_name?.[0]?.toUpperCase() || 'D'}
                </div>
                <div>
                  <h2 className="font-bold text-lg">{emp.display_name}</h2>
                  <p className="text-xs font-semibold text-orange-400">{emp.rank} • {emp.division}</p>
                </div>
              </div>
              <div className="space-y-2 text-xs border-t border-slate-800 pt-3">
                <div className="flex justify-between"><span className="text-slate-400">Employee ID</span><span className="font-mono font-bold">{emp.employee_id}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Callsign</span><span className="font-mono">{emp.callsign || 'Unassigned'}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Discord</span><span>{emp.discord_username || 'Not Linked'}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Employment</span><StatusBadge status={emp.status} /></div>
                <div className="flex justify-between"><span className="text-slate-400">Training</span><span>{emp.training_status}</span></div>
              </div>
            </div>

            {/* Live Duty Clock-In Widget */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col justify-between gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-base flex items-center gap-2">
                    <Clock size={18} className="text-orange-600" /> Duty Status & Timeclock
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">Synchronized live with Discord On-Duty roles and department logs.</p>
                </div>
                <StatusBadge status={activeSession ? (activeSession.status === 'paused' ? 'Paused' : 'On Duty') : 'Off Duty'} />
              </div>

              {activeSession ? (
                <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-emerald-800 dark:text-emerald-300">Active Session: <span className="font-mono">{activeSession.session_id}</span> ({activeSession.shift_type})</p>
                    <p className="text-emerald-700 dark:text-emerald-400">Started: {formatDateTime(activeSession.clock_in)} • Source: {activeSession.source}</p>
                  </div>
                  <div className="flex gap-2">
                    {activeSession.status === 'paused' ? (
                      <button onClick={() => handleDutyAction('resume')} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded flex items-center gap-1.5"><Play size={14} /> Resume</button>
                    ) : (
                      <button onClick={() => handleDutyAction('pause')} className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded flex items-center gap-1.5"><Pause size={14} /> Pause</button>
                    )}
                    <button onClick={() => handleDutyAction('clock-out')} className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded flex items-center gap-1.5"><Square size={14} /> Clock Out</button>
                  </div>
                </div>
              ) : (
                <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3">
                  {dutyState?.eligibility && !dutyState.eligibility.eligible ? (
                    <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">⛔ {dutyState.eligibility.reason}</p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <select value={shiftType} onChange={e => setShiftType(e.target.value)} className="px-3 py-2 text-xs font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                        <option>On Duty</option>
                        <option>HOD</option>
                        <option>COD</option>
                        <option>FTO</option>
                        <option>Supervisory Shift</option>
                      </select>
                      <button onClick={() => handleDutyAction('clock-in')} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded flex items-center gap-1.5">
                        <Play size={14} /> Clock In Now
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <StatCard label="Total Hours" value={`${(emp.total_hours || 0).toFixed(1)}h`} accent="orange" />
                <StatCard label="Weekly Hours" value={`${(emp.weekly_hours || 0).toFixed(1)}h`} accent="emerald" />
                <StatCard label="Monthly Hours" value={`${(emp.monthly_hours || 0).toFixed(1)}h`} accent="blue" />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
              <h3 className="font-bold text-sm uppercase tracking-wider text-slate-500 mb-3">Active Assignments</h3>
              {assignments.length === 0 ? (
                <p className="text-xs text-slate-400">No active assignments.</p>
              ) : (
                <div className="space-y-2">
                  {assignments.slice(0, 5).map(a => (
                    <div key={a.assignment_id} className="p-3 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-bold">{a.title}</p>
                        <p className="text-slate-500">{a.location || 'Citywide'} • {a.priority}</p>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
              <h3 className="font-bold text-sm uppercase tracking-wider text-slate-500 mb-3">Certifications & Training</h3>
              <p className="text-xs mb-2">Training Status: <strong>{emp.training_status}</strong></p>
              <div className="flex flex-wrap gap-2">
                {(trainingData?.certifications || []).length === 0 ? (
                  <span className="text-xs text-slate-400">No certifications earned yet.</span>
                ) : trainingData.certifications.map((c: any) => (
                  <span key={c.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800 text-xs font-semibold">
                    <Award size={13} /> {c.certification_name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MY PROFILE ==================== */}
      {tab === 'profile' && (
        loading ? <LoadingBlock /> : (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <h3 className="font-bold text-base">Personal Details (Permitted Fields)</h3>
                <form onSubmit={handleSaveProfile} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Display Name</label>
                    <input value={editProfile.display_name} onChange={e => setEditProfile({ ...editProfile, display_name: e.target.value })} className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Roblox Username</label>
                    <input value={editProfile.roblox_username} onChange={e => setEditProfile({ ...editProfile, roblox_username: e.target.value })} className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  </div>
                  <button type="submit" className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded">Save Permitted Info</button>
                </form>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <h3 className="font-bold text-base flex items-center gap-2"><Link2 size={16} /> Discord Link & Portal Credentials</h3>
                <p className="text-xs text-slate-500">Current Discord: <strong>{auth.user?.discord_username || 'Not Linked'}</strong> {auth.user?.discord_id ? `(${auth.user.discord_id})` : ''}</p>
                <form onSubmit={handleLinkDiscord} className="flex gap-2">
                  <input required value={linkCode} onChange={e => setLinkCode(e.target.value.toUpperCase())} placeholder="Code from /login in Discord" className="flex-1 px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <button type="submit" className="px-3 py-1.5 bg-indigo-600 text-white text-xs font-bold rounded">Link</button>
                </form>
                <form onSubmit={handleSetCreds} className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                  <p className="text-xs font-bold uppercase text-slate-500">Update Username & Password</p>
                  <input required value={credForm.username} onChange={e => setCredForm({ ...credForm, username: e.target.value })} placeholder="Username" className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <input required minLength={8} type="password" value={credForm.password} onChange={e => setCredForm({ ...credForm, password: e.target.value })} placeholder="New Password (8+ chars)" className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                  <button type="submit" className="px-3 py-1.5 bg-slate-900 text-white text-xs font-bold rounded">Save Password</button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h3 className="font-bold text-base">Rank & Promotion History</h3>
                {(profileData?.promotions || []).length === 0 ? <p className="text-xs text-slate-400">No rank changes recorded.</p> : (
                  <div className="space-y-2 text-xs">
                    {profileData.promotions.map((p: any) => (
                      <div key={p.id} className="flex justify-between p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <span><strong>{p.old_rank || 'Initial'}</strong> → <strong>{p.new_rank}</strong> {p.reason ? `(${p.reason})` : ''}</span>
                        <span className="text-slate-500">{formatDateOnly(p.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h3 className="font-bold text-base">Finalized Disciplinary Record</h3>
                {(profileData?.disciplinary || []).length === 0 ? <p className="text-xs text-slate-400">Clean record — no finalized disciplinary actions.</p> : (
                  <div className="space-y-2 text-xs">
                    {profileData.disciplinary.map((d: any) => (
                      <div key={d.action_id} className="p-3 rounded border border-rose-200 dark:border-rose-900 bg-rose-50/40 dark:bg-rose-950/20">
                        <div className="flex justify-between font-bold"><span>{d.action_type} ({d.action_id})</span><span>{formatDateOnly(d.finalized_at)}</span></div>
                        <p className="text-slate-600 dark:text-slate-300 mt-1">{d.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      )}

      {/* ==================== MY HOURS & ATTENDANCE ==================== */}
      {tab === 'attendance' && (
        loading ? <LoadingBlock /> : (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-4">
              <StatCard label="Total Hours" value={`${attendanceData?.summary?.total_hours || 0}h`} icon={Clock} accent="orange" />
              <StatCard label="Weekly Hours" value={`${attendanceData?.summary?.weekly_hours || 0}h`} icon={CheckCircle2} accent="emerald" />
              <StatCard label="Monthly Hours" value={`${attendanceData?.summary?.monthly_hours || 0}h`} icon={Calendar} accent="blue" />
            </div>

            <SimpleBarChart
              title="Recent Shift Durations (Minutes)"
              valueSuffix="m"
              data={(attendanceData?.sessions || []).slice(0, 10).reverse().map((s: any) => ({
                label: formatDateOnly(s.clock_in),
                value: Number(s.duration_minutes || 0)
              }))}
            />

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 font-bold text-sm">Immutable Attendance History</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase">
                    <tr><th className="p-3">Session</th><th className="p-3">Type</th><th className="p-3">Clock In</th><th className="p-3">Clock Out</th><th className="p-3">Duration</th><th className="p-3">Source</th><th className="p-3">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(attendanceData?.sessions || []).map((s: any) => (
                      <tr key={s.id}>
                        <td className="p-3 font-mono">{s.session_id || s.id}</td>
                        <td className="p-3">{s.shift_type}</td>
                        <td className="p-3">{formatDateTime(s.clock_in)}</td>
                        <td className="p-3">{formatDateTime(s.clock_out)}</td>
                        <td className="p-3 font-semibold">{s.duration_minutes || 0}m</td>
                        <td className="p-3 uppercase">{s.source}</td>
                        <td className="p-3"><StatusBadge status={s.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      )}

      {/* ==================== ASSIGNMENTS & SCHEDULE ==================== */}
      {tab === 'assignments' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="font-bold text-base">My Assignments</h3>
            {assignments.length === 0 ? <p className="text-xs text-slate-400">No assignments yet.</p> : assignments.map(a => (
              <div key={a.assignment_id} className="p-3.5 rounded border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm">{a.title}</span>
                  <StatusBadge status={a.status} />
                </div>
                <p className="text-slate-600 dark:text-slate-300">{a.description}</p>
                <p className="text-slate-500">Location: {a.location || 'N/A'} • Priority: {a.priority} • Supervisor: {a.supervisor_name || 'Management'}</p>
                {a.status !== 'Completed' && a.status !== 'Cancelled' && (
                  <div className="flex gap-2 pt-1">
                    {a.status === 'Assigned' && <button onClick={() => updateAssignmentStatus(a.assignment_id, 'In Progress')} className="px-2.5 py-1 bg-amber-600 text-white rounded font-semibold">Start</button>}
                    <button onClick={() => updateAssignmentStatus(a.assignment_id, 'Completed')} className="px-2.5 py-1 bg-emerald-600 text-white rounded font-semibold">Mark Completed</button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="font-bold text-base">Department Schedule</h3>
            {schedules.length === 0 ? <p className="text-xs text-slate-400">No upcoming scheduled events.</p> : schedules.map(s => (
              <div key={s.schedule_id} className="p-3 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                <div className="flex justify-between"><span className="font-bold">{s.title}</span><StatusBadge status={s.event_type} /></div>
                <p className="text-slate-500">{s.start_time} {s.location ? `• ${s.location}` : ''}</p>
                {s.description && <p className="text-slate-600 dark:text-slate-300">{s.description}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== TRAINING & CERTIFICATIONS ==================== */}
      {tab === 'training' && (
        <div className="space-y-6">
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="font-bold text-base flex items-center gap-2"><GraduationCap size={18} /> Training Progress</h3>
              {(trainingData?.records || []).length === 0 ? <p className="text-xs text-slate-400">No training records.</p> : trainingData.records.map((r: any) => (
                <div key={r.record_id} className="p-3 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between font-bold"><span>{r.record_id} — {r.stage}</span><StatusBadge status={r.status} /></div>
                  <p>Assigned FTO: {r.fto_name || 'Unassigned'} • Decision: <strong>{r.pass_fail}</strong></p>
                  {r.notes && <p className="text-slate-500">{r.notes}</p>}
                </div>
              ))}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="font-bold text-base flex items-center gap-2"><Award size={18} /> Earned Certifications</h3>
              {(trainingData?.certifications || []).length === 0 ? <p className="text-xs text-slate-400">No certifications awarded yet.</p> : trainingData.certifications.map((c: any) => (
                <div key={c.id} className="p-3 rounded border border-slate-200 dark:border-slate-800 text-xs flex justify-between items-center">
                  <div>
                    <p className="font-bold">{c.certification_name}</p>
                    <p className="text-slate-500">Issued by {c.issued_by_name || 'FTO'} on {formatDateOnly(c.issued_at)}</p>
                  </div>
                  <StatusBadge status={c.status || 'Active'} />
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="font-bold text-base">Evaluated Training Sessions</h3>
            {(trainingData?.sessions || []).length === 0 ? <p className="text-xs text-slate-400">No sessions logged yet.</p> : (
              <div className="space-y-2 text-xs">
                {trainingData.sessions.map((s: any) => (
                  <div key={s.session_id} className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex justify-between items-center">
                    <div>
                      <p className="font-bold">{s.topic} ({s.duration_minutes}m)</p>
                      <p className="text-slate-500">Instructor: {s.instructor_name || 'FTO'} • Date: {s.session_date} {s.evaluation_notes ? `• ${s.evaluation_notes}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {s.score !== null && <span className="font-mono font-bold">{s.score}%</span>}
                      <StatusBadge status={s.result} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== LOA ==================== */}
      {tab === 'loa' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="font-bold text-base">Submit Leave of Absence</h3>
            <form onSubmit={submitLoa} className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Reason *</label>
                <input required value={loaForm.reason} onChange={e => setLoaForm({ ...loaForm, reason: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Start Date *</label>
                  <input required type="date" value={loaForm.startDate} onChange={e => setLoaForm({ ...loaForm, startDate: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Return Date *</label>
                  <input required type="date" value={loaForm.expectedReturn} onChange={e => setLoaForm({ ...loaForm, expectedReturn: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Additional Info</label>
                <textarea rows={2} value={loaForm.additionalInfo} onChange={e => setLoaForm({ ...loaForm, additionalInfo: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <button type="submit" className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded">Submit LOA Request</button>
            </form>
          </div>
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="font-bold text-base">LOA History</h3>
            {loas.length === 0 ? <p className="text-xs text-slate-400">No LOA requests found.</p> : loas.map(l => (
              <div key={l.request_id} className="p-3 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                <div className="flex justify-between font-bold"><span>{l.request_id} — {l.reason}</span><StatusBadge status={l.status} /></div>
                <p className="text-slate-500">{l.start_date} → {l.expected_return} {l.reviewer_name ? `• Reviewed by ${l.reviewer_name}` : ''}</p>
                {l.review_notes && <p className="text-slate-600 dark:text-slate-300">Notes: {l.review_notes}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== MY ROADWORK ==================== */}
      {tab === 'roadwork' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="font-bold text-base flex items-center gap-2"><Construction size={17} /> Submit Roadwork Request</h3>
            <form onSubmit={submitRoadwork} className="space-y-3 text-sm">
              <input required placeholder="Location / Intersection *" value={rwForm.location} onChange={e => setRwForm({ ...rwForm, location: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <input placeholder="Road / Highway Affected" value={rwForm.roadAffected} onChange={e => setRwForm({ ...rwForm, roadAffected: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <select value={rwForm.workType} onChange={e => setRwForm({ ...rwForm, workType: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option>Lane Restriction</option><option>Road Closure</option><option>Bridge / Utility Repair</option><option>Emergency Hazard</option><option>Paving & Resurfacing</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Proposed Start" value={rwForm.proposedStart} onChange={e => setRwForm({ ...rwForm, proposedStart: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input placeholder="Proposed End" value={rwForm.proposedEnd} onChange={e => setRwForm({ ...rwForm, proposedEnd: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <input placeholder="Equipment Required" value={rwForm.equipmentRequired} onChange={e => setRwForm({ ...rwForm, equipmentRequired: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <textarea required rows={3} placeholder="Description & Safety Information *" value={rwForm.description} onChange={e => setRwForm({ ...rwForm, description: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded">Submit for Approval</button>
            </form>
          </div>
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="font-bold text-base">My Roadwork Requests</h3>
            {roadworks.length === 0 ? <p className="text-xs text-slate-400">No roadwork requests submitted.</p> : roadworks.map(r => (
              <div key={r.request_id} className="p-3 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                <div className="flex justify-between font-bold"><span>{r.request_id} — {r.location}</span><StatusBadge status={r.status} /></div>
                <p>{r.work_type} • {r.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== COMPLAINTS ==================== */}
      {tab === 'complaints' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="font-bold text-base flex items-center gap-2"><Shield size={17} /> Submit OOS Complaint</h3>
            <form onSubmit={submitComplaint} className="space-y-3 text-sm">
              <select value={cmpForm.category} onChange={e => setCmpForm({ ...cmpForm, category: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option>Employee Misconduct</option><option>Abuse of Authority</option><option>Unprofessional Conduct</option><option>Policy Violation</option><option>Operational Issue</option><option>Other</option>
              </select>
              <input required placeholder="Subject Employee / Topic *" value={cmpForm.subject} onChange={e => setCmpForm({ ...cmpForm, subject: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <textarea required rows={4} placeholder="Detailed Description *" value={cmpForm.description} onChange={e => setCmpForm({ ...cmpForm, description: e.target.value })} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <button type="submit" className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded">Submit to OOS</button>
            </form>
          </div>
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="font-bold text-base flex items-center gap-2"><FileWarning size={17} /> Submitted Complaints</h3>
            {complaints.length === 0 ? <p className="text-xs text-slate-400">You have not submitted any complaints.</p> : complaints.map(c => (
              <div key={c.complaint_id} className="p-3 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                <div className="flex justify-between font-bold"><span>{c.complaint_id} (Case: {c.case_id})</span><StatusBadge status={c.case_status || c.status} /></div>
                <p>{c.category} — Regarding: {c.subject_name}</p>
                {c.outcome && <p className="text-slate-500">Outcome: {c.outcome}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
