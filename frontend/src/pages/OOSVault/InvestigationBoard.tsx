import { useEffect, useState, useCallback } from 'react';
import { ChevronsUpDown, FolderOpen, Plus, Search, Shield, Users, AlertTriangle } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, LoadingBlock } from '../../components/UI';

const BOARD_COLUMNS: Array<{ key: string; label: string; statuses: string[]; color: string }> = [
  { key: 'new', label: 'New', statuses: ['Submitted'], color: 'slate' },
  { key: 'awaiting_assignment', label: 'Awaiting Assignment', statuses: ['Awaiting Review'], color: 'blue' },
  { key: 'active', label: 'Active', statuses: ['Assigned', 'Under Investigation'], color: 'purple' },
  { key: 'under_review', label: 'Under Review', statuses: ['Awaiting Supervisor Review', 'Awaiting Lead Agent Approval'], color: 'orange' },
  { key: 'pending_closure', label: 'Pending Closure', statuses: [], color: 'rose' },
  { key: 'closed', label: 'Closed', statuses: ['Completed', 'Dismissed'], color: 'emerald' }
];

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
  lead_agent_id?: number | null;
  created_at?: string;
  updated_at?: string;
  complaint_code?: string | null;
  summary?: string | null;
};

type Employee = {
  id: number;
  employee_id: string;
  display_name: string;
  oos_role?: string;
  rank?: string;
};

const PRIORITY_ORDER: Record<string, number> = { Urgent: 0, High: 1, Normal: 2, Low: 3 };

export function OOSInvestigationBoard({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [cases, setCases] = useState<OOSCase[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [investigatorFilter, setInvestigatorFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [draggedCase, setDraggedCase] = useState<OOSCase | null>(null);
  const [, setDropTarget] = useState<string | null>(null);
  const [dragOverlay, setDragOverlay] = useState<{ x: number; y: number; caseId: string } | null>(null);
  const p = auth?.permissions;
  const canCreateCase = Boolean(p?.isOOS || p?.isExecutive);
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);
  const currentUserId = auth?.employee?.id;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, eRes] = await Promise.all([
        api.get('/api/oos/cases'),
        api.get('/api/employees')
      ]);
      setCases(cRes.data || []);
      setEmployees((eRes.data || []).filter((e: any) => {
        const isOOS = Boolean(e.is_oos || e.division === 'OOS');
        return isOOS && e.status === 'Active';
      }));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load investigation board.');
      onMsg({ type: 'error', text: 'Failed to load investigation board.' });
    } finally {
      setLoading(false);
    }
  }, [refreshSignal, onMsg]);

  useEffect(() => { loadData(); }, []);

  const filteredCases = cases.filter((c) => {
    const matchesSearch = !search ||
      c.case_id.toLowerCase().includes(search.toLowerCase()) ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.subject_employee_name?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || BOARD_COLUMNS.find(col => col.key === statusFilter)?.statuses.includes(c.status) || (statusFilter === 'pending_closure' && !['Completed', 'Dismissed'].includes(c.status));
    const matchesPriority = priorityFilter === 'all' || c.priority === priorityFilter;
    const matchesInvestigator = investigatorFilter === 'all' ||
      (investigatorFilter === 'unassigned' && !c.assigned_agent_id) ||
      (investigatorFilter === 'me' && c.assigned_agent_id === currentUserId) ||
      String(c.assigned_agent_id) === investigatorFilter;
    const canSee = canReviewAll || !c.assigned_agent_id || c.assigned_agent_id === currentUserId;
    return matchesSearch && matchesStatus && matchesPriority && matchesInvestigator && canSee;
  }).sort((a, b) => {
    let aVal: any = (a as any)[sortBy];
    let bVal: any = (b as any)[sortBy];
    if (sortBy === 'priority') {
      aVal = PRIORITY_ORDER[aVal] ?? 99;
      bVal = PRIORITY_ORDER[bVal] ?? 99;
    }
    if (aVal < bVal) return sortDir === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortDir === 'asc' ? 1 : -1;
    return 0;
  });

  const casesByColumn: Record<string, OOSCase[]> = {};
  BOARD_COLUMNS.forEach(col => { casesByColumn[col.key] = []; });
  filteredCases.forEach(c => {
    let placed = false;
    for (const col of BOARD_COLUMNS) {
      if (col.statuses.includes(c.status)) {
        casesByColumn[col.key].push(c);
        placed = true;
        break;
      }
    }
    if (!placed && !['Completed', 'Dismissed'].includes(c.status)) {
      casesByColumn['pending_closure'].push(c);
    }
    if (!placed && ['Completed', 'Dismissed'].includes(c.status)) {
      casesByColumn['closed'].push(c);
    }
  });

  const handleDragStart = (e: React.DragEvent, c: OOSCase) => {
    setDraggedCase(c);
    setDragOverlay({ x: e.clientX, y: e.clientY, caseId: c.case_id });
    e.dataTransfer.setData('text/plain', c.case_id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnd = () => {
    setDraggedCase(null);
    setDropTarget(null);
    setDragOverlay(null);
  };

  const handleDragOver = (e: React.DragEvent, colKey: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTarget(colKey);
  };

  const handleDragLeave = () => {
    setDropTarget(null);
  };

  const handleDrop = async (e: React.DragEvent, colKey: string) => {
    e.preventDefault();
    const caseId = e.dataTransfer.getData('text/plain');
    const c = cases.find(x => x.case_id === caseId);
    if (!c || !draggedCase || colKey === draggedCaseStatusKey(draggedCase)) {
      setDropTarget(null);
      return;
    }

    const targetColumn = BOARD_COLUMNS.find(col => col.key === colKey);
    if (!targetColumn) {
      setDropTarget(null);
      return;
    }

    const newStatus = targetColumn.statuses[0] || (colKey === 'pending_closure' ? 'Under Investigation' : 'Completed');

    setDropTarget(null);
    setDragOverlay(null);

    try {
      await api.patch(`/api/oos/cases/${c.case_id}`, { status: newStatus });
      await loadData();
      onMsg({ type: 'success', text: `Case ${c.case_id} moved to ${targetColumn.label}.` });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || `Failed to update case status.` });
    }
  };

  const draggedCaseStatusKey = (c: OOSCase) => {
    for (const col of BOARD_COLUMNS) {
      if (col.statuses.includes(c.status)) return col.key;
    }
    return 'pending_closure';
  };

  const handleQuickAssign = async (caseId: string, investigatorId: number) => {
    try {
      await api.post(`/api/oos/cases/${caseId}/assign`, { investigatorId });
      await loadData();
      onMsg({ type: 'success', text: 'Case assigned.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to assign case.' });
    }
  };

  if (loading) return <LoadingBlock label="Loading investigation board…" />;
  if (error) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={error} onClose={() => setError(null)} />
      </div>
    );
  }

  const priorityColors: Record<string, string> = {
    Urgent: 'text-rose-400 border-rose-500/20 bg-rose-500/5',
    High: 'text-orange-400 border-orange-500/20 bg-orange-500/5',
    Normal: 'text-slate-400 border-slate-500/20 bg-slate-500/5',
    Low: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5'
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
            <FolderOpen size={18} className="text-purple-400" /> Investigation Board
          </h2>
          <p className="text-[10px] text-slate-500 mt-1">Kanban view of OOS cases. Drag cards between columns to update status.</p>
        </div>
        <div className="flex items-center gap-2">
          {canCreateCase && (
            <button onClick={() => document.getElementById('quick-create-btn')?.click()} className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold rounded flex items-center gap-2">
              <Plus size={12} className="text-purple-300" /> New Case
            </button>
          )}
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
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
            <option value="all">All Columns</option>
            {BOARD_COLUMNS.map((col) => (
              <option key={col.key} value={col.key}>{col.label}</option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="pl-3 pr-9 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50 transition-all appearance-none"
          >
            <option value="all">All Priorities</option>
            <option value="Urgent">Urgent</option>
            <option value="High">High</option>
            <option value="Normal">Normal</option>
            <option value="Low">Low</option>
          </select>
          <select
            value={investigatorFilter}
            onChange={(e) => setInvestigatorFilter(e.target.value)}
            className="pl-3 pr-9 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50 transition-all appearance-none"
          >
            <option value="all">All Investigators</option>
            <option value="unassigned">Unassigned</option>
            <option value="me">Me</option>
            {employees.map((e) => (
              <option key={e.id} value={String(e.id)}>{e.display_name}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <div className="flex items-center gap-2">
            <ChevronsUpDown size={11} />
            <button onClick={() => setSortBy(sortBy === 'created_at' ? 'priority' : 'created_at')} className="hover:text-purple-400">Sort by {sortBy === 'created_at' ? 'Date' : 'Priority'}</button>
            <button onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')} className="hover:text-purple-400">{sortDir === 'asc' ? '↑' : '↓'}</button>
          </div>
          <StatBoardCard label="Total" value={filteredCases.length} icon={Shield} accent="slate" />
          <StatBoardCard label="Open" value={filteredCases.filter(c => !['Completed', 'Dismissed'].includes(c.status)).length} icon={AlertTriangle} accent="orange" />
          <StatBoardCard label="Unassigned" value={filteredCases.filter(c => !c.assigned_agent_id).length} icon={Users} accent="blue" />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {BOARD_COLUMNS.map((col) => {
          const colCases = casesByColumn[col.key];
          const colColor = col.color === 'purple' ? 'border-purple-500/20 bg-[#0a0a0f]' : col.color === 'orange' ? 'border-orange-500/20 bg-[#0a0a0f]' : col.color === 'rose' ? 'border-rose-500/20 bg-[#0a0a0f]' : col.color === 'emerald' ? 'border-emerald-500/20 bg-[#0a0a0f]' : col.color === 'blue' ? 'border-blue-500/20 bg-[#0a0a0f]' : 'border-slate-500/20 bg-[#0a0a0f]';
          const headerColor = col.color === 'purple' ? 'text-purple-400' : col.color === 'orange' ? 'text-orange-400' : col.color === 'rose' ? 'text-rose-400' : col.color === 'emerald' ? 'text-emerald-400' : col.color === 'blue' ? 'text-blue-400' : 'text-slate-400';
          return (
            <div key={col.key} className="flex flex-col h-[520px]">
              <div className={`flex items-center gap-2 px-2.5 py-1.5 rounded-t-lg border-b ${colColor} mb-1`}>
                <h3 className={`font-bold text-[11px] uppercase tracking-wider ${headerColor}`}>{col.label}</h3>
                <span className="ml-auto text-[9px] font-bold text-slate-600 bg-slate-800/50 px-1.5 py-0.5 rounded">{colCases.length}</span>
              </div>
              <div
                className="flex-1 overflow-y-auto p-1 space-y-1.5 min-h-[320px]"
                onDragOver={(e) => handleDragOver(e, col.key)}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDrop(e, col.key)}
              >
                {colCases.length === 0 && (
                  <div className="px-3 py-4 text-center text-slate-600 text-[10px] uppercase tracking-wider">Empty</div>
                )}
                {colCases.map((c) => {
                  const isDragging = draggedCase?.case_id === c.case_id;
                  const priorityColor = priorityColors[c.priority] || priorityColors.Normal;
                  return (
                    <div
                      key={c.case_id}
                      draggable
                      onDragStart={(e) => handleDragStart(e, c)}
                      onDragEnd={handleDragEnd}
                      className={`relative group bg-[#050508]/50 border border-purple-500/10 rounded-lg p-2 cursor-move transition-all ${isDragging ? 'opacity-50 scale-95' : 'hover:border-purple-500/30 hover:bg-[#050508]/80'}`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono font-bold text-[10px] text-purple-300">{c.case_id}</span>
                        {c.complaint_code && (
                          <span className="px-1 py-0.5 rounded border border-purple-500/20 bg-purple-500/5 text-[9px] text-purple-400 font-bold">C{c.complaint_code}</span>
                        )}
                      </div>
                      <h4 className="font-bold text-[11px] text-white leading-tight line-clamp-2">{c.title}</h4>
                      <p className="text-[10px] text-slate-500 mt-1">
                        {c.subject_employee_name || 'Unspecified'} ({c.subject_emp_code || '—'}) • {c.priority}
                      </p>
                      <div className="flex items-center justify-between mt-1.5">
                        <span className={`text-[9px] font-bold border rounded px-1 py-0.5 ${priorityColor}`}>{c.priority}</span>
                        {c.assigned_agent_id ? (
                          <span className="text-[9px] text-slate-500 font-mono">Inv: {c.investigator_name || '—'}</span>
                        ) : (
                          <span className="text-[9px] text-rose-500 font-bold">Unassigned</span>
                        )}
                      </div>
                      {dragOverlay && dragOverlay.caseId === c.case_id && (
                        <div className="absolute inset-0 bg-purple-500/20 border border-purple-500 rounded-lg pointer-events-none flex items-center justify-center">
                          <span className="text-[10px] font-bold text-purple-300">Drop here</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="px-2.5 py-1 border-t border-purple-500/5 rounded-b-lg">
                {col.key !== 'closed' && canCreateCase && (
                  <button
                    onClick={() => document.getElementById('quick-create-btn')?.click()}
                    className="w-full py-1 text-[9px] font-bold text-purple-400 hover:bg-purple-500/5 rounded border border-purple-500/10 transition-all"
                  >
                    + Create in {col.label}
                  </button>
                )}
                {col.key === 'active' && colCases.some(c => !c.assigned_agent_id) && (
                  <button
                    onClick={() => {
                      const unassigned = colCases.find(c => !c.assigned_agent_id);
                      if (unassigned && currentUserId) handleQuickAssign(unassigned.case_id, currentUserId);
                    }}
                    className="w-full py-1 text-[9px] font-bold text-blue-400 hover:bg-blue-500/5 rounded border border-blue-500/10 transition-all"
                  >
                    Claim Case
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="fixed inset-0 z-50" id="quick-create-btn" style={{ display: 'none' }} />

      <div className="fixed inset-0 z-[60] hidden" id="quick-create-modal" />
    </div>
  );
}

function StatBoardCard({ label, value, icon: Icon, accent = 'slate' }: { label: string; value: number; icon?: React.ComponentType<{ size?: number; className?: string }>; accent?: string }) {
  const accentClasses: Record<string, string> = {
    purple: 'bg-purple-500/10 border-purple-500/20 text-purple-400',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    blue: 'bg-blue-500/10 border-blue-500/20 text-blue-400',
    rose: 'bg-rose-500/10 border-rose-500/20 text-rose-400',
    orange: 'bg-orange-500/10 border-orange-500/20 text-orange-400',
    slate: 'bg-slate-500/10 border-slate-500/20 text-slate-400'
  };
  return (
    <div className="p-2 rounded-lg border flex items-center gap-2">
      {Icon && <div className={`w-6 h-6 rounded flex items-center justify-center ${accentClasses[accent]}`}><Icon size={11} /></div>}
      <div>
        <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="text-lg font-bold text-white tabular-nums">{value}</p>
      </div>
    </div>
  );
}