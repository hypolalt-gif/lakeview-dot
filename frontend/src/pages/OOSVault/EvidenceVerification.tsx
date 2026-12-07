import { useEffect, useState } from 'react';
import { Hash, Search, ArrowRight } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

type VerificationRecord = {
  verification_id: string;
  evidence_id: string;
  stored_hash: string;
  calculated_hash: string;
  match_result: number;
  verified_by: number;
  verified_by_name?: string;
  notes?: string | null;
  verified_at: string;
};

export function EvidenceVerification({ onMsg }: { onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [evidenceId, setEvidenceId] = useState<string>('');
  const [verification, setVerification] = useState<{ evidence_id: string; stored_hash: string | null; current_status: string; verification_history: VerificationRecord[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyForm, setVerifyForm] = useState({ evidenceId: '', notes: '' });

  const loadVerification = async (evId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/oos/evidence/${evId}/verify`);
      setVerification(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load verification data.');
      onMsg({ type: 'error', text: 'Failed to load verification data.' });
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (!verifyForm.evidenceId) return;
    setLoading(true);
    try {
      const res = await api.post(`/api/oos/evidence/${verifyForm.evidenceId}/verify`, { notes: verifyForm.notes });
      setVerifyOpen(false);
      setVerifyForm({ evidenceId: '', notes: '' });
      await loadVerification(verifyForm.evidenceId);
      onMsg({ type: res.data.match ? 'success' : 'error', text: res.data.message });
    } catch (err: any) {
      setVerifyOpen(false);
      setVerifyForm({ evidenceId: '', notes: '' });
      onMsg({ type: 'error', text: err.response?.data?.error || 'Verification failed.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (evidenceId) loadVerification(evidenceId);
  }, [evidenceId]);

  if (loading) return <LoadingBlock label="Loading verification data…" />;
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
          <h2 className="text-xl font-black text-white uppercase tracking-tighter flex items-center gap-2">
            <Hash size={20} className="text-purple-400" /> Evidence Verification
          </h2>
          <p className="text-xs text-slate-500 mt-1">Verify SHA-256 file integrity. Mismatches are security concerns — stored hashes are never silently replaced.</p>
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={evidenceId}
            onChange={(e) => setEvidenceId(e.target.value)}
            placeholder="Enter Evidence ID (e.g. EVD-2024-001)…"
            className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
          />
        </div>
        <button
          onClick={() => { setVerifyForm({ ...verifyForm, evidenceId }); setVerifyOpen(true); }}
          className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
        >
          <ArrowRight size={13} className="text-purple-300" /> Verify Hash
        </button>
      </div>

      {!verification ? (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-12 text-center">
          <Hash size={32} className="mx-auto mb-3 opacity-20 text-purple-500/30" />
          <p className="text-xs text-slate-500 uppercase tracking-wider">No verification data</p>
          <p className="text-[10px] text-slate-600 mt-1">Enter an Evidence ID above to view verification history and run hash verification.</p>
        </div>
      ) : (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
            <div className="p-4 rounded-lg border bg-[#050508]/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Evidence ID</p>
              <p className="font-mono text-sm text-slate-200">{verification.evidence_id}</p>
            </div>
            <div className="p-4 rounded-lg border bg-[#050508]/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Stored Hash</p>
              <p className={`text-xs font-mono text-slate-300 truncate`} title={verification.stored_hash || '—'}>
                {verification.stored_hash || '—'}
              </p>
            </div>
            <div className="p-4 rounded-lg border bg-[#050508]/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</p>
              <span className={`px-3 py-1 rounded border text-[10px] font-bold ${verification.current_status === 'verified' ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : verification.current_status === 'mismatch' ? 'text-rose-400 border-rose-500/20 bg-rose-500/5' : 'text-slate-500 border-slate-500/20 bg-slate-500/5'}`}>
                {verification.current_status === 'verified' ? 'Hash Verified' : verification.current_status === 'mismatch' ? 'HASH MISMATCH' : 'Not Verified'}
              </span>
            </div>
          </div>

          <div className="bg-[#050508]/20 rounded-lg border border-purple-500/5 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-3">Verification History</p>
            {verification.verification_history.length === 0 ? (
              <p className="text-[11px] text-slate-500 text-center py-4">No verification records found.</p>
            ) : (
              <div className="space-y-2">
                {verification.verification_history.map((v) => (
                  <div key={v.verification_id} className="p-2 rounded border border-purple-500/5 bg-[#050508]/20">
                    <div className="flex justify-between items-start mb-1">
                      <div className="flex items-center gap-2">
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${v.match_result ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : 'text-rose-400 border-rose-500/20 bg-rose-500/5'}`}>
                          {v.match_result ? 'Match' : 'Mismatch'}
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">{formatDateTime(v.verified_at)}</span>
                      </div>
                      <span className="text-sm text-slate-400 font-mono">{v.verified_by_name || 'Unknown'}</span>
                    </div>
                    {v.notes && (
                      <p className="text-xs text-slate-400 mt-1">{v.notes}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {verification.current_status === 'mismatch' && (
            <div className="mt-4 p-4 rounded border border-rose-500/20 bg-rose-500/5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-400 mb-2">Security Alert: Hash Mismatch</p>
              <p className="text-sm text-slate-600 mb-3">The calculated hash does not match the stored hash. The file may have been altered. The stored hash has NOT been modified.</p>
              <p className="text-xs text-slate-500 mb-3">Recommended actions: Investigate file integrity, restrict access, escalate to OOS Lead Agent or Executive Board.</p>
            </div>
          )}
        </div>
      )}

      <Modal open={verifyOpen} title="Verify Evidence Hash" onClose={() => setVerifyOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); handleVerify(); }} className="space-y-4 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Evidence ID *</p>
            <input required value={verifyForm.evidenceId} onChange={(e) => setVerifyForm({ ...verifyForm, evidenceId: e.target.value })} placeholder="e.g. EVD-2024-001" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Verification Notes</p>
            <input value={verifyForm.notes} onChange={(e) => setVerifyForm({ ...verifyForm, notes: e.target.value })} placeholder="Optional notes about this verification…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="bg-[#050508]/20 rounded-lg border border-purple-500/10 p-3 mt-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">Verification Process</p>
            <p className="text-xs text-slate-400">
              The system will recalculate the SHA-256 hash of the evidence file on disk and compare it to the stored hash.
              If they match, the evidence is verified. If they differ, a mismatch is flagged — the stored hash is never changed.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setVerifyOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Run Verification</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}