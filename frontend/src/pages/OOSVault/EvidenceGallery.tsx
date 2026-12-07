import { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon, FileType, Shield, Download, Search, Grid, List, ChevronRight } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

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
  is_restricted?: number;
};

type FilterState = {
  search: string;
  caseFilter: string;
  categoryFilter: string;
  classificationFilter: string;
  uploaderFilter: string;
  dateFilter: string;
  verificationFilter: string;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  view: 'grid' | 'table';
  page: number;
  pageSize: number;
};

const MIME_CATEGORY = (mime?: string | null) => {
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

export function EvidenceGallery({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [evidence, setEvidence] = useState<OOSEvidence[]>([]);
  const [uploaders, setUploaders] = useState<Array<{ id: number; display_name: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterState>({
    search: '', caseFilter: 'all', categoryFilter: 'all', classificationFilter: 'all',
    uploaderFilter: 'all', dateFilter: 'all', verificationFilter: 'all',
    sortBy: 'created_at', sortDir: 'desc', view: 'table', page: 1, pageSize: 20
  });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [selectedEv, setSelectedEv] = useState<OOSEvidence | null>(null);
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/cases');
      const allCases = res.data as Array<{ id: number; case_id: string; title: string; assigned_agent_id?: number | null }>;

      const flat: OOSEvidence[] = [];
      const uploaderSet = new Map<number, string>();
      for (const c of allCases) {
        const canSee = canReviewAll || !c.assigned_agent_id || c.assigned_agent_id === auth.employee?.id;
        if (!canSee) continue;
        try {
          const detail = await api.get(`/api/oos/cases/${c.case_id}`);
          const evList = detail.data.evidence || [];
          for (const ev of evList) {
            if (ev.added_by) uploaderSet.set(ev.added_by, ev.added_by_name || 'Unknown');
            flat.push({
              ...ev,
              case_code: c.case_id,
              case_title: c.title,
              has_file: Boolean(ev.file_path),
              download_url: ev.file_path ? `/api/oos/evidence/${ev.evidence_id}/download` : null
            } as OOSEvidence);
          }
        } catch {}
      }
      setEvidence(flat);
      setUploaders(Array.from(uploaderSet.entries()).map(([id, name]) => ({ id, display_name: name })));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load evidence gallery.');
      onMsg({ type: 'error', text: 'Failed to load evidence gallery.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [refreshSignal]);

  const filtered = evidence.filter((ev) => {
    const matchesSearch = !filter.search ||
      ev.evidence_id.toLowerCase().includes(filter.search.toLowerCase()) ||
      (ev.description || '').toLowerCase().includes(filter.search.toLowerCase()) ||
      (ev.file_name || '').toLowerCase().includes(filter.search.toLowerCase());
    const matchesCase = filter.caseFilter === 'all' || ev.case_code === filter.caseFilter;
    const matchesCategory = filter.categoryFilter === 'all' || ev.evidence_type === filter.categoryFilter;
    const matchesClassification = filter.classificationFilter === 'all' ||
      (filter.classificationFilter === 'restricted') === Boolean(ev.is_restricted);
    const matchesUploader = filter.uploaderFilter === 'all' || String(ev.added_by_name) === filter.uploaderFilter;
    const now = new Date();
    const matchDate = () => {
      if (filter.dateFilter === 'all') return true;
      const d = new Date(ev.created_at || 0);
      if (filter.dateFilter === 'today') return d.toDateString() === now.toDateString();
      if (filter.dateFilter === 'week') return now.getTime() - d.getTime() <= 7 * 24 * 60 * 60 * 1000;
      if (filter.dateFilter === 'month') return now.getTime() - d.getTime() <= 30 * 24 * 60 * 60 * 1000;
      return true;
    };
    const matchesVerification = filter.verificationFilter === 'all' ||
      (filter.verificationFilter === 'verified') === Boolean(ev.disk_hash);
    return matchesSearch && matchesCase && matchesCategory && matchesClassification &&
      matchesUploader && matchDate() && matchesVerification;
  });

  const sorted = [...filtered].sort((a, b) => {
    const aVal = a[filter.sortBy as keyof OOSEvidence] || '';
    const bVal = b[filter.sortBy as keyof OOSEvidence] || '';
    const cmp = String(aVal).localeCompare(String(bVal));
    return filter.sortDir === 'asc' ? cmp : -cmp;
  });

  const totalPages = Math.ceil(sorted.length / filter.pageSize) || 1;
  const paged = sorted.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize);

  const categories = [...new Set(evidence.map(e => e.evidence_type).filter(Boolean))];
  const caseOptions = [...new Set(evidence.map(e => e.case_code).filter(Boolean))];

  const iconForCategory = (cat: string) => {
    const c = MIME_CATEGORY(cat);
    switch (c) {
      case 'image': return <ImageIcon size={14} className="text-blue-400" />;
      case 'pdf': return <FileType size={14} className="text-rose-400" />;
      case 'video': return <FileText size={14} className="text-emerald-400" />;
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

  if (loading) return <LoadingBlock label="Loading evidence gallery…" />;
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
            <Shield size={20} className="text-purple-400" /> Evidence Gallery
          </h2>
          <p className="text-xs text-slate-500 mt-1">Interactive forensic evidence review — grid and table views with advanced filtering.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setFilter({ ...filter, view: 'table' })}
            className={`px-3 py-1.5 rounded border text-[10px] font-bold ${filter.view === 'table' ? 'bg-purple-600 border-purple-500 text-white' : 'border-purple-500/20 text-slate-400 hover:border-purple-500'}`}
          >
            <List size={12} className="mr-1" /> Table
          </button>
          <button
            onClick={() => setFilter({ ...filter, view: 'grid' })}
            className={`px-3 py-1.5 rounded border text-[10px] font-bold ${filter.view === 'grid' ? 'bg-purple-600 border-purple-500 text-white' : 'border-purple-500/20 text-slate-400 hover:border-purple-500'}`}
          >
            <Grid size={12} className="mr-1" /> Grid
          </button>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={filter.search}
              onChange={(e) => setFilter({ ...filter, search: e.target.value, page: 1 })}
              placeholder="Search by evidence ID, description, or filename…"
              className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
            />
          </div>
          <select
            value={filter.caseFilter}
            onChange={(e) => setFilter({ ...filter, caseFilter: e.target.value, page: 1 })}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Cases</option>
            {caseOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={filter.categoryFilter}
            onChange={(e) => setFilter({ ...filter, categoryFilter: e.target.value, page: 1 })}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={filter.classificationFilter}
            onChange={(e) => setFilter({ ...filter, classificationFilter: e.target.value, page: 1 })}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Classifications</option>
            <option value="restricted">Restricted</option>
            <option value="unrestricted">Unrestricted</option>
          </select>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <select
            value={filter.uploaderFilter}
            onChange={(e) => setFilter({ ...filter, uploaderFilter: e.target.value, page: 1 })}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Uploaders</option>
            {uploaders.map((u) => (
              <option key={u.id} value={String(u.id)}>{u.display_name}</option>
            ))}
          </select>
          <select
            value={filter.dateFilter}
            onChange={(e) => setFilter({ ...filter, dateFilter: e.target.value, page: 1 })}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Dates</option>
            <option value="today">Today</option>
            <option value="week">Past 7 Days</option>
            <option value="month">Past 30 Days</option>
          </select>
          <select
            value={filter.verificationFilter}
            onChange={(e) => setFilter({ ...filter, verificationFilter: e.target.value, page: 1 })}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="all">All Verification</option>
            <option value="verified">Hash Verified</option>
            <option value="unverified">Not Verified</option>
          </select>
          <select
            value={filter.sortBy}
            onChange={(e) => setFilter({ ...filter, sortBy: e.target.value as any, page: 1 })}
            className="pl-4 pr-10 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50 appearance-none"
          >
            <option value="created_at">Upload Date</option>
            <option value="evidence_id">Evidence ID</option>
            <option value="file_name">Filename</option>
            <option value="file_size">File Size</option>
            <option value="access_count">Access Count</option>
          </select>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Showing {paged.length} of {filtered.length} evidence records
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-slate-500">Sort:</span>
            <span className="text-[10px] font-bold text-purple-400">{filter.sortDir === 'asc' ? '↑' : '↓'} {filter.sortBy.replace('_', ' ')}</span>
          </div>
        </div>

        {filter.view === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                  <th className="p-3">Evidence ID</th>
                  <th className="p-3">Case</th>
                  <th className="p-3">Description</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Classification</th>
                  <th className="p-3">File</th>
                  <th className="p-3 text-right">Size</th>
                  <th className="p-3 text-right">Access</th>
                  <th className="p-3 text-right">Verification</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-500/5">
                {paged.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-500 text-xs">
                      <Shield size={32} className="mx-auto mb-3 opacity-20" />
                      <p>No evidence matching filters.</p>
                    </td>
                  </tr>
                ) : (
                  paged.map((ev) => {
                    return (
                      <tr key={ev.evidence_id} className="hover:bg-purple-500/5 transition-colors group">
                        <td className="p-3 font-mono text-slate-300">{ev.evidence_id}</td>
                        <td className="p-3 text-sm text-slate-300">{ev.case_code}</td>
                        <td className="p-3 text-sm text-slate-200 truncate max-w-[200px]" title={ev.description || ''}>{ev.description || '(no description)'}</td>
                        <td className="p-3 text-sm">{ev.evidence_type}</td>
                        <td className="p-3">
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${ev.is_restricted ? 'text-rose-400 border-rose-500/20 bg-rose-500/5' : 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5'}`}>
                            {ev.is_restricted ? 'Restricted' : 'Unrestricted'}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            {iconForCategory(ev.mime_type || 'other')}
                            <span className="text-sm text-slate-400 font-mono truncate max-w-[120px]" title={ev.file_name || 'link-based'}>
                              {ev.file_name || 'link-based'}
                            </span>
                          </div>
                        </td>
                        <td className="p-3 text-right text-sm font-mono text-slate-400">{formatFileSize(ev.file_size)}</td>
                        <td className="p-3 text-right text-sm text-slate-400">{ev.access_count || 0}</td>
                        <td className="p-3 text-right text-sm">
                          <span className={`text-[9px] font-bold ${ev.disk_hash ? 'text-emerald-400' : 'text-slate-500'}`}>
                            {ev.disk_hash ? 'Verified' : 'Not Verified'}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-1.5">
                            {ev.has_file && ev.download_url && (
                              <a href={ev.download_url} target="_blank" rel="noreferrer" className="p-1.5 rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5 hover:text-purple-300 transition-all" title="Download">
                                <Download size={12} />
                              </a>
                            )}
                            <button onClick={() => { setSelectedEv(ev); setPreviewOpen(true); }} className="p-1.5 rounded border border-purple-500/20 text-slate-400 hover:border-purple-500 hover:text-purple-400 transition-all" title="Preview">
                              <ChevronRight size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {paged.length === 0 ? (
              <div className="col-span-full p-8 text-center text-slate-500 text-xs">
                <Shield size={32} className="mx-auto mb-3 opacity-20" />
                <p>No evidence matching filters.</p>
              </div>
            ) : (
              paged.map((ev) => (
                <div key={ev.evidence_id} className="bg-[#050508]/30 border border-purple-500/10 rounded-xl p-3 hover:bg-purple-500/5 transition-colors group cursor-pointer" onClick={() => { setSelectedEv(ev); setPreviewOpen(true); }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono font-bold text-[10px] text-purple-300">{ev.evidence_id}</span>
                    <span className={`text-[9px] font-bold ${ev.is_restricted ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {ev.is_restricted ? 'R' : 'U'}
                    </span>
                  </div>
                  <div className="h-24 bg-black rounded-lg border border-purple-500/20 flex items-center justify-center overflow-hidden mb-2 relative">
                    {ev.mime_type?.startsWith('image/') && ev.download_url ? (
                      <img src={ev.download_url} alt="Evidence" className="max-w-full max-h-full object-contain" />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-500">
                        {iconForCategory(ev.mime_type || 'other')}
                        <span className="text-[9px]">{MIME_CATEGORY(ev.mime_type || 'other').toUpperCase()}</span>
                      </div>
                    )}
                  </div>
                  <p className="text-xs font-bold text-slate-200 truncate" title={ev.file_name || 'link-based'}>
                    {ev.file_name || 'link-based evidence'}
                  </p>
                  <p className="text-[9px] text-slate-500 truncate" title={ev.description || ''}>
                    {ev.description || '(no description)'}
                  </p>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[9px] text-slate-400 font-mono">{formatFileSize(ev.file_size)}</span>
                    <span className={`text-[9px] font-bold ${ev.disk_hash ? 'text-emerald-400' : 'text-slate-500'}`}>
                      {ev.disk_hash ? '✓ Verified' : '⚠ Unverified'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setFilter({ ...filter, page: Math.max(1, filter.page - 1) })}
                disabled={filter.page === 1}
                className="px-3 py-1.5 rounded border border-purple-500/20 text-[10px] font-bold text-slate-400 disabled:opacity-30 hover:border-purple-500"
              >
                Prev
              </button>
              <span className="text-[10px] text-slate-500 font-mono">Page {filter.page} of {totalPages}</span>
              <button
                onClick={() => setFilter({ ...filter, page: Math.min(totalPages, filter.page + 1) })}
                disabled={filter.page === totalPages}
                className="px-3 py-1.5 rounded border border-purple-500/20 text-[10px] font-bold text-slate-400 disabled:opacity-30 hover:border-purple-500"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <Modal open={previewOpen} title={`Evidence: ${selectedEv?.evidence_id}`} onClose={() => { setPreviewOpen(false); setSelectedEv(null); }} maxWidth="max-w-2xl">
        {selectedEv && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {iconForCategory(selectedEv.mime_type || 'other')}
                <span className="font-bold text-sm text-slate-200">{selectedEv.file_name || 'link-based'}</span>
              </div>
              <span className={`text-[9px] font-bold ${selectedEv.is_restricted ? 'text-rose-400' : 'text-emerald-400'}`}>
                {selectedEv.is_restricted ? 'RESTRICTED' : 'UNRESTRICTED'}
              </span>
            </div>
            <div className="bg-[#050508]/30 border border-purple-500/10 rounded-lg p-3">
              {selectedEv.mime_type?.startsWith('image/') && selectedEv.download_url ? (
                <img src={selectedEv.download_url} alt="Evidence preview" className="max-w-full max-h-64 object-contain rounded bg-black" />
              ) : (
                <div className="flex flex-col items-center gap-2 py-6 text-slate-500">
                  <FileType size={48} className="opacity-30" />
                  <p>Preview not available for this file type.</p>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Case</p>
                <p className="text-sm text-slate-200">{selectedEv.case_code}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Category</p>
                <p className="text-sm text-slate-200">{selectedEv.evidence_type}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Size</p>
                <p className="text-sm text-slate-200 font-mono">{formatFileSize(selectedEv.file_size)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Verification</p>
                <p className={`text-sm ${selectedEv.disk_hash ? 'text-emerald-400' : 'text-slate-500'} font-mono`}>
                  {selectedEv.disk_hash ? 'Hash Verified' : 'Not Verified'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Uploaded</p>
                <p className="text-sm text-slate-200 font-mono">{formatDateTime(selectedEv.created_at)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Access Count</p>
                <p className="text-sm text-slate-200">{selectedEv.access_count || 0}</p>
              </div>
            </div>
            <div className="flex gap-2">
              {selectedEv.has_file && selectedEv.download_url && (
                <a href={selectedEv.download_url} target="_blank" rel="noreferrer" className="flex-1 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-bold rounded text-center">
                  <Download size={14} className="mr-2" /> Download File
                </a>
              )}
              <button onClick={() => setPreviewOpen(false)} className="flex-1 px-4 py-2 text-sm font-bold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5 text-center">Close</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}