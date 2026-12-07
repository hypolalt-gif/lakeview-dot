import { useState } from 'react';
import { Link, Search, ArrowRight } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal } from '../../components/UI';

type ComparisonResult = {
  evidence_id: string;
  case_id: string;
  case_title: string;
  evidence_type: string;
  description: string;
  file_name?: string | null;
  file_size?: number | null;
  mime_type?: string | null;
  disk_hash?: string | null;
  added_by: number;
  created_at: string;
  access_count?: number;
  last_accessed_at?: string | null;
  has_file: boolean;
  is_restricted?: number;
  error?: string;
};

export function EvidenceComparison({ onMsg }: { onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [evidenceIds, setEvidenceIds] = useState<string>('');
  const [results, setResults] = useState<ComparisonResult[]>([]);
  const [identicalHashes, setIdenticalHashes] = useState<string[][]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);

  const handleCompare = async () => {
    const ids = evidenceIds.split(/[\s,]+/).filter(Boolean);
    if (ids.length < 2) {
      onMsg({ type: 'error', text: 'Enter at least two evidence IDs separated by commas or spaces.' });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.post('/api/oos/evidence/compare', { evidenceIds: ids });
      setResults(res.data.results || []);
      setIdenticalHashes(res.data.identicalHashes || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Comparison failed.');
      onMsg({ type: 'error', text: 'Failed to compare evidence.' });
    } finally {
      setLoading(false);
    }
  };

  const isIdentical = (evidenceId: string) => identicalHashes.some(group => group.includes(evidenceId));

  if (loading) return <LoadingBlock label="Comparing evidence…" />;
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
            <Link size={20} className="text-purple-400" /> Evidence Comparison Workspace
          </h2>
          <p className="text-xs text-slate-500 mt-1">Compare multiple evidence records by metadata, SHA-256 hash, and file properties. Identical hashes are highlighted.</p>
        </div>
        <div className="relative w-full max-w-md">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={evidenceIds}
            onChange={(e) => setEvidenceIds(e.target.value)}
            placeholder="Enter 2+ Evidence IDs (e.g. EVD-001, EVD-002)…"
            className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
          />
        </div>
        <button
          onClick={handleCompare}
          className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
        >
          <ArrowRight size={13} className="text-purple-300" /> Compare
        </button>
      </div>

      {results.length === 0 ? (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-12 text-center">
          <Link size={32} className="mx-auto mb-3 opacity-20 text-purple-500/30" />
          <p className="text-xs text-slate-500 uppercase tracking-wider">No comparison results</p>
          <p className="text-[10px] text-slate-600 mt-1">Enter two or more Evidence IDs above to compare metadata and hashes.</p>
        </div>
      ) : (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Comparing {results.length} evidence records
            </span>
            {identicalHashes.length > 0 && (
              <span className="px-2 py-0.5 rounded border text-[9px] font-bold text-rose-400 border-rose-500/20 bg-rose-500/5">
                {identicalHashes.length} identical hash group(s) detected
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider sticky top-0 bg-[#0a0a0f]">
                  <th className="p-3">Evidence ID</th>
                  <th className="p-3">Case</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Filename</th>
                  <th className="p-3 text-right">Size</th>
                  <th className="p-3 text-right">MIME</th>
                  <th className="p-3 text-right">SHA-256 Hash</th>
                  <th className="p-3 text-right">Hash Match</th>
                  <th className="p-3 text-right">Uploaded</th>
                  <th className="p-3">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-500/5">
                {results.map((r) => {
                  const identical = isIdentical(r.evidence_id);
                  const hashDisplay = r.disk_hash ? (
                    <span className="text-xs font-mono text-slate-300 truncate max-w-[120px]" title={r.disk_hash}>{r.disk_hash}</span>
                  ) : (
                    <span className="text-xs text-slate-500 font-mono">—</span>
                  );
                  return (
                    <tr key={r.evidence_id} className={`hover:bg-purple-500/5 transition-colors ${identical ? 'bg-rose-500/5 border-l-2 border-l-rose-400' : ''}`}>
                      <td className="p-3 font-mono text-slate-300">{r.evidence_id}</td>
                      <td className="p-3 text-sm text-slate-300">{r.case_id}</td>
                      <td className="p-3 text-sm">{r.evidence_type}</td>
                      <td className="p-3 text-sm text-slate-400 font-mono truncate max-w-[140px]" title={r.file_name || 'link-based'}>
                        {r.file_name || 'link-based'}
                      </td>
                      <td className="p-3 text-right text-sm font-mono text-slate-400">
                        {r.file_size ? (r.file_size < 1024 ? `${r.file_size} B` : r.file_size < 1024 * 1024 ? `${(r.file_size / 1024).toFixed(1)} KB` : `${(r.file_size / (1024 * 1024)).toFixed(2)} MB`) : '—'}
                      </td>
                      <td className="p-3 text-right text-[9px] text-slate-500 font-mono">{r.mime_type || '—'}</td>
                      <td className="p-3 text-right">{hashDisplay}</td>
                      <td className="p-3 text-right">
                        <span className={`text-[9px] font-bold ${identical ? 'text-rose-400' : r.disk_hash ? 'text-emerald-400' : 'text-slate-500'}`}>
                          {identical ? 'IDENTICAL HASH' : r.disk_hash ? 'Verified' : 'No Hash'}
                        </span>
                      </td>
                      <td className="p-3 text-sm text-slate-400 font-mono">{formatDateTime(r.created_at)}</td>
                      <td className="p-3 text-right text-sm text-slate-400">{r.access_count || 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {identicalHashes.length > 0 && (
            <div className="mt-4 p-3 rounded border border-rose-500/20 bg-rose-500/5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-400 mb-2">Identical Hash Groups</p>
              <p className="text-xs text-slate-600 mb-2">The following evidence records have identical SHA-256 hashes (same file content):</p>
              <div className="space-y-1">
                {identicalHashes.map((group, i) => (
                  <div key={i} className="p-2 rounded bg-[#050508]/30 border border-rose-500/10">
                    <span className="text-[10px] text-slate-500 font-mono">Group {i + 1}: </span>
                    <span className="text-sm text-slate-300 font-mono">{group.join(', ')}</span>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[10px] text-slate-500">Note: Identical hashes indicate identical file content, not identical filenames. Filenames alone are never used to determine identity.</p>
            </div>
          )}
        </div>
      )}

      <Modal open={compareOpen} title="Evidence Comparison" onClose={() => setCompareOpen(false)} maxWidth="max-w-3xl">
        <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">
          Select evidence records to compare. Enter Evidence IDs separated by commas or spaces.
          Original files are never modified during comparison.
        </p>
        <div className="flex justify-end">
          <button onClick={() => setCompareOpen(false)} className="px-4 py-2 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white">Close</button>
        </div>
      </Modal>
    </div>
  );
}