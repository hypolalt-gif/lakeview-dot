import { useEffect, useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, ConfirmDialog, LoadingBlock, Modal, StatusBadge } from '../../components/UI';

type OOSMember = {
  id: number;
  employee_id?: string;
  display_name: string;
  discord_id?: string | null;
  oos_role?: string;
  rank?: string;
  status?: string;
};

export function OOSDirectory({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [members, setMembers] = useState<OOSMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [removeConfirm, setRemoveConfirm] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [addForm, setAddForm] = useState({ employeeId: '', oosRole: 'Trainee Agent' });
  const [employees, setEmployees] = useState<Array<{ id: number; employee_id: string; display_name: string }>>([]);
  const [dirLoading, setDirLoading] = useState(false);
  const p = auth?.permissions;
  const canManage = Boolean(p?.isOOSLead || p?.isExecutive);

  async function loadData() {
    setLoading(true);
    setDirError(null);
    try {
      const [mRes, eRes] = await Promise.all([
        api.get('/api/oos/members'),
        api.get('/api/employees'),
      ]);
      const m = mRes.data;
      const rows = m && m.members ? m.members : Array.isArray(m) ? m : [];
      setMembers(rows);
      setEmployees(eRes.data || []);
    } catch (err: any) {
      setDirError(err.response?.data?.error || 'Unable to load investigator directory.');
      setMembers([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  async function addMember() {
    setDirLoading(true);
    setDirError(null);
    try {
      await api.post('/api/oos/members', { employee_id: addForm.employeeId, oos_role: addForm.oosRole });
      onMsg({ type: 'success', text: 'Member added to OOS directory.' });
      setAddOpen(false);
      setAddForm({ employeeId: '', oosRole: 'Trainee Agent' });
      await loadData();
    } catch (err: any) {
      setDirError(err.response?.data?.error || 'Failed to add member.');
    } finally {
      setDirLoading(false);
    }
  }

  async function removeMember() {
    if (!removeConfirm) return;
    setDirLoading(true);
    try {
      await api.delete(`/api/oos/members/${removeConfirm}`);
      onMsg({ type: 'success', text: 'Member removed from OOS directory.' });
      setRemoveConfirm(null);
      setRemoving(null);
      await loadData();
    } catch (err: any) {
      setDirError(err.response?.data?.error || 'Failed to remove member.');
      setRemoveConfirm(null);
      setRemoving(null);
    } finally {
      setDirLoading(false);
    }
  }

  const memberIds = new Set(members.map(m => String(m.employee_id || m.id)));
  const nonMembers = employees.filter((e) => !memberIds.has(e.employee_id));

  if (loading) return <LoadingBlock label="Loading investigator directory…" />;

  if (dirError) {
    return (
      <div className="bg-[#0a0a0f] border border-purple-500/20 rounded-xl p-6">
        <AlertBanner type="error" message={dirError} onClose={() => setDirError(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><Users size={18} className="text-purple-400" /> Confidential Investigator Directory</h2>
          <p className="text-[10px] text-slate-500 mt-1">Officially registered OOS investigators. Membership changes are restricted to OOS Lead Agents and Executive Board.</p>
        </div>
        {canManage && (
          <button
            onClick={() => { setAddOpen(true); setDirError(null); }}
            disabled={dirLoading}
            className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] disabled:opacity-50 flex items-center gap-2"
          >
            {dirLoading ? 'Adding…' : <Plus size={13} />} Add Member
          </button>
        )}
      </div>

      {dirError && <AlertBanner type="error" message={dirError} onClose={() => setDirError(null)} />}

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                <th className="p-2.5">Investigator</th>
                <th className="p-2.5 font-mono">Employee ID</th>
                <th className="p-2.5 font-mono">Discord ID</th>
                <th className="p-2.5">OOS Rank</th>
                <th className="p-2.5">Department Rank</th>
                <th className="p-2.5">Status</th>
                {canManage && <th className="p-2.5">Action</th>}
              </tr>
            </thead>
            <tbody>
              {members.length === 0 ? (
                <tr><td colSpan={canManage ? 7 : 6} className="p-3 text-center text-slate-500 text-xs">No registered OOS investigators.</td></tr>
              ) : (
                members.map((m) => (
                  <tr key={String(m.id)} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                    <td className="p-2.5 text-slate-300">{m.display_name}</td>
                    <td className="p-2.5 font-mono text-slate-400">{m.employee_id || '—'}</td>
                    <td className="p-2.5 font-mono text-slate-500">{m.discord_id || '—'}</td>
                    <td className="p-2.5 text-purple-300 text-xs">{m.oos_role || 'Agent'}</td>
                    <td className="p-2.5 text-slate-400">{m.rank || '—'}</td>
                    <td className="p-2.5"><StatusBadge status={m.status} /></td>
                    {canManage && (
                      <td className="p-2.5">
                        <button
                          onClick={() => { setRemoving(String(m.id)); setRemoveConfirm(String(m.id)); }}
                          disabled={removing === String(m.id)}
                          className="px-2.5 py-1 text-rose-500 hover:bg-rose-500/5 hover:text-rose-400 text-[10px] font-bold rounded border border-rose-500/20 disabled:opacity-50 transition-all"
                        >
                          {removing === String(m.id) ? 'Removing…' : 'Remove'}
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

      <Modal open={addOpen} title="Add OOS Investigator" onClose={() => setAddOpen(false)} maxWidth="max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); addMember(); }} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Employee</p>
            <select required value={addForm.employeeId} onChange={(e) => setAddForm({ ...addForm, employeeId: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">Select an employee…</option>
              {nonMembers
                .sort((a, b) => a.display_name.localeCompare(b.display_name))
                .map((e) => (
                  <option key={e.id} value={e.employee_id}>{e.display_name} ({e.employee_id})</option>
                ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">OOS Rank</p>
            <select value={addForm.oosRole} onChange={(e) => setAddForm({ ...addForm, oosRole: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option>Trainee Agent</option>
              <option>Agent</option>
              <option>Senior Agent</option>
              <option>Supervisory Agent</option>
              <option>Supervisor</option>
              <option>Lead Agent</option>
              <option>Department Oversight</option>
            </select>
          </div>
          <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-2.5">
            <p className="text-[9px] text-slate-500 mb-1">Enrolling a member grants them OOS portal access. Removing a member revokes that access. All changes are audit logged.</p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setAddOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" disabled={dirLoading || !addForm.employeeId} className="px-3 py-1.5 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)] disabled:opacity-50">Add Member</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removeConfirm)}
        title="Remove OOS Investigator"
        message="Removing this member revokes their OOS portal access and removes them from the confidential directory. The change is recorded in the audit log."
        confirmLabel="Remove Member"
        danger
        onConfirm={removeMember}
        onCancel={() => setRemoveConfirm(null)}
      />
    </div>
  );
}
