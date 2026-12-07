import { useEffect, useState } from 'react';
import { ClipboardList, FileText, FolderOpen, Shield } from 'lucide-react';
import { api, formatDateOnly } from '../../lib/api';
import { AlertBanner, LoadingBlock, Modal, StatCard, StatusBadge } from '../../components/UI';

type InvestigationReport = {
  id: number;
  report_id: string;
  case_id: number;
  case_code?: string;
  case_title?: string;
  author_id?: number;
  author_name?: string | null;
  findings: string;
  recommendation?: string | null;
  status: string;
  reviewed_by?: number | null;
  reviewer_name?: string | null;
  review_notes?: string | null;
  created_at?: string;
};

export function OOSReports({ auth, refreshSignal, onMsg }: { auth: any; refreshSignal: number; onMsg: (m: { type: 'success' | 'error'; text: string }) => void }) {
  const [reports, setReports] = useState<InvestigationReport[]>([]);
  const [cases, setCases] = useState<Array<{ case_id: string; title: string; id: number; assigned_agent_id?: number | null }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportForm, setReportForm] = useState({ caseId: '', findings: '', recommendation: '' });
  const [submitting, setSubmitting] = useState(false);
  const p = auth?.permissions;
  const canReviewAll = Boolean(p?.canReviewOOS || p?.isExecutive);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/api/oos/cases');
      const allCases = res.data as Array<{ id: number; case_id: string; title: string; assigned_agent_id?: number | null }>;
      setCases(allCases);

      const flat: InvestigationReport[] = [];
      for (const c of allCases) {
        const canSee = canReviewAll || !c.assigned_agent_id || c.assigned_agent_id === auth.employee?.id;
        if (!canSee) continue;
        try {
          const detail = await api.get(`/api/oos/cases/${c.case_id}`);
          const repList = detail.data.reports || [];
          for (const r of repList) {
            flat.push({ ...r, case_code: c.case_id, case_title: c.title } as InvestigationReport);
          }
        } catch {}
      }
      flat.sort((a, b) => {
        const da = new Date(a.created_at || 0).getTime();
        const db = new Date(b.created_at || 0).getTime();
        return db - da;
      });
      setReports(flat);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Unable to load reports.');
      onMsg({ type: 'error', text: 'Failed to load investigation reports.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [refreshSignal]);

  async function createReport() {
    if (!reportForm.caseId || !reportForm.findings.trim()) return;
    setSubmitting(true);
    try {
      await api.post(`/api/oos/cases/${reportForm.caseId}/reports`, {
        findings: reportForm.findings,
        recommendation: reportForm.recommendation,
      });
      setReportOpen(false);
      setReportForm({ caseId: '', findings: '', recommendation: '' });
      await loadData();
      onMsg({ type: 'success', text: 'Investigation report submitted.' });
    } catch (err: any) {
      onMsg({ type: 'error', text: err.response?.data?.error || 'Failed to submit report.' });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading investigation reports…" />;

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
          <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><ClipboardList size={18} className="text-purple-400" /> Investigation Reports</h2>
          <p className="text-[10px] text-slate-500 mt-1">Formal findings and recommendations tied to OOS cases. Reports created through any channel share the same backend records.</p>
        </div>
        <button
          onClick={() => setReportOpen(true)}
          className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold rounded flex items-center gap-2"
        >
          <FileText size={12} /> New Report
        </button>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <StatCard label="Total Reports" value={reports.length} icon={ClipboardList} accent="slate" />
          <StatCard label="Submitted" value={reports.filter(r => r.status === 'Submitted').length} icon={FileText} accent="orange" />
          <StatCard label="Reviewed" value={reports.filter(r => r.status !== 'Submitted').length} icon={Shield} accent="emerald" />
          <StatCard label="Cases" value={new Set(reports.map(r => r.case_code)).size} icon={FolderOpen} />
        </div>
      </div>

      <div className="space-y-2">
        {reports.length === 0 ? (
          <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-6 text-center">
            <Shield size={28} className="mx-auto mb-2 opacity-15 text-purple-500/40" />
            <p className="text-[10px] text-slate-500 uppercase tracking-wider">No investigation reports</p>
            <p className="text-[10px] text-slate-600 mt-1">Submit your first report from an open OOS case.</p>
          </div>
        ) : (
          reports.map((r) => (
            <div key={r.report_id} className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3 hover:border-purple-500/30 transition-all">
              <div className="flex flex-wrap justify-between items-start gap-2 mb-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-bold text-[10px] text-purple-400">{r.report_id}</span>
                  <StatusBadge status={r.status} />
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-slate-500 font-mono">{formatDateOnly(r.created_at)}</p>
                </div>
              </div>
              <div className="mb-1.5">
                <h4 className="font-bold text-[11px] text-white">{r.case_code} — {r.case_title}</h4>
                <p className="text-slate-500 text-[10px] mt-0.5">Report by {r.author_name || 'Unknown'} {r.reviewer_name ? `• Reviewed by ${r.reviewer_name}` : ''}</p>
              </div>
              <div className="bg-[#050508]/30 rounded-lg border border-purple-500/5 p-2.5 mb-2">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">Findings</p>
                <p className="text-[10px] text-slate-300">{r.findings}</p>
                {r.recommendation && (
                  <div className="mt-1.5 pt-1.5 border-t border-purple-500/5">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">Recommendation</p>
                    <p className="text-[10px] text-slate-300">{r.recommendation}</p>
                  </div>
                )}
              </div>
              <div className="text-[10px] text-slate-500">
                Case ID: {r.case_id} • Author ID: {r.author_id || '—'} {r.review_notes ? ` • Review notes: ${r.review_notes}` : ''}
              </div>
            </div>
          ))
        )}
      </div>

      <Modal open={reportOpen} title="Submit Investigation Report" onClose={() => setReportOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => { e.preventDefault(); createReport(); }} className="space-y-3 text-sm">
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Case *</p>
            <select required value={reportForm.caseId} onChange={(e) => setReportForm({ ...reportForm, caseId: e.target.value })} className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50">
              <option value="">Select an OOS case…</option>
              {cases.map((c) => (
                <option key={c.case_id} value={c.case_id}>{c.case_id} — {c.title}</option>
              ))}
            </select>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Findings *</p>
            <textarea required rows={4} value={reportForm.findings} onChange={(e) => setReportForm({ ...reportForm, findings: e.target.value })} placeholder="Detailed investigation findings…" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div>
            <p className="font-bold uppercase text-slate-500 text-[9px] mb-1.5">Recommendation</p>
            <input value={reportForm.recommendation} onChange={(e) => setReportForm({ ...reportForm, recommendation: e.target.value })} placeholder="Recommended action or outcome" className="w-full p-2 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setReportOpen(false)} className="px-3 py-1.5 text-sm font-semibold rounded border border-purple-500/20 text-purple-400 hover:bg-purple-500/5">Cancel</button>
            <button type="submit" disabled={submitting} className="px-3 py-1.5 text-sm font-bold rounded bg-purple-600 hover:bg-purple-500 text-white disabled:opacity-50">
              {submitting ? 'Submitting…' : 'Submit Report'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
