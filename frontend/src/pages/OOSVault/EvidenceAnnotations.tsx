import { useEffect, useState } from 'react';
import { FileText, History, Search, ArrowRight } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

type Annotation = {
  annotation_id: string;
  evidence_id: string;
  category: string;
  content: string;
  author_id: number;
  author_name?: string;
  linked_finding_id?: number | null;
  linked_report_id?: number | null;
  previous_content?: string | null;
  created_at: string;
  updated_at: string;
};

export function EvidenceAnnotations({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [evidenceId, setEvidenceId] = useState<string>('');
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newForm, setNewForm] = useState({ evidenceId: '', category: 'General', content: '', linkedFindingId: '', linkedReportId: '' });
  const [editId, setEditId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ category: '', content: '' });
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isOOSLead || p?.isExecutive);
  const currentUserId = auth?.employee?.id;

  const loadAnnotations = async (evId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/oos/evidence/${evId}/annotations`);
      setAnnotations(res.data.annotations || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load annotations.');
      onMsg({ type: 'error', text: 'Failed to load annotations.' });
    } finally {
      setLoading(false);
    }
  };

  const handleCreateAnnotation = async () => {
    if (!newForm.evidenceId || !newForm.content.trim()) return;
    try {
      await api.post(`/api/oos/evidence/${newForm.evidenceId}/annotations`, {
        category: newForm.category,
        content: newForm.content,
        linkedFindingId: newForm.linkedFindingId || undefined,
        linkedReportId: newForm.linkedReportId || undefined
      });
      setNewOpen(false);
      setNewForm({ evidenceId: '', category: 'General', content: '', linkedFindingId: '', linkedReportId: '' });
      await loadAnnotations(newForm.evidenceId);
      onMsg({ type: 'success', text: 'Annotation added.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to add annotation.' });
    }
  };

  const handleEditAnnotation = async () => {
    if (!editId || !editForm.content.trim()) return;
    const ann = annotations.find(a => a.annotation_id === editId);
    if (!ann) return;
    try {
      await api.patch(`/api/oos/evidence/${ann.evidence_id}/annotations/${editId}`, {
        category: editForm.category,
        content: editForm.content
      });
      setEditId(null);
      await loadAnnotations(ann.evidence_id);
      onMsg({ type: 'success', text: 'Annotation updated.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to update annotation.' });
    }
  };

  const handleDeleteAnnotation = async (annotationId: string) => {
    const ann = annotations.find(a => a.annotation_id === annotationId);
    if (!ann) return;
    try {
      await api.delete(`/api/oos/evidence/${ann.evidence_id}/annotations/${annotationId}`);
      await loadAnnotations(ann.evidence_id);
      onMsg({ type: 'success', text: 'Annotation deleted.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to delete annotation.' });
    }
  };

  useEffect(() => {
    if (evidenceId) loadAnnotations(evidenceId);
  }, [evidenceId, refreshSignal]);

  if (loading) return <LoadingBlock label="Loading annotations…" />;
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
            <FileText size={20} className="text-purple-400" /> Forensic Annotations
          </h2>
          <p className="text-xs text-slate-500 mt-1">Add structured annotations to evidence records. Original evidence files are never modified.</p>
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
          <ArrowRight size={13} className="text-purple-300" /> Add Annotation
        </button>
      </div>

      {annotations.length === 0 ? (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-12 text-center">
          <History size={32} className="mx-auto mb-3 opacity-20 text-purple-500/30" />
          <p className="text-xs text-slate-500 uppercase tracking-wider">No annotations</p>
          <p className="text-[10px] text-slate-600 mt-1">Enter an Evidence ID above to view and add annotations.</p>
        </div>
      ) : (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
          <div className="space-y-3">
            {annotations.map((ann) => {
              const isAuthor = ann.author_id === currentUserId;
              const canEdit = isAuthor || canReviewAll;
              return (
                <div key={ann.annotation_id} className="p-3 rounded border border-purple-500/10 bg-[#050508]/20">
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${ann.category === 'Finding' ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : ann.category === 'Review' ? 'text-blue-400 border-blue-500/20 bg-blue-500/5' : 'text-purple-400 border-purple-500/20 bg-purple-500/5'}`}>
                        {ann.category}
                      </span>
                      {ann.linked_finding_id && (
                        <span className="text-[9px] font-bold text-blue-400">Finding #{ann.linked_finding_id}</span>
                      )}
                      {ann.linked_report_id && (
                        <span className="text-[9px] font-bold text-purple-400">Report #{ann.linked_report_id}</span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-500 font-mono">{formatDateTime(ann.created_at)}</span>
                  </div>
                  <p className="text-sm text-slate-300 mb-2">{ann.content}</p>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-slate-500 font-mono">By: {ann.author_name || 'Unknown'}</span>
                    <div className="flex gap-1">
                      {canEdit && (
                        <>
                          <button
                            onClick={() => { setEditId(ann.annotation_id); setEditForm({ category: ann.category, content: ann.content }); }}
                            className="text-[9px] font-bold text-purple-400 hover:text-purple-300 px-2 py-1 border border-purple-500/20 rounded hover:bg-purple-500/5"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleDeleteAnnotation(ann.annotation_id)}
                            className="text-[9px] font-bold text-rose-400 hover:text-rose-300 px-2 py-1 border border-rose-500/20 rounded hover:bg-rose-500/5"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {editId === ann.annotation_id && (
                    <div className="mt-3 p-3 rounded border border-purple-500/20 bg-[#050508]/30">
                      <div className="grid grid-cols-2 gap-3 mb-2">
                        <select value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })} className="w-full p-2 rounded border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-xs focus:outline-none focus:border-purple-500/50">
                          <option value="General">General</option>
                          <option value="Finding">Finding</option>
                          <option value="Review">Review Observation</option>
                          <option value="Note">Investigator Note</option>
                        </select>
                        <button onClick={handleEditAnnotation} className="px-3 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded">Save</button>
                      </div>
                      <textarea value={editForm.content} onChange={(e) => setEditForm({ ...editForm, content: e.target.value })} rows={3} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
                    </div>
                  )}
                </div>
              )
            })
}
          </div>
        </div>
      )}

      <Modal open={newOpen} title="Add Forensic Annotation" onClose={() => setNewOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); handleCreateAnnotation(); }} className="space-y-4 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Evidence ID *</p>
            <input required value={newForm.evidenceId} onChange={(e) => setNewForm({ ...newForm, evidenceId: e.target.value })} placeholder="e.g. EVD-2024-001" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Annotation Category</p>
            <select value={newForm.category} onChange={(e) => setNewForm({ ...newForm, category: e.target.value })} className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="General">General Note</option>
              <option value="Finding">Finding</option>
              <option value="Review">Review Observation</option>
              <option value="Note">Investigator Note</option>
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Content *</p>
            <textarea rows={4} required value={newForm.content} onChange={(e) => setNewForm({ ...newForm, content: e.target.value })} placeholder="Describe your forensic observation, finding, or review note…" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Linked Finding ID (optional)</p>
              <input value={newForm.linkedFindingId} onChange={(e) => setNewForm({ ...newForm, linkedFindingId: e.target.value })} placeholder="e.g. FND-001" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-500 text-[10px] mb-2">Linked Report ID (optional)</p>
              <input value={newForm.linkedReportId} onChange={(e) => setNewForm({ ...newForm, linkedReportId: e.target.value })} placeholder="e.g. REP-001" className="w-full p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewOpen(false)} className="px-4 py-2 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_rgba(128,0,128,0.3)]">Add Annotation</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}