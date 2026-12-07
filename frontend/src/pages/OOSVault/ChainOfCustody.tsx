import { useEffect, useState } from 'react';
import { Users, ArrowRight, Shield, Clock, Search } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal, StatCard, StatusBadge } from '../../components/UI';

type CustodyRecord = {
  custody_id: string;
  evidence_id: string;
  from_custodian_id?: number | null;
  to_custodian_id: number;
  from_custodian_name?: string | null;
  to_custodian_name: string;
  transfer_type: string;
  reason: string;
  notes?: string | null;
  status: string;
  confirmed_at?: string | null;
  confirmed_by_name?: string | null;
  created_at: string;
  completed_at?: string | null;
};

export function ChainOfCustody({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [custody, setCustody] = useState<CustodyRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({ evidenceId: '', toCustodianId: '', transferType: 'Transfer', reason: '', notes: '' });
  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null);
  const [employees, setEmployees] = useState<Array<{ id: number; display_name: string; oos_role?: string }>>([]);
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isOOSLead || p?.isExecutive);
  const currentUserId = auth?.employee?.id;

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const eRes = await api.get('/api/employees');
      const empData = (eRes.data || []).filter((e: any) => {
        const isOOS = Boolean(e.is_oos || e.division === 'OOS');
        return isOOS && e.status === 'Active';
      });
      setEmployees(empData.map((e: any) => ({ id: e.id, display_name: e.display_name, oos_role: e.oos_role })));

      // Custody records are accessed per-evidence via /evidence/:evidenceId/custody
      // We'll show a placeholder structure
      setCustody([]);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load chain of custody records.');
      onMsg({ type: 'error', text: 'Failed to load chain of custody.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = custody.filter((c) => {
    const matchesSearch = !search ||
      c.custody_id.toLowerCase().includes(search.toLowerCase()) ||
      c.reason.toLowerCase().includes(search.toLowerCase()) ||
      c.from_custodian_name?.toLowerCase().includes(search.toLowerCase()) ||
      c.to_custodian_name.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const canConfirm = (c: CustodyRecord) => c.status === 'Pending' && (c.to_custodian_id === currentUserId || canReviewAll);

  const handleCreateTransfer = async () => {
    if (!transferForm.evidenceId || !transferForm.toCustodianId || !transferForm.reason.trim()) return;
    try {
      await api.post(`/api/oos/evidence/${transferForm.evidenceId}/custody`, {
        to_custodian_id: parseInt(transferForm.toCustodianId, 10),
        transfer_type: transferForm.transferType,
        reason: transferForm.reason,
        notes: transferForm.notes
      });
      setTransferOpen(false);
      setTransferForm({ evidenceId: '', toCustodianId: '', transferType: 'Transfer', reason: '', notes: '' });
      await loadData();
      onMsg({ type: 'success', text: 'Custody transfer requested.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to request custody transfer.' });
    }
  };

  const handleConfirmTransfer = async () => {
    if (!confirmTransferId) return;
    try {
      // Find the transfer to get evidenceId
      const transfer = custody.find(c => c.custody_id === confirmTransferId);
      if (!transfer) return;
      await api.patch(`/api/oos/evidence/${transfer.evidence_id}/custody/${confirmTransferId}/confirm`, {});
      setConfirmTransferId(null);
      await loadData();
      onMsg({ type: 'success', text: 'Custody transfer confirmed.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to confirm transfer.' });
    }
  };

  if (loading) return <LoadingBlock label="Loading chain of custody…" />;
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
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><Users size={18} className="text-purple-400" /> Chain of Custody</h2>
          <p className="text-[10px] text-slate-500 mt-1">Track evidence custody transfers from acquisition to final disposition.</p>
        </div>
        <button
          onClick={() => setTransferOpen(true)}
          className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
        >
          <ArrowRight size={13} className="text-purple-300" /> Request Transfer
        </button>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search transfers by ID, reason, or custodian…"
              className="w-full pl-9 pr-4 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="pl-4 pr-10 py-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Confirmed">Confirmed</option>
          </select>
          <div className="flex items-center gap-3 text-[10px] text-slate-500">
            <StatCard label="Total" value={filtered.length} icon={Users} accent="slate" />
            <StatCard label="Pending" value={filtered.filter(c => c.status === 'Pending').length} icon={Clock} accent="orange" />
            <StatCard label="Confirmed" value={filtered.filter(c => c.status === 'Confirmed').length} icon={Shield} accent="emerald" />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead>
            <tr className="border-b border-purple-500/10">
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Transfer ID</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Evidence</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">From Custodian</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">To Custodian</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500">Status</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500 text-right">Created</th>
              <th className="pb-2.5 text-[9px] font-bold uppercase tracking-wider text-slate-500 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-purple-500/5">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-4 text-center text-slate-500 text-[10px]">
                  <Users size={28} className="mx-auto mb-2 opacity-20" />
                  <p>No chain of custody records found.</p>
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.custody_id} className="group hover:bg-[#050508]/30 transition-colors">
                  <td className="py-2.5">
                    <span className="font-mono font-bold text-xs text-purple-300">{c.custody_id}</span>
                  </td>
                  <td className="py-2.5">
                    <span className="font-mono text-xs text-slate-400">{c.evidence_id}</span>
                  </td>
                  <td className="py-2.5">
                    <span className="text-[10px] text-slate-300 font-mono">{c.from_custodian_name || 'System'}</span>
                  </td>
                  <td className="py-2.5">
                    <span className={`font-bold text-[10px] ${c.to_custodian_id === currentUserId ? 'text-blue-400' : 'text-white'}`}>{c.to_custodian_name}</span>
                  </td>
                  <td className="py-2.5 text-right">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="py-2.5 text-right">
                    <span className="text-[9px] font-mono text-slate-500">{formatDateTime(c.created_at)}</span>
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {canConfirm(c) && (
                        <button
                          onClick={() => setConfirmTransferId(c.custody_id)}
                          className="text-[9px] font-bold text-emerald-400 hover:text-emerald-300 px-2 py-1 border border-emerald-500/20 rounded hover:bg-emerald-500/5"
                        >
                          Confirm
                        </button>
                      )}
                      <button
                        onClick={() => {}}
                        className="text-[9px] font-bold text-purple-400 hover:text-purple-300 px-2 py-1 border border-purple-500/20 rounded hover:bg-purple-500/5"
                      >
                        Timeline
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={transferOpen} title="Request Custody Transfer" onClose={() => setTransferOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); handleCreateTransfer(); }} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Evidence ID *</p>
            <input required value={transferForm.evidenceId} onChange={(e) => setTransferForm({ ...transferForm, evidenceId: e.target.value })} placeholder="e.g. EVD-2024-001" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Receiving Custodian *</p>
            <select required value={transferForm.toCustodianId} onChange={(e) => setTransferForm({ ...transferForm, toCustodianId: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">Select receiving custodian</option>
              {employees.map((e) => (
                <option key={e.id} value={String(e.id)}>{e.display_name} ({e.oos_role || 'OOS Agent'})</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Transfer Type</p>
            <select value={transferForm.transferType} onChange={(e) => setTransferForm({ ...transferForm, transferType: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="Transfer">Standard Transfer</option>
              <option value="Handover">Case Handover</option>
              <option value="Temporary">Temporary Release</option>
              <option value="Permanent">Permanent Transfer</option>
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Reason for Transfer *</p>
            <textarea rows={3} required value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} placeholder="Reason for transferring custody…" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Custodian Notes</p>
            <input value={transferForm.notes} onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })} placeholder="Optional notes from transferring custodian" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setTransferOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-3 py-1.5 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Request Transfer</button>
          </div>
        </form>
      </Modal>

      {confirmTransferId && (
        <Modal open={Boolean(confirmTransferId)} title="Confirm Custody Transfer" onClose={() => setConfirmTransferId(null)} maxWidth="max-w-md">
          <p className="text-[10px] text-slate-600 dark:text-slate-300 mb-3">Confirm this custody transfer and accept responsibility for the evidence.</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmTransferId(null)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button onClick={handleConfirmTransfer} className="px-3 py-1.5 text-sm font-bold rounded bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_0_15px_rgba(16,185,129,0.3)]">Confirm Transfer</button>
          </div>
        </Modal>
      )}
    </div>
  );
}