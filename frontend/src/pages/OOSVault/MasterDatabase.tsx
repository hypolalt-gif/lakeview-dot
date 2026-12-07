import { useEffect, useState } from 'react';
import { Clock, Eye, FolderOpen, History, Lock, Shield, ShieldAlert, ShieldCheck, Users, Search, UserPlus } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, ConfirmDialog, LoadingBlock, Modal, StatCard, StatusBadge } from '../../components/UI';

type PersonnelMember = {
  id: number;
  employee_id: string;
  display_name: string;
  discord_id?: string | null;
  rank: string;
  oos_role?: string | null;
  status: string;
  division: string;
  training_status?: string | null;
  is_oos: number;
  is_fto: number;
  is_management: number;
  is_executive: number;
  is_deputy: number;
  is_director: number;
};

type PermissionOverview = {
  id: number;
  employee_id: string;
  display_name: string;
  rank: string;
  oos_role?: string | null;
  status: string;
  division: string;
  is_oos: number;
  is_fto: number;
  is_management: number;
  is_executive: number;
  is_deputy: number;
  is_director: number;
  permissions: {
    isOOS: boolean;
    isOOSLead: boolean;
    canReviewOOS: boolean;
    canLeadOOS: boolean;
    isExecutive: boolean;
    isManagement: boolean;
    isFTO: boolean;
  };
};

type AuditLog = {
  id: number;
  event_id: string;
  action_type: string;
  actor_id?: number | null;
  actor_discord_id?: string | null;
  actor_name: string;
  target_employee_id?: number | null;
  target_discord_id?: string | null;
  previous_value?: string | null;
  new_value?: string | null;
  reason?: string | null;
  source?: string;
  created_at: string;
};

type AccessMatrixRow = {
  id: number;
  employee_id: string;
  display_name: string;
  oos_role?: string | null;
  status: string;
  sections: Record<string, boolean>;
};

const PERMISSION_CATEGORIES = [
  { key: 'isOOS', label: 'OOS Member Access', desc: 'Can access OOS systems' },
  { key: 'isOOSLead', label: 'OOS Lead Agent', desc: 'Lead Agent / Department Oversight' },
  { key: 'canReviewOOS', label: 'OOS Review', desc: 'Can review cases and disciplinary actions' },
  { key: 'canLeadOOS', label: 'OOS Lead Approval', desc: 'Can approve severe disciplinary actions' },
  { key: 'isExecutive', label: 'Executive Board', desc: 'Full department access' },
  { key: 'isManagement', label: 'Management', desc: 'Department management' },
  { key: 'isFTO', label: 'Field Training', desc: 'Field Training Officer access' },
];

const MASTER_DB_SECTIONS = [
  { key: 'vault_dashboard', label: 'Vault Dashboard' },
  { key: 'investigations', label: 'Investigations' },
  { key: 'evidence_vault', label: 'Evidence Vault' },
  { key: 'reports', label: 'Reports' },
  { key: 'disciplinary', label: 'Disciplinary Reviews' },
  { key: 'directory', label: 'Personnel Directory' },
  { key: 'training', label: 'Training Academy' },
  { key: 'audit_logs', label: 'Audit Logs' },
  { key: 'settings', label: 'Settings' },
  { key: 'master_database', label: 'Master Database' },
];

export function OOSMasterDatabase({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const p = auth?.permissions;
  const canManage = Boolean(p?.isOOSLead || p?.isExecutive);

  const [activeSection, setActiveSection] = useState<'personnel' | 'permissions' | 'membership' | 'access-control' | 'account-status' | 'audit-history' | 'dashboard'>('dashboard');

  const [personnel, setPersonnel] = useState<PersonnelMember[]>([]);
  const [permissionOverview, setPermissionOverview] = useState<PermissionOverview[]>([]);
  const [membership, setMembership] = useState<any>(null);
  const [accessMatrix, setAccessMatrix] = useState<{ sections: any[]; accessMatrix: AccessMatrixRow[] } | null>(null);
  const [accountStatuses, setAccountStatuses] = useState<any>(null);
  const [auditHistory, setAuditHistory] = useState<AuditLog[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Personnel search/filter
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterRole, setFilterRole] = useState('');

  // Membership add/remove
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [removeConfirmId, setRemoveConfirmId] = useState<string | null>(null);
  const [addForm, setAddForm] = useState({ employeeId: '', oosRole: 'Trainee Agent' });
  const [allEmployees, setAllEmployees] = useState<Array<{ id: number; employee_id: string; display_name: string }>>([]);

  // Member edit
  const [editMemberId, setEditMemberId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({ oos_role: '', rank: '', status: '' });
  const [editReason, setEditReason] = useState('');

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const [pRes, permRes, memRes, accessRes, statusRes, auditRes] = await Promise.all([
        api.get('/api/oos/master-database/personnel'),
        api.get('/api/oos/master-database/permissions'),
        api.get('/api/oos/master-database/membership'),
        api.get('/api/oos/master-database/access-control'),
        api.get('/api/oos/master-database/account-status'),
        api.get('/api/oos/master-database/audit-history'),
      ]);
      setPersonnel(pRes.data.personnel || []);
      setPermissionOverview(permRes.data.permissions || []);
      setMembership(memRes.data || null);
      setAccessMatrix(accessRes.data || null);
      setAccountStatuses(statusRes.data || null);
      setAuditHistory(auditRes.data.audit || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load Master Database.');
      onMsg({ type: 'error', text: 'Failed to load Master Database.' });
    } finally {
      setLoading(false);
    }
  }

  async function loadEmployees() {
    try {
      const eRes = await api.get('/api/employees');
      setAllEmployees(eRes.data || []);
    } catch {}
  }

  useEffect(() => {
    loadDashboard();
    loadEmployees();
  }, [refreshSignal]);

  const filteredPersonnel = personnel.filter((m) => {
    const matchesSearch = m.display_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.employee_id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (m.discord_id && m.discord_id.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesStatus = filterStatus ? m.status === filterStatus : true;
    const matchesRole = filterRole ? m.oos_role === filterRole : true;
    return matchesSearch && matchesStatus && matchesRole;
  });

  const uniqueStatuses = Array.from(new Set(personnel.map(m => m.status))).sort();
  const uniqueRoles = Array.from(new Set(personnel.map(m => m.oos_role).filter((r): r is string => Boolean(r)))).sort();

  async function addMember() {
    setError(null);
    try {
      await api.post('/api/oos/master-database/members', { employee_id: addForm.employeeId, oos_role: addForm.oosRole });
      onMsg({ type: 'success', text: 'Member added to OOS Master Database.' });
      setAddMemberOpen(false);
      setAddForm({ employeeId: '', oosRole: 'Trainee Agent' });
      await loadDashboard();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to add member.');
    }
  }

  async function removeMember() {
    if (!removeConfirmId) return;
    try {
      await api.delete(`/api/oos/master-database/members/${removeConfirmId}`);
      onMsg({ type: 'success', text: 'Member removed from OOS Master Database.' });
      setRemoveConfirmId(null);
      await loadDashboard();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to remove member.');
      setRemoveConfirmId(null);
    }
  }

  async function updateMember() {
    setError(null);
    try {
      await api.patch(`/api/oos/master-database/members/${editMemberId}`, {
        oos_role: editForm.oos_role || undefined,
        rank: editForm.rank || undefined,
        status: editForm.status || undefined,
        reason: editReason || undefined,
      });
      onMsg({ type: 'success', text: 'Member record updated.' });
      setEditMemberId(null);
      setEditForm({ oos_role: '', rank: '', status: '' });
      setEditReason('');
      await loadDashboard();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to update member.');
    }
  }

  const sectionIcon: Record<string, any> = {
    personnel: Users,
    permissions: ShieldCheck,
    'membership': FolderOpen,
    'access-control': Lock,
    'account-status': ShieldAlert,
    'audit-history': History,
    dashboard: Shield,
  };

  const SectionIcon = sectionIcon[activeSection] || Shield;

  if (loading) return <LoadingBlock label="Loading OOS Master Database…" />;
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
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2"><Shield size={20} className="text-purple-400" /> OOS Master Database</h2>
          <p className="text-xs text-slate-500 mt-1">Centralized personnel, permissions, and access control for Lead Agents and Executive Board.</p>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      {/* Section Navigation */}
      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-sm text-white uppercase tracking-tighter flex items-center gap-2">
            <SectionIcon size={14} className="text-purple-400" />
            {activeSection.replace(/-/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase())}
          </h3>
          <div className="flex gap-1">
            {Object.entries(sectionIcon).map(([key, Icon]) => (
              <button
                key={key}
                onClick={() => setActiveSection(key as any)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-all ${activeSection === key
                  ? 'bg-purple-600/20 border border-purple-500/40 text-purple-300 shadow-[0_0_10px_rgba(128,0,128,0.15)]'
                  : 'border border-purple-500/10 text-slate-500 hover:text-purple-400 hover:bg-purple-500/5'}`}
              >
                <Icon size={13} />
              </button>
            ))}
          </div>
        </div>

        {/* A. Personnel Database */}
        {activeSection === 'personnel' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <StatCard label="Total Personnel" value={personnel.length} icon={Users} accent="slate" />
              <StatCard label="Active" value={personnel.filter(m => m.status === 'Active').length} icon={ShieldCheck} accent="emerald" />
              <StatCard label="Lead Agents" value={personnel.filter(m => ['Lead Agent', 'Department Oversight'].includes(m.oos_role || '')).length} icon={ShieldAlert} accent="blue" />
              <StatCard label="Trainees" value={personnel.filter(m => m.oos_role === 'Trainee Agent').length} icon={Clock} accent="rose" />
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <div className="flex flex-wrap gap-2 mb-4">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-2.5 text-slate-500" />
                  <input
                    type="text"
                    placeholder="Search by name, employee ID, or Discord ID…"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full md:w-72 p-2.5 pl-9 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50"
                  />
                </div>
                <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
                  <option value="">All Status</option>
                  {uniqueStatuses.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                <select value={filterRole} onChange={(e) => setFilterRole(e.target.value)} className="p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
                  <option value="">All OOS Roles</option>
                  {uniqueRoles.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                <button onClick={() => { setSearchTerm(''); setFilterStatus(''); setFilterRole(''); }} className="px-3 py-2.5 rounded-lg border border-purple-500/10 text-purple-400 hover:bg-purple-500/5 transition-colors">Reset</button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                      <th className="p-3">Investigator</th>
                      <th className="p-3 font-mono">Employee ID</th>
                      <th className="p-3 font-mono">Discord ID</th>
                      <th className="p-3">OOS Rank</th>
                      <th className="p-3">Department Rank</th>
                      <th className="p-3">Division</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Training</th>
                      {canManage && <th className="p-3">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPersonnel.length === 0 ? (
                      <tr><td colSpan={canManage ? 9 : 8} className="p-6 text-center text-slate-500 text-xs">No matching personnel found.</td></tr>
                    ) : (
                      filteredPersonnel.map((m) => (
                        <tr key={String(m.id)} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                          <td className="p-3 text-slate-300">{m.display_name}</td>
                          <td className="p-3 font-mono text-slate-400">{m.employee_id}</td>
                          <td className="p-3 font-mono text-slate-500">{m.discord_id || '—'}</td>
                          <td className="p-3 text-purple-300 text-xs">{m.oos_role || 'Member'}</td>
                          <td className="p-3 text-slate-400">{m.rank || '—'}</td>
                          <td className="p-3 text-slate-400">{m.division}</td>
                          <td className="p-3"><StatusBadge status={m.status} /></td>
                          <td className="p-3 text-slate-500 text-xs">{m.training_status || '—'}</td>
                          {canManage && (
                            <td className="p-3 flex gap-1">
                              <button
                                onClick={() => { setEditMemberId(m.id); setEditForm({ oos_role: m.oos_role || '', rank: m.rank || '', status: m.status || '' }); setEditReason(''); }}
                                className="px-2 py-1 text-xs text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/20"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => { setRemoveConfirmId(m.employee_id); }}
                                className="px-2 py-1 text-xs text-rose-500 hover:bg-rose-500/5 rounded border border-rose-500/20"
                              >
                                Remove
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {canManage && (
                <div className="mt-4">
                  <button
                    onClick={() => { setAddMemberOpen(true); setError(null); }}
                    className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
                  >
                    <UserPlus size={13} /> Add Member
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* B. Permission Manager */}
        {activeSection === 'permissions' && (
          <div className="space-y-4">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-4">Permission Overview by Member</h4>
              <p className="text-[10px] text-slate-500 mb-4">Permissions are computed from OOS role, division membership, and Executive status. Changes require authorized personnel management.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                      <th className="p-3">Member</th>
                      <th className="p-3 font-mono">Employee ID</th>
                      <th className="p-3">OOS Role</th>
                      <th className="p-3">Status</th>
                      {PERMISSION_CATEGORIES.map(cat => <th key={cat.key} className="p-2 text-center">{cat.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {permissionOverview.length === 0 ? (
                      <tr><td colSpan={4 + PERMISSION_CATEGORIES.length} className="p-6 text-center text-slate-500 text-xs">No permission data available.</td></tr>
                    ) : (
                      permissionOverview.map((perm) => (
                        <tr key={String(perm.id)} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                          <td className="p-3 text-slate-300">{perm.display_name}</td>
                          <td className="p-3 font-mono text-slate-400">{perm.employee_id}</td>
                          <td className="p-3 text-purple-300 text-xs">{perm.oos_role || 'Member'}</td>
                          <td className="p-3"><StatusBadge status={perm.status} /></td>
                          {PERMISSION_CATEGORIES.map((cat) => (
                            <td key={cat.key} className="p-2 text-center">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${perm.permissions[cat.key as keyof typeof perm.permissions] ? 'bg-emerald-50/50 text-emerald-400 border-emerald-500/50' : 'bg-slate-800/50 text-slate-500 border-slate-700/50'}`}>
                                {perm.permissions[cat.key as keyof typeof perm.permissions] ? 'Granted' : '—'}
                              </span>
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* C. Rank & Membership Management */}
        {activeSection === 'membership' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {membership && (
                <>
                  <StatCard label="Total Members" value={membership.total || 0} icon={Users} accent="slate" />
                  <StatCard label="By Status: Active" value={membership.byStatus?.Active || 0} icon={ShieldCheck} accent="emerald" />
                  <StatCard label="Lead Agents" value={membership.byRole?.['Lead Agent'] || 0} icon={ShieldAlert} accent="blue" />
                  <StatCard label="Trainees" value={membership.byRole?.['Trainee Agent'] || 0} icon={Clock} accent="rose" />
                </>
              )}
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-4">Membership Roster</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                      <th className="p-3">Member</th>
                      <th className="p-3 font-mono">Employee ID</th>
                      <th className="p-3">OOS Role</th>
                      <th className="p-3">Department Rank</th>
                      <th className="p-3">Division</th>
                      <th className="p-3">Division Role</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Assigned At</th>
                      {canManage && <th className="p-3">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(membership?.members || []).length === 0 ? (
                      <tr><td colSpan={canManage ? 9 : 8} className="p-6 text-center text-slate-500 text-xs">No membership records found.</td></tr>
                    ) : (
                      (membership?.members || []).map((m: any) => (
                        <tr key={String(m.id)} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                          <td className="p-3 text-slate-300">{m.display_name}</td>
                          <td className="p-3 font-mono text-slate-400">{m.employee_id}</td>
                          <td className="p-3 text-purple-300 text-xs">{m.oos_role || 'Member'}</td>
                          <td className="p-3 text-slate-400">{m.rank || '—'}</td>
                          <td className="p-3 text-slate-400">{m.division}</td>
                          <td className="p-3 text-slate-400">{m.role_in_division || '—'}</td>
                          <td className="p-3"><StatusBadge status={m.status} /></td>
                          <td className="p-3 text-slate-500 text-xs font-mono">{m.assigned_at || '—'}</td>
                          {canManage && (
                            <td className="p-3 flex gap-1">
                              <button
                                onClick={() => { setRemoveConfirmId(m.employee_id); }}
                                className="px-2 py-1 text-xs text-rose-500 hover:bg-rose-500/5 rounded border border-rose-500/20"
                              >
                                Remove
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {canManage && (
              <div className="mt-4">
                <button
                  onClick={() => { setAddMemberOpen(true); setError(null); }}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
                >
                  <UserPlus size={13} /> Add OOS Member
                </button>
              </div>
            )}
          </div>
        )}

        {/* D. Access Control */}
        {activeSection === 'access-control' && (
          <div className="space-y-4">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-4">Section Access Matrix</h4>
              <p className="text-[10px] text-slate-500 mb-4">Shows which OOS sections each member can access based on their role and Executive status.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                      <th className="p-3">Member</th>
                      <th className="p-3 font-mono">Employee ID</th>
                      <th className="p-3">OOS Role</th>
                      {MASTER_DB_SECTIONS.map(s => <th key={s.key} className="p-2 text-center text-[9px]">{s.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {(accessMatrix?.accessMatrix || []).length === 0 ? (
                      <tr><td colSpan={3 + MASTER_DB_SECTIONS.length} className="p-6 text-center text-slate-500 text-xs">No access data available.</td></tr>
                    ) : (
                      (accessMatrix?.accessMatrix || []).map((row: AccessMatrixRow) => (
                        <tr key={String(row.id)} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                          <td className="p-3 text-slate-300">{row.display_name}</td>
                          <td className="p-3 font-mono text-slate-400">{row.employee_id}</td>
                          <td className="p-3 text-purple-300 text-xs">{row.oos_role || 'Member'}</td>
                          {MASTER_DB_SECTIONS.map((s) => (
                            <td key={s.key} className="p-2 text-center">
                              <span className={`w-3 h-3 rounded-full ${row.sections[s.key] ? 'bg-emerald-500' : 'bg-slate-700'}`} />
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 text-[10px] text-slate-500">
                <p><span className="w-2 h-2 rounded-full bg-emerald-500 inline-block mr-1"></span> Access granted</p>
                <p><span className="w-2 h-2 rounded-full bg-slate-700 inline-block mr-1"></span> Access denied</p>
              </div>
            </div>
          </div>
        )}

        {/* E. Account Status */}
        {activeSection === 'account-status' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {accountStatuses && (
                <>
                  <StatCard label="Total Tracked" value={accountStatuses.total || 0} icon={Users} accent="slate" />
                  <StatCard label="Active" value={accountStatuses.statusCounts?.Active || 0} icon={ShieldCheck} accent="emerald" />
                  <StatCard label="Leave of Absence" value={accountStatuses.statusCounts?.['Leave of Absence'] || 0} icon={Clock} accent="slate" />
                  <StatCard label="Inactive / Suspended" value={accountStatuses.statusCounts?.Inactive || 0} icon={ShieldAlert} accent="rose" />
                </>
              )}
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-4">Account Status by Member</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                      <th className="p-3">Member</th>
                      <th className="p-3 font-mono">Employee ID</th>
                      <th className="p-3">OOS Role</th>
                      <th className="p-3">Department Rank</th>
                      <th className="p-3">Division</th>
                      <th className="p-3">Account Status</th>
                      <th className="p-3">Training Status</th>
                      <th className="p-3">On Duty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(accountStatuses?.statuses || []).length === 0 ? (
                      <tr><td colSpan={8} className="p-6 text-center text-slate-500 text-xs">No account status data available.</td></tr>
                    ) : (
                      (accountStatuses?.statuses || []).map((m: any) => (
                        <tr key={String(m.id)} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                          <td className="p-3 text-slate-300">{m.display_name}</td>
                          <td className="p-3 font-mono text-slate-400">{m.employee_id}</td>
                          <td className="p-3 text-purple-300 text-xs">{m.oos_role || 'Member'}</td>
                          <td className="p-3 text-slate-400">{m.rank || '—'}</td>
                          <td className="p-3 text-slate-400">{m.division}</td>
                          <td className="p-3"><StatusBadge status={m.status} /></td>
                          <td className="p-3 text-slate-500 text-xs">{m.training_status || '—'}</td>
                          <td className="p-3 text-center"><span className={`w-2 h-2 rounded-full ${m.is_on_duty ? 'bg-emerald-500' : 'bg-slate-700'}`} /></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* F. Audit History */}
        {activeSection === 'audit-history' && (
          <div className="space-y-4">
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-4">Security &amp; Audit History</h4>
              <p className="text-[10px] text-slate-500 mb-4">Records membership changes, rank changes, status changes, and administrative overrides. Audit records are immutable.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                      <th className="p-3">Event Type</th>
                      <th className="p-3">Actor</th>
                      <th className="p-3 font-mono">Target</th>
                      <th className="p-3 font-mono">Previous</th>
                      <th className="p-3 font-mono">New</th>
                      <th className="p-3 text-xs">Reason</th>
                      <th className="p-3">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditHistory.length === 0 ? (
                      <tr><td colSpan={7} className="p-6 text-center text-slate-500 text-xs">No audit history records found.</td></tr>
                    ) : (
                      auditHistory.map((log) => {
                        try {
                          const prev = log.previous_value ? JSON.parse(log.previous_value) : log.previous_value;
                          const next = log.new_value ? JSON.parse(log.new_value) : log.new_value;
                          return (
                            <tr key={log.event_id} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                              <td className="p-3 text-purple-300 text-xs font-mono">{log.action_type}</td>
                              <td className="p-3 text-slate-300 text-xs">{log.actor_name}</td>
                              <td className="p-3 font-mono text-slate-400 text-xs">{log.target_employee_id || '—'}</td>
                              <td className="p-3 text-slate-500 text-xs truncate max-w-[120px]">{String(prev || '—')}</td>
                              <td className="p-3 text-slate-400 text-xs truncate max-w-[120px]">{String(next || '—')}</td>
                              <td className="p-3 text-slate-500 text-xs truncate max-w-[140px]">{log.reason || '—'}</td>
                              <td className="p-3 font-mono text-slate-500 text-xs">{log.created_at}</td>
                            </tr>
                          );
                        } catch {
                          return (
                            <tr key={log.event_id} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                              <td className="p-3 text-purple-300 text-xs font-mono">{log.action_type}</td>
                              <td className="p-3 text-slate-300 text-xs">{log.actor_name}</td>
                              <td className="p-3 font-mono text-slate-400 text-xs">{log.target_employee_id || '—'}</td>
                              <td className="p-3 text-slate-500 text-xs truncate max-w-[120px]">{String(log.previous_value || '—')}</td>
                              <td className="p-3 text-slate-400 text-xs truncate max-w-[120px]">{String(log.new_value || '—')}</td>
                              <td className="p-3 text-slate-500 text-xs truncate max-w-[140px]">{log.reason || '—'}</td>
                              <td className="p-3 font-mono text-slate-500 text-xs">{log.created_at}</td>
                            </tr>
                          );
                        }
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Dashboard */}
        {activeSection === 'dashboard' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <StatCard label="Total Personnel" value={personnel.length} icon={Users} accent="slate" />
              <StatCard label="Active Investigators" value={personnel.filter(m => m.status === 'Active' && m.oos_role !== 'Trainee Agent').length} icon={ShieldCheck} accent="emerald" />
              <StatCard label="Lead Agents & Oversight" value={personnel.filter(m => ['Lead Agent', 'Department Oversight'].includes(m.oos_role || '')).length} icon={ShieldAlert} accent="blue" />
              <StatCard label="Executive OOS" value={personnel.filter(m => m.is_executive === 1).length} icon={Shield} accent="rose" />
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
              <h4 className="font-bold text-sm text-white uppercase tracking-tighter mb-4">Quick Actions</h4>
              <div className="space-y-3">
                {canManage && (
                  <>
                    <button
                      onClick={() => setActiveSection('personnel')}
                      className="w-full flex items-center justify-between px-3.5 py-3 rounded-lg border border-purple-500/10 bg-[#050508]/50 text-left hover:bg-purple-500/5 hover:border-purple-500/20 transition-all text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded border border-purple-500/20 bg-purple-500/5 flex items-center justify-center">
                          <Users size={13} className="text-purple-400" />
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-white">Personnel Database</div>
                          <div className="text-[10px] text-slate-500">View and manage OOS members</div>
                        </div>
                      </div>
                      <Eye size={12} className="text-purple-500/30" />
                    </button>
                    <button
                      onClick={() => setActiveSection('permissions')}
                      className="w-full flex items-center justify-between px-3.5 py-3 rounded-lg border border-purple-500/10 bg-[#050508]/50 text-left hover:bg-purple-500/5 hover:border-purple-500/20 transition-all text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded border border-purple-500/20 bg-purple-500/5 flex items-center justify-center">
                          <ShieldCheck size={13} className="text-purple-400" />
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-white">Permission Manager</div>
                          <div className="text-[10px] text-slate-500">Review member permissions</div>
                        </div>
                      </div>
                      <Eye size={12} className="text-purple-500/30" />
                    </button>
                    <button
                      onClick={() => setActiveSection('audit-history')}
                      className="w-full flex items-center justify-between px-3.5 py-3 rounded-lg border border-purple-500/10 bg-[#050508]/50 text-left hover:bg-purple-500/5 hover:border-purple-500/20 transition-all text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded border border-purple-500/20 bg-purple-500/5 flex items-center justify-center">
                          <History size={13} className="text-purple-400" />
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-white">Audit History</div>
                          <div className="text-[10px] text-slate-500">Review security and change log</div>
                        </div>
                      </div>
                      <Eye size={12} className="text-purple-500/30" />
                    </button>
                  </>
                )}
                {!canManage && (
                  <div className="p-4 text-center text-slate-500 text-xs">
                    Master Database administration requires OOS Lead Agent or Executive Board authorization.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add Member Modal */}
      {canManage && (
        <Modal open={addMemberOpen} title="Add OOS Member" onClose={() => setAddMemberOpen(false)} maxWidth="max-w-md">
          <form onSubmit={(e) => { e.preventDefault(); addMember(); }} className="space-y-4 text-sm">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Employee</p>
              <select required value={addForm.employeeId} onChange={(e) => setAddForm({ ...addForm, employeeId: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option value="">Select an employee…</option>
                {(allEmployees || []).map((e) => (
                  <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>
                ))}
              </select>
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">OOS Rank</p>
              <select value={addForm.oosRole} onChange={(e) => setAddForm({ ...addForm, oosRole: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option>Trainee Agent</option>
                <option>Agent</option>
                <option>Senior Agent</option>
                <option>Supervisory Agent</option>
                <option>Supervisor</option>
                <option>Lead Agent</option>
                <option>Department Oversight</option>
              </select>
            </div>
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
              <p className="text-[10px] text-slate-500 mb-1">Adding a member grants them OOS portal access. Removing a member revokes that access immediately. All changes are audit logged.</p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddMemberOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
              <button type="submit" disabled={!addForm.employeeId} className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)] disabled:opacity-50">Add Member</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Edit Member Modal */}
      {canManage && editMemberId !== null && (
        <Modal open={Boolean(editMemberId)} title="Edit Member Record" onClose={() => setEditMemberId(null)} maxWidth="max-w-md">
          <form onSubmit={(e) => { e.preventDefault(); updateMember(); }} className="space-y-4 text-sm">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">OOS Rank</p>
              <input value={editForm.oos_role} onChange={(e) => setEditForm({ ...editForm, oos_role: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Department Rank</p>
              <input value={editForm.rank} onChange={(e) => setEditForm({ ...editForm, rank: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Account Status</p>
              <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Leave of Absence">Leave of Absence</option>
                <option value="Suspended">Suspended</option>
              </select>
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Reason</p>
              <textarea value={editReason} onChange={(e) => setEditReason(e.target.value)} rows={2} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
              <p className="text-[10px] text-slate-500 mb-1">All changes are recorded in the audit history with actor, previous value, new value, reason, and timestamp.</p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditMemberId(null)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Save Changes</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Remove Confirm Dialog */}
      {canManage && (
        <ConfirmDialog
          open={Boolean(removeConfirmId)}
          title="Remove OOS Member"
          message="Removing this member revokes their OOS portal access immediately and removes them from the OOS Master Database. The change is recorded in the audit history."
          confirmLabel="Remove Member"
          danger
          onConfirm={removeMember}
          onCancel={() => setRemoveConfirmId(null)}
        />
      )}
    </div>
  );
}
