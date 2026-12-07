import { useEffect, useState } from 'react';
import { FileText, Plus, Trash2, Edit2 } from 'lucide-react';
import { api } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal, ConfirmDialog } from '../../components/UI';

type PersonnelNote = {
  id: number;
  note_id: string;
  employee_id: number;
  category: string;
  content: string;
  is_private: number;
  author_id: number;
  author_name: string | null;
  created_at: string;
  updated_at: string;
};

export function PersonnelNotes({ auth, refreshSignal, onMsg, employeeId }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void; employeeId: string }) {
  const [notes, setNotes] = useState<PersonnelNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [addForm, setAddForm] = useState({ category: 'General', content: '', is_private: false });
  const [editForm, setEditForm] = useState({ note_id: '', category: '', content: '', is_private: false });
  const [editingNote, setEditingNote] = useState<PersonnelNote | null>(null);
  const p = auth?.permissions;
  const canManage = Boolean(p?.isOOSLead || p?.isExecutive);
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead);
  const actorId = auth?.employee?.id;

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/oos/personnel/${employeeId}/notes`);
      setNotes(res.data.notes || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load personnel notes.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal, employeeId]);

  async function addNote() {
    if (!addForm.content.trim()) return;
    setLoading(true);
    try {
      await api.post(`/api/oos/personnel/${employeeId}/notes`, {
        category: addForm.category,
        content: addForm.content,
        is_private: addForm.is_private
      });
      onMsg({ type: 'success', text: 'Personnel note created.' });
      setAddOpen(false);
      setAddForm({ category: 'General', content: '', is_private: false });
      await loadData();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to create note.');
    } finally {
      setLoading(false);
    }
  }

  async function updateNote() {
    if (!editingNote) return;
    setLoading(true);
    try {
      await api.patch(`/api/oos/personnel/${employeeId}/notes/${editingNote.note_id}`, {
        category: editForm.category,
        content: editForm.content,
        is_private: editForm.is_private
      });
      onMsg({ type: 'success', text: 'Personnel note updated.' });
      setEditOpen(false);
      setEditingNote(null);
      await loadData();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to update note.');
    } finally {
      setLoading(false);
    }
  }

  async function deleteNote() {
    if (!deleteConfirm || !editingNote) return;
    setLoading(true);
    try {
      await api.delete(`/api/oos/personnel/${employeeId}/notes/${deleteConfirm}`);
      onMsg({ type: 'success', text: 'Personnel note deleted.' });
      setDeleteConfirm(null);
      setEditingNote(null);
      await loadData();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to delete note.');
    } finally {
      setLoading(false);
    }
  }

  function canEditNote(note: PersonnelNote) {
    return canManage || note.author_id === actorId;
  }

  function canViewNote(note: PersonnelNote) {
    return canReviewAll || note.author_id === actorId || note.is_private === 0;
  }

  const visibleNotes = notes.filter(n => canViewNote(n));

  if (loading) return <LoadingBlock label="Loading personnel notes…" />;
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
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><FileText size={18} className="text-purple-400" /> Personnel Notes</h2>
          <p className="text-[10px] text-slate-500 mt-1">Administrative notes for this investigator. Private notes are only visible to the author and authorized supervisors.</p>
        </div>
        {canManage && (
          <button
            onClick={() => { setAddOpen(true); setError(null); }}
            className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold rounded flex items-center gap-2"
          >
            <Plus size={12} className="shrink-0" /> Add Note
          </button>
        )}
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                <th className="p-2.5">Category</th>
                <th className="p-2.5">Content</th>
                <th className="p-2.5">Author</th>
                <th className="p-2.5">Created</th>
                <th className="p-2.5">Privacy</th>
                {canManage && <th className="p-2.5">Action</th>}
              </tr>
            </thead>
            <tbody>
              {visibleNotes.length === 0 ? (
                <tr><td colSpan={canManage ? 6 : 5} className="p-4 text-center text-slate-500 text-[11px]">No personnel notes visible to you.</td></tr>
              ) : (
                visibleNotes.map((n) => (
                  <tr key={n.note_id} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors">
                    <td className="p-2.5 text-purple-300 text-[11px] font-bold uppercase tracking-wider">{n.category}</td>
                    <td className="p-2.5 text-slate-300 truncate max-w-[200px]" title={n.content}>{n.content}</td>
                    <td className="p-2.5 text-slate-400 text-[11px]">{n.author_name || 'Unknown'}</td>
                    <td className="p-2.5 text-slate-400 text-[11px] font-mono">{new Date(n.created_at).toLocaleDateString()}</td>
                    <td className="p-2.5"><span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${n.is_private === 1 ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>{n.is_private === 1 ? 'Private' : 'Shared'}</span></td>
                    {canManage && (
                      <td className="p-2.5">
                        <div className="flex gap-1">
                          <button
                            onClick={() => { setEditingNote(n); setEditForm({ note_id: n.note_id, category: n.category, content: n.content, is_private: Boolean(n.is_private) }); setEditOpen(true); }}
                            disabled={!canEditNote(n)}
                            className="px-2 py-0.5 text-[11px] font-bold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5 disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <Edit2 size={10} className="shrink-0" /> Edit
                          </button>
                          <button
                            onClick={() => { setEditingNote(n); setDeleteConfirm(n.note_id); }}
                            disabled={!canEditNote(n)}
                            className="px-2 py-0.5 text-[11px] font-bold rounded border border-rose-500/20 text-rose-500 hover:bg-rose-500/5 disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <Trash2 size={10} className="shrink-0" /> Delete
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={addOpen} title="Add Personnel Note" onClose={() => setAddOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); addNote(); }} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Category</p>
            <select required value={addForm.category} onChange={(e) => setAddForm({ ...addForm, category: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option>General</option>
              <option>Performance</option>
              <option>Conduct</option>
              <option>Commendation</option>
              <option>Administrative</option>
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Content</p>
            <textarea required value={addForm.content} onChange={(e) => setAddForm({ ...addForm, content: e.target.value })} rows={4} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" placeholder="Enter note content…"></textarea>
          </div>
          <div className="flex items-center gap-2">
            <input type="checkbox" checked={addForm.is_private} onChange={(e) => setAddForm({ ...addForm, is_private: e.target.checked })} className="rounded border-purple-500 text-purple-500 focus:ring-purple-500" />
            <label className="text-[11px] text-slate-400 cursor-pointer">Private note (author and supervisors only)</label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setAddOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" disabled={!addForm.content.trim()} className="px-3 py-1.5 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white disabled:opacity-50">Create Note</button>
          </div>
        </form>
      </Modal>

      <Modal open={editOpen} title="Edit Personnel Note" onClose={() => setEditOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); updateNote(); }} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Category</p>
            <select required value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option>General</option>
              <option>Performance</option>
              <option>Conduct</option>
              <option>Commendation</option>
              <option>Administrative</option>
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Content</p>
            <textarea required value={editForm.content} onChange={(e) => setEditForm({ ...editForm, content: e.target.value })} rows={4} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50"></textarea>
          </div>
          <div className="flex items-center gap-2">
            <input type="checkbox" checked={editForm.is_private} onChange={(e) => setEditForm({ ...editForm, is_private: e.target.checked })} className="rounded border-purple-500 text-purple-500 focus:ring-purple-500" />
            <label className="text-[11px] text-slate-400 cursor-pointer">Private note</label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setEditOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" className="px-3 py-1.5 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white">Save Changes</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        title="Delete Personnel Note"
        message="Deleting this personnel note is permanent and will be recorded in the audit log."
        confirmLabel="Delete Note"
        danger
        onConfirm={deleteNote}
        onCancel={() => setDeleteConfirm(null)}
      />
    </div>
  );
}
