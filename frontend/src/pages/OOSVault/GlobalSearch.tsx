import { useEffect, useState } from 'react';
import { FileText, FolderOpen, Shield, Users, GraduationCap } from 'lucide-react';
import { api } from '../../lib/api';
import { SearchInput, EmptyState } from '../../components/UI';

type SearchResult = {
  id: string;
  type: 'case' | 'report' | 'personnel' | 'training';
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  accent: 'purple' | 'emerald' | 'blue' | 'rose' | 'orange' | 'slate';
  link: string;
  matchScore: number;
};

const TYPE_LABELS: Record<string, string> = {
  case: 'OOS Case',
  report: 'Investigation Report',
  personnel: 'OOS Personnel',
  training: 'Training Record'
};

export function GlobalSearch({
  query,
  onChange,
  onClear,
  auth
}: {
  query: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClear: () => void;
  auth: any;
}) {
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const p = auth?.permissions;
  const isOOS = Boolean(p?.isOOS || p?.isExecutive);
  const canReview = Boolean(p?.canReviewOOS || p?.isExecutive);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }
    search(query);
  }, [query]);

  async function search(q: string) {
    if (!q.trim()) return;
    setLoading(true);
    const term = q.toLowerCase();
    const found: SearchResult[] = [];

    try {
      // Search OOS cases (investigations)
      if (isOOS) {
        try {
          const res = await api.get('/api/oos/cases');
          const cases = res.data || [];
          for (const c of cases) {
            const canSee = canReview || !c.assigned_agent_id || c.assigned_agent_id === auth.employee?.id;
            if (!canSee) continue;
            const haystack = `${c.case_id} ${c.title} ${c.subject_employee_name || ''}`.toLowerCase();
            if (haystack.includes(term)) {
              found.push({
                id: c.case_id,
                type: 'case',
                title: c.case_id,
                subtitle: c.title || 'Untitled Case',
                icon: FolderOpen,
                accent: 'purple',
                link: `/portal/oos?tab=investigations&case=${c.case_id}`,
                matchScore: haystack.startsWith(term) ? 2 : 1
              });
            }
          }
        } catch {}
      }

      // Search OOS members (personnel directory)
      if (isOOS) {
        try {
          const res = await api.get('/api/oos/members');
          const data = res.data;
          const members = data && data.members ? data.members : Array.isArray(data) ? data : [];
          for (const m of members) {
            const haystack = `${m.display_name} ${m.employee_id || ''} ${m.oos_role || ''}`.toLowerCase();
            if (haystack.includes(term)) {
              found.push({
                id: String(m.id),
                type: 'personnel',
                title: m.display_name,
                subtitle: `${m.employee_id || '—'} • ${m.oos_role || 'Agent'}`,
                icon: Users,
                accent: 'blue',
                link: `/portal/oos?tab=directory&member=${m.id}`,
                matchScore: haystack.startsWith(term) ? 2 : 1
              });
            }
          }
        } catch {}
      }

      // Search investigation reports (via cases)
      if (isOOS) {
        try {
          const res = await api.get('/api/oos/cases');
          const cases = res.data || [];
          for (const c of cases) {
            const canSee = canReview || !c.assigned_agent_id || c.assigned_agent_id === auth.employee?.id;
            if (!canSee) continue;
            try {
              const detail = await api.get(`/api/oos/cases/${c.case_id}`);
              const reports = detail.data.reports || [];
              for (const r of reports) {
                const haystack = `${r.report_id} ${r.findings || ''} ${r.author_name || ''}`.toLowerCase();
                if (haystack.includes(term)) {
                  found.push({
                    id: r.report_id,
                    type: 'report',
                    title: r.report_id,
                    subtitle: `Case ${c.case_id} • ${r.status}`,
                    icon: FileText,
                    accent: 'emerald',
                    link: `/portal/oos?tab=reports&report=${r.report_id}`,
                    matchScore: haystack.startsWith(term) ? 2 : 1
                  });
                }
              }
            } catch {}
          }
        } catch {}
      }

      // Search training records (FTO)
      try {
        const res = await api.get('/api/fto/my');
        const records = res.data.records || [];
        for (const r of records) {
          const haystack = `${r.record_id} ${r.stage} ${r.notes || ''} ${r.topic || ''}`.toLowerCase();
          if (haystack.includes(term)) {
            found.push({
              id: r.record_id,
              type: 'training',
              title: r.record_id,
              subtitle: `${r.stage} • ${r.status}`,
              icon: GraduationCap,
              accent: 'slate',
              link: `/portal/oos?tab=training&record=${r.record_id}`,
              matchScore: haystack.startsWith(term) ? 2 : 1
            });
          }
        }
      } catch {}
    } catch {
      // Ignore search errors
    } finally {
      setLoading(false);
      setSearched(true);
      setResults(found.sort((a, b) => b.matchScore - a.matchScore).slice(0, 10));
    }
  }

  if (!query.trim()) {
    return (
      <SearchInput
        placeholder="Search cases, reports, personnel, training…"
        value=""
        onChange={onChange}
        onClear={onClear}
      />
    );
  }

  return (
    <div className="relative z-50 w-80">
      <SearchInput
        placeholder="Search cases, reports, personnel, training…"
        value={query}
        onChange={onChange}
        onClear={onClear}
      />
      {loading && (
        <div className="absolute top-12 left-0 right-0 bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-3 shadow-xl z-50">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <div className="w-3 h-3 rounded-full bg-purple-500 animate-pulse" />
            Searching…
          </div>
        </div>
      )}
      {!loading && searched && (
        <div className="absolute top-12 left-0 right-0 bg-[#0a0a0f] border border-purple-500/10 rounded-xl p-1 shadow-xl z-50 max-h-96 overflow-y-auto">
          {results.length === 0 ? (
            <EmptyState
              icon={Shield}
              title="No results"
              subtitle="No matching cases, reports, personnel, or training records."
            />
          ) : (
            results.map((r) => (
              <a
                key={`${r.type}-${r.id}`}
                href={r.link}
                className="block p-3 text-xs rounded border border-transparent hover:border-purple-500/20 hover:bg-purple-500/5 transition-all flex items-center gap-3"
              >
                <div className={`w-6 h-6 rounded flex items-center justify-center shrink-0 ${r.accent === 'purple' ? 'bg-purple-500/10 border border-purple-500/20 text-purple-400' : r.accent === 'emerald' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : r.accent === 'blue' ? 'bg-blue-500/10 border border-blue-500/20 text-blue-400' : r.accent === 'rose' ? 'bg-rose-500/10 border border-rose-500/20 text-rose-400' : 'bg-slate-500/10 border border-slate-500/20 text-slate-400'}`}>
                  <r.icon size={11} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-slate-200 truncate">{r.title}</div>
                  <div className="text-[9px] text-slate-500 truncate">{TYPE_LABELS[r.type]} • {r.subtitle}</div>
                </div>
                <ArrowRight size={10} className="text-slate-600 shrink-0" />
              </a>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function ArrowRight(props: any) {
  return <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>;
}