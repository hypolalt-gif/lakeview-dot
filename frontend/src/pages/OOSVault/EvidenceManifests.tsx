import { useState } from 'react';
import { FileText, Download, Search, ArrowRight } from 'lucide-react';
import { api, formatDateTime } from '../../lib/api';
import { AlertBanner, LoadingBlock } from '../../components/UI';

export function EvidenceManifests({ onMsg }: { onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [evidenceId, setEvidenceId] = useState<string>('');
  const [manifestResult, setManifestResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerateManifest = async () => {
    if (!evidenceId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/api/oos/evidence/manifest/${evidenceId}?format=csv`);
      setManifestResult(res.data);
      onMsg({ type: 'success', text: 'Evidence manifest generated.' });
    } catch (err: any) {
      setError(err.response?.data?.error || 'Manifest generation failed.');
      onMsg({ type: 'error', text: 'Failed to generate evidence manifest.' });
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadManifest = () => {
    if (!manifestResult?.downloadUrl) return;
    window.location.href = manifestResult.downloadUrl;
  };

  if (loading) return <LoadingBlock label="Generating manifest…" />;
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
            <FileText size={20} className="text-purple-400" /> Evidence Manifests
          </h2>
          <p className="text-xs text-slate-500 mt-1">Generate exportable evidence manifests with full chain-of-custody and verification data.</p>
        </div>
        <div className="relative w-full max-w-md">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={evidenceId}
            onChange={(e) => setEvidenceId(e.target.value)}
            placeholder="Enter Evidence ID (e.g. EVD-2024-001)…"
            className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 text-sm focus:outline-none focus:border-purple-500/50"
          />
        </div>
        <button
          onClick={handleGenerateManifest}
          className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] flex items-center gap-2"
        >
          <ArrowRight size={13} className="text-purple-300" /> Generate Manifest
        </button>
      </div>

      {!manifestResult ? (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-12 text-center">
          <FileText size={32} className="mx-auto mb-3 opacity-20 text-purple-500/30" />
          <p className="text-xs text-slate-500 uppercase tracking-wider">No manifest generated</p>
          <p className="text-[10px] text-slate-600 mt-1">Enter an Evidence ID above to generate a CSV manifest.</p>
        </div>
      ) : (
        <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
            <div className="p-4 rounded-lg border bg-[#050508]/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Manifest ID</p>
              <p className="font-mono text-sm text-slate-200">{manifestResult.manifest_id}</p>
            </div>
            <div className="p-4 rounded-lg border bg-[#050508]/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Format</p>
              <p className="text-sm text-slate-200 uppercase">{manifestResult.format}</p>
            </div>
            <div className="p-4 rounded-lg border bg-[#050508]/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Record Count</p>
              <p className="text-sm text-slate-200">{manifestResult.recordCount}</p>
            </div>
            <div className="p-4 rounded-lg border bg-[#050508]/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Generated</p>
              <p className="text-sm text-slate-200 font-mono">{formatDateTime(new Date().toISOString())}</p>
            </div>
          </div>

          <div className="bg-[#050508]/20 rounded-lg border border-purple-500/5 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-3">Manifest Contents</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-purple-500/10 text-slate-500 font-semibold uppercase tracking-wider">
                    <th className="p-3">Evidence ID</th>
                    <th className="p-3">Evidence Name</th>
                    <th className="p-3">Case</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">File Format</th>
                    <th className="p-3 text-right">File Size</th>
                    <th className="p-3 text-right">SHA-256 Hash</th>
                    <th className="p-3 text-right">Verification</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-purple-500/5">
                    <td className="p-3 font-mono text-slate-300">{evidenceId}</td>
                    <td className="p-3 text-sm text-slate-200">Evidence file</td>
                    <td className="p-3 text-sm text-slate-300">—</td>
                    <td className="p-3 text-sm">—</td>
                    <td className="p-3 text-sm text-slate-400">—</td>
                    <td className="p-3 text-right text-sm text-slate-400 font-mono">—</td>
                    <td className="p-3 text-xs font-mono text-slate-300 truncate max-w-[100px]">—</td>
                    <td className="p-3 text-sm text-slate-400">Pending</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleDownloadManifest}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-bold rounded flex items-center gap-2 shadow-[0_0_15px_rgba(128,0,128,0.3)]"
            >
              <Download size={14} className="text-purple-300" /> Download CSV
            </button>
            <button
              onClick={() => setManifestResult(null)}
              className="px-4 py-2 text-sm font-bold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5"
            >
              Generate New
            </button>
          </div>
        </div>
      )}
    </div>
  );
}