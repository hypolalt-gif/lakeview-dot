import { useEffect, useState } from 'react';
import { Download, Eye, FileText, FolderOpen, Image as ImageIcon, FileType, History, Shield, Upload, Video as VideoIcon } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal, StatCard } from '../../components/UI';

type OOSEvidence = {
  id: number;
  evidence_id: string;
  case_id: number;
  case_code?: string;
  case_title?: string;
  evidence_type: string;
  description: string;
  file_name?: string | null;
  file_size?: number | null;
  mime_type?: string | null;
  disk_hash?: string | null;
  added_by_name?: string | null;
  created_at?: string;
  access_count?: number;
  last_accessed_at?: string | null;
  has_file: boolean;
  download_url?: string | null;
};

export function OOSEvidenceVault({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [evidence, setEvidence] = useState<OOSEvidence[]>([]);
  const [cases, setCases] = useState<Array<{ case_id: string; title: string; id: number; assigned_agent_id?: number | null }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const [selectedEv, setSelectedEv] = useState<OOSEvidence | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [uploadForm, setUploadForm] = useState({ caseId: '', title: '', description: '', file: null as File | null });
  const [uploading, setUploading] = useState(false);
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/cases');
      const allCases = res.data as Array<{ id: number; case_id: string; title: string; assigned_agent_id?: number | null }>;
      setCases(allCases);

      const flat: OOSEvidence[] = [];
      for (const c of allCases) {
        const canSee = canReviewAll || !c.assigned_agent_id || c.assigned_agent_id === auth.employee?.id;
        if (!canSee) continue;
        try {
          const detail = await api.get(`/api/oos/cases/${c.case_id}`);
          const evList = detail.data.evidence || [];
          for (const ev of evList) {
            flat.push({
              ...ev,
              case_code: c.case_id,
              case_title: c.title,
              has_file: Boolean(ev.file_name),
              download_url: ev.file_name ? `/api/oos/evidence/${ev.evidence_id}/download` : null,
            } as OOSEvidence);
          }
        } catch {}
      }
      setEvidence(flat);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load evidence.');
      onMsg({ type: 'error', text: 'Failed to load evidence vault.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  const mimeCategory = (mime?: string | null) => {
    if (!mime) return 'other';
    if (mime.startsWith('image/')) return 'image';
    if (mime === 'application/pdf') return 'pdf';
    if (mime.startsWith('video/')) return 'video';
    if (mime.includes('word') || mime.includes('document')) return 'doc';
    if (mime.includes('excel') || mime.includes('spreadsheet')) return 'sheet';
    if (mime === 'application/zip') return 'zip';
    if (mime === 'text/plain') return 'text';
    return 'other';
  };

  const iconForCategory = (cat: string) => {
    switch (cat) {
      case 'image': return <ImageIcon size={14} className="text-blue-400" />;
      case 'pdf': return <FileType size={14} className="text-rose-400" />;
      case 'video': return <VideoIcon size={14} className="text-emerald-400" />;
      case 'doc': return <FileText size={14} className="text-blue-400" />;
      case 'sheet': return <FileText size={14} className="text-emerald-400" />;
      case 'zip': return <FileText size={14} className="text-slate-400" />;
      case 'text': return <FileText size={14} className="text-slate-400" />;
      default: return <FileText size={14} className="text-slate-500" />;
    }
  };

  function formatFileSize(bytes?: number | null) {
    if (!bytes) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadForm.file || !uploadForm.caseId) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', uploadForm.file);
      formData.append('description', uploadForm.title || uploadForm.file.name);
      formData.append('evidenceType', 'File');
      await api.post(`/api/oos/cases/${uploadForm.caseId}/evidence/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setUploadOpen(false);
      setUploadForm({ caseId: '', title: '', description: '', file: null });
      await loadData();
      onMsg({ type: 'success', text: 'Evidence uploaded successfully.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Upload failed.' });
    } finally {
      setUploading(false);
    }
  }

  async function loadMetadata(ev: OOSEvidence) {
    setSelectedEv(ev);
    setMeta(null);
    try {
      const res = await api.get(`/api/oos/evidence/${ev.evidence_id}/metadata`);
      setMeta(res.data);
      setMetaOpen(true);
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Could not load evidence metadata.' });
    }
  }

  if (loading) return <LoadingBlock label="Loading evidence vault…" />;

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
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><Shield size={18} className="text-purple-400" /> Evidence Vault</h2>
          <p className="text-[10px] text-slate-500 mt-1">Secure evidence storage — all files are access-controlled and integrity-verified.</p>
        </div>
        <button
          onClick={() => setUploadOpen(true)}
          className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold rounded flex items-center gap-2"
        >
          <Upload size={12} /> Upload File
        </button>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <StatCard label="Total Evidence" value={evidence.length} icon={FolderOpen} accent="slate" />
          <StatCard label="With Files" value={evidence.filter(e => e.has_file).length} icon={FileText} accent="blue" />
          <StatCard label="Images" value={evidence.filter(e => mimeCategory(e.mime_type) === 'image').length} icon={ImageIcon} />
          <StatCard label="Downloads Logged" value={evidence.reduce((sum, e) => sum + (e.access_count || 0), 0)} icon={Download} accent="emerald" />
        </div>
      </div>

      <div className="space-y-2">
        {evidence.length === 0 ? (
          <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-6 text-center">
            <Shield size={28} className="mx-auto mb-2 opacity-15 text-purple-500/40" />
            <p className="text-[10px] text-slate-500 uppercase tracking-wider">No evidence in the vault</p>
            <p className="text-[10px] text-slate-600 mt-1">Upload case evidence to begin building the investigation record.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="p-2.5">Evidence ID</th>
                  <th className="p-2.5">Case</th>
                  <th className="p-2.5">Description</th>
                  <th className="p-2.5">Type</th>
                  <th className="p-2.5">File</th>
                  <th className="p-2.5 text-right">Size</th>
                  <th className="p-2.5 text-right">Access</th>
                  <th className="p-2.5">Uploaded</th>
                  <th className="p-2.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {evidence.map((ev) => {
                  const cat = mimeCategory(ev.mime_type);
                  return (
                    <tr key={ev.evidence_id} className="border-b border-purple-500/5 hover:bg-purple-500/5 transition-colors group">
                      <td className="p-2.5 font-mono text-slate-300">{ev.evidence_id}</td>
                      <td className="p-2.5 text-[10px] text-slate-300">{ev.case_code}</td>
                      <td className="p-2.5 text-[10px] text-slate-200">{ev.description || '(no description)'}</td>
                      <td className="p-2.5 text-[10px]">{ev.evidence_type}</td>
                      <td className="p-2.5">
                        <div className="flex items-center gap-1.5">
                          {iconForCategory(cat)}
                          <span className="text-[10px] text-slate-400 font-mono truncate max-w-[100px]" title={ev.file_name || 'link-based'}>
                            {ev.file_name || 'link-based'}
                          </span>
                        </div>
                      </td>
                      <td className="p-2.5 text-right text-[10px] font-mono text-slate-400">{formatFileSize(ev.file_size)}</td>
                      <td className="p-2.5 text-right text-[10px] text-slate-400">{ev.access_count || 0}</td>
                      <td className="p-2.5 text-[10px] text-slate-400">{formatDateTime(ev.created_at)}</td>
                      <td className="p-2.5">
                        <div className="flex items-center gap-1">
                          {ev.has_file && ev.download_url && (
                            <a href={ev.download_url} target="_blank" rel="noreferrer" className="p-1 rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5 hover:text-purple-300 transition-all" title="Download">
                              <Download size={10} />
                            </a>
                          )}
                          <button onClick={() => loadMetadata(ev)} className="p-1 rounded border border-purple-500/20 text-slate-400 hover:border-purple-500 hover:text-purple-400 transition-all" title="Metadata & History">
                            <History size={10} />
                          </button>
                          {(cat === 'image' || cat === 'pdf') && (
                            <button onClick={() => { setSelectedEv(ev); setPreviewOpen(true); }} className="p-1 rounded border border-purple-500/20 text-slate-400 hover:border-purple-500 hover:text-purple-400 transition-all" title="Preview">
                              <Eye size={10} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={uploadOpen} title="Upload Evidence File" onClose={() => setUploadOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={handleUpload} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Case *</p>
            <select required value={uploadForm.caseId} onChange={(e) => setUploadForm({ ...uploadForm, caseId: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">Select an OOS case…</option>
              {cases.map((c) => (
                <option key={c.case_id} value={c.case_id}>{c.case_id} — {c.title}</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Evidence Title / Description *</p>
            <input required value={uploadForm.title} onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })} placeholder="e.g. CCTV footage from entrance" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Select File *</p>
            <input type="file" required onChange={(e) => {
              if (e.target.files?.[0]) setUploadForm({ ...uploadForm, file: e.target.files[0] });
            }} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-400 focus:outline-none focus:border-purple-500/50" />
            <p className="text-[10px] text-slate-500 mt-1">Max 50 MB. Supported: images, video, PDF, documents, ZIP.</p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setUploadOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" disabled={uploading || !uploadForm.file || !uploadForm.caseId} className="px-3 py-1.5 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white disabled:opacity-50">
              {uploading ? 'Uploading…' : 'Upload Evidence'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={previewOpen} title={`Preview: ${selectedEv?.file_name || selectedEv?.evidence_id}`} onClose={() => { setPreviewOpen(false); setSelectedEv(null); }} maxWidth="max-w-2xl">
        {selectedEv && (
          <div className="flex flex-col items-center gap-3 p-3">
            <div className="w-full max-w-lg aspect-video bg-black rounded-lg border border-purple-500/20 flex items-center justify-center overflow-hidden relative">
              {selectedEv.mime_type?.startsWith('image/') && selectedEv.download_url ? (
                <img src={selectedEv.download_url} alt="Evidence preview" className="max-w-full max-h-full object-contain" />
              ) : (
                <div className="flex flex-col items-center gap-2 text-slate-500">
                  <FileType size={36} className="opacity-30" />
                  <p className="text-[10px]">Preview not available for this file type. Download to view.</p>
                </div>
              )}
            </div>
            <div className="w-full">
              <p className="font-bold text-sm text-white">{selectedEv.file_name}</p>
              <p className="text-[10px] text-slate-500">{selectedEv.mime_type} • {formatFileSize(selectedEv.file_size)}</p>
              <div className="mt-3 flex gap-2">
                {selectedEv.download_url && (
                  <a href={selectedEv.download_url} target="_blank" rel="noreferrer" className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-sm font-bold rounded flex items-center gap-2">
                    <Download size={12} /> Download File
                  </a>
                )}
                <button onClick={() => loadMetadata(selectedEv)} className="px-3 py-1.5 text-sm font-bold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5 flex items-center gap-2">
                  <History size={12} /> View History
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={metaOpen} title={`Evidence Metadata: ${meta?.evidence_id || selectedEv?.evidence_id}`} onClose={() => { setMetaOpen(false); setMeta(null); }} maxWidth="max-w-lg">
        {meta && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Evidence ID</p>
                <p className="font-mono text-[11px] text-slate-200">{meta.evidence_id}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Case</p>
                <p className="text-[11px] text-slate-200">{meta.case_id}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Type</p>
                <p className="text-[11px] text-slate-200">{meta.evidence_type}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">MIME Type</p>
                <p className="text-[11px] text-slate-200">{meta.mime_type || '—'}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">File Size</p>
                <p className="text-[11px] text-slate-200 font-mono">{formatFileSize(meta.file_size)}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Disk Hash (SHA-256)</p>
                <p className="text-[10px] font-mono text-slate-300 truncate" title={meta.disk_hash}>{meta.disk_hash || '—'}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Uploaded By</p>
                <p className="text-[11px] text-slate-200">{meta.added_by_name || 'Unknown'}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Uploaded At</p>
                <p className="text-[11px] text-slate-200 font-mono">{formatDateTime(meta.created_at)}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Access Count</p>
                <p className="text-[11px] text-slate-200">{meta.access_count || 0}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Last Accessed</p>
                <p className="text-[11px] text-slate-200 font-mono">{formatDateTime(meta.last_accessed_at)}</p>
              </div>
            </div>

            <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-2">Access History</p>
              {meta.access_history.length === 0 ? (
                <p className="text-[10px] text-slate-500 text-center py-3">No access history recorded.</p>
              ) : (
                <div className="space-y-1.5">
                  {meta.access_history.map((log: any) => (
                    <div key={`${log.action}-${log.created_at}`} className="p-1.5 rounded border border-purple-500/5 bg-[#050508]/20">
                      <div className="flex justify-between items-center mb-0.5">
                        <span className="text-[9px] font-bold text-purple-300 uppercase tracking-wider">{log.action}</span>
                        <span className="text-[10px] text-slate-500 font-mono">{formatDateTime(log.created_at)}</span>
                      </div>
                      <p className="text-[10px] text-slate-400">Accessed by: {log.accessed_by_name || 'Unknown'}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
