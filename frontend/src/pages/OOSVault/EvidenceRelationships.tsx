import { useEffect, useState } from 'react';
import { Link, Search, ArrowRight } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

type Relationship = {
  relationship_id: string;
  source_evidence_id: string;
  target_type: string;
  target_id: number;
  target_case_id?: number;
  relationship_type: string;
  description?: string | null;
  added_by: number;
  added_by_name?: string;
  created_at: string;
};

export function EvidenceRelationships({ onMsg }: { onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [evidenceId, setEvidenceId] = useState<string>('');
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newForm, setNewForm] = useState({ evidenceId: '', targetType: 'case', targetId: '', relationshipType: 'Related', description: '' });

  const loadRelationships = async (evId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/oos/evidence/${evId}/relationships`);
      setRelationships(res.data.relationships || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load relationships.');
      onMsg({ type: 'error', text: 'Failed to load relationships.' });
    } finally {
      setLoading(false);
    }
  };

  const handleCreateRelationship = async () => {
    if (!newForm.evidenceId || !newForm.targetId.trim()) return;
    try {
      await api.post(`/api/oos/evidence/${newForm.evidenceId}/relationships`, {
        target_type: newForm.targetType,
        target_id: parseInt(newForm.targetId, 10),
        relationship_type: newForm.relationshipType,
        description: newForm.description
      });
      setNewOpen(false);
      setNewForm({ evidenceId: '', targetType: 'case', targetId: '', relationshipType: 'Related', description: '' });
      await loadRelationships(newForm.evidenceId);
      onMsg({ type: 'success', text: 'Relationship added.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to add relationship.' });
    }
  };

  useEffect(() => {
    if (evidenceId) loadRelationships(evidenceId);
  }, [evidenceId]);

  if (loading) return <LoadingBlock label="Loading relationships…" />;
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
            <Link size={20} className="text-purple-400" /> Evidence Relationships
          </h2>
          <p className="text-xs text-slate-500 mt-1">Link evidence to cases, findings, reports, and other evidence records.</p>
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
          onClick={() => { setNewForm({ ...newForm, evidenceId }); setNewOpen(true); }}
          className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
        >
          <ArrowRight size={13} className="text-purple-300" /> Add Relationship
        </button>
      </div>

      {relationships.length === 0 ? (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-12 text-center">
          <Link size={32} className="mx-auto mb-3 opacity-20 text-purple-500/30" />
          <p className="text-xs text-slate-500 uppercase tracking-wider">No relationships</p>
          <p className="text-[10px] text-slate-600 mt-1">Enter an Evidence ID above to view and add relationships.</p>
        </div>
      ) : (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-purple-500/10">
                  <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Relationship ID</th>
                  <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Target Type</th>
                  <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Target ID</th>
                  <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Relationship</th>
                  <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Description</th>
                  <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Added By</th>
                  <th className="pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-500/5">
                {relationships.map((r) => (
                  <tr key={r.relationship_id} className="hover:bg-[#050508]/30 transition-colors">
                    <td className="py-3">
                      <span className="font-mono font-bold text-xs text-purple-300">{r.relationship_id}</span>
                    </td>
                    <td className="py-3">
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${r.target_type === 'case' ? 'text-blue-400 border-blue-500/20 bg-blue-500/5' : r.target_type === 'finding' ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : 'text-slate-400 border-slate-500/20 bg-slate-500/5'}`}>
                        {r.target_type}
                      </span>
                    </td>
                    <td className="py-3">
                      <span className="font-mono text-sm text-slate-300">{r.target_id}</span>
                    </td>
                    <td className="py-3">
                      <span className="text-sm text-slate-200">{r.relationship_type}</span>
                    </td>
                    <td className="py-3">
                      <span className="text-sm text-slate-400 truncate max-w-[200px]" title={r.description || ''}>{r.description || '—'}</span>
                    </td>
                    <td className="py-3 text-right">
                      <span className="text-sm text-slate-400 font-mono">{r.added_by_name || 'Unknown'}</span>
                    </td>
                    <td className="py-3 text-right">
                      <span className="text-[10px] font-mono text-slate-500">{formatDateTime(r.created_at)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={newOpen} title="Add Evidence Relationship" onClose={() => setNewOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); handleCreateRelationship(); }} className="space-y-4 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Evidence ID *</p>
            <input required value={newForm.evidenceId} onChange={(e) => setNewForm({ ...newForm, evidenceId: e.target.value })} placeholder="e.g. EVD-2024-001" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Target Type</p>
              <select value={newForm.targetType} onChange={(e) => setNewForm({ ...newForm, targetType: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
                <option value="case">Case</option>
                <option value="finding">Case Finding</option>
                <option value="report">Investigation Report</option>
                <option value="evidence">Other Evidence</option>
              </select>
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Target ID *</p>
              <input required value={newForm.targetId} onChange={(e) => setNewForm({ ...newForm, targetId: e.target.value })} placeholder="e.g. OOS-2024-001" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Relationship Type</p>
            <select value={newForm.relationshipType} onChange={(e) => setNewForm({ ...newForm, relationshipType: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="Related">Related</option>
              <option value="Supports">Supports</option>
              <option value="Contradicts">Contradicts</option>
              <option value="Reference">Reference Material</option>
              <option value="Exhibit">Exhibit</option>
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Description</p>
            <input value={newForm.description} onChange={(e) => setNewForm({ ...newForm, description: e.target.value })} placeholder="Describe the relationship…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Add Relationship</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}