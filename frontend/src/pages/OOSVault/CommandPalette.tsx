import { useState } from 'react';
import {
  LayoutDashboard, FolderOpen, Shield, FileText, Gavel, Users, GraduationCap,
  History, Settings, ShieldAlert, Activity, ArrowRight, X, Search
} from 'lucide-react';

type NavDestination = {
  key: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  accent: 'purple' | 'emerald' | 'blue' | 'rose' | 'orange' | 'slate';
  tab: string;
  perm?: (p: any) => boolean;
  description: string;
};

const NAV_DESTINATIONS: NavDestination[] = [
  { key: 'dashboard', label: 'Command Dashboard', icon: LayoutDashboard, accent: 'purple', tab: 'vault_dashboard', description: 'OOS headquarters overview and key metrics', perm: (p) => Boolean(p?.isOOS || p?.isExecutive) },
  { key: 'investigations', label: 'Investigations', icon: FolderOpen, accent: 'purple', tab: 'investigations', description: 'View and manage active OOS cases', perm: (p) => Boolean(p?.isOOS || p?.isExecutive) },
  { key: 'evidence', label: 'Evidence Vault', icon: Shield, accent: 'purple', tab: 'evidence_vault', description: 'Review uploaded case evidence and files', perm: (p) => Boolean(p?.isOOS || p?.isExecutive) },
  { key: 'reports', label: 'Investigation Reports', icon: FileText, accent: 'emerald', tab: 'reports', description: 'Formal findings and recommendations', perm: (p) => Boolean(p?.isOOS || p?.isExecutive) },
  { key: 'disciplinary', label: 'Disciplinary Reviews', icon: Gavel, accent: 'rose', tab: 'disciplinary', description: 'Multi-stage disciplinary chain management', perm: (p) => Boolean(p?.canReviewOOS || p?.isExecutive) },
  { key: 'directory', label: 'Personnel Directory', icon: Users, accent: 'blue', tab: 'directory', description: 'Confidential OOS investigator roster', perm: (p) => Boolean(p?.isOOSLead || p?.isExecutive) },
  { key: 'training', label: 'Training Academy', icon: GraduationCap, accent: 'slate', tab: 'training', description: 'Investigator onboarding and certifications', perm: (p) => Boolean(p?.isOOS || p?.isExecutive) },
  { key: 'audit', label: 'Audit Logs', icon: History, accent: 'slate', tab: 'audit_logs', description: 'OOS, disciplinary, and complaint activity log', perm: (p) => Boolean(p?.canReviewOOS || p?.isExecutive) },
  { key: 'settings', label: 'Vault Settings', icon: Settings, accent: 'slate', tab: 'settings', description: 'Configure vault experience and preferences', perm: (p) => Boolean(p?.isOOS || p?.isExecutive) },
  { key: 'master_db', label: 'Master Database', icon: ShieldAlert, accent: 'rose', tab: 'master_database', description: 'Personnel, permissions, and access control', perm: (p) => Boolean(p?.isOOSLead || p?.isExecutive) },
  { key: 'simulation', label: 'Simulation Center', icon: Activity, accent: 'purple', tab: 'simulation_center', description: 'Fictional investigation training scenarios', perm: (p) => Boolean(p?.isOOS || p?.isExecutive) }
];



export function CommandPalette({
  isOpen,
  onClose,
  auth,
  currentTab,
  onNavigate
}: {
  isOpen: boolean;
  onClose: () => void;
  auth: any;
  currentTab: string;
  onNavigate: (tab: string) => void;
}) {
  const [query, setQuery] = useState('');
  const p = auth?.permissions;

  if (!isOpen) return null;

  const filtered = NAV_DESTINATIONS.filter((d) => {
    if (!d.perm) return true;
    if (d.perm(p)) return true;
    return false;
  }).filter((d) => {
    if (!query.trim()) return true;
    const term = query.toLowerCase();
    return d.label.toLowerCase().includes(term) || d.description.toLowerCase().includes(term) || d.tab.toLowerCase().includes(term);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={(e) => e.stopPropagation()} />
      <div className="relative w-full max-w-2xl bg-[#0a0a0f] border border-purple-500/20 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="p-6 border-b border-purple-500/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
              <Search size={18} className="text-purple-400" />
            </div>
            <div>
              <h2 className="font-black text-white uppercase tracking-tighter text-sm">Command Palette</h2>
              <p className="text-[10px] text-slate-500">Ctrl+K to open</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded hover:bg-purple-500/5 text-slate-500 hover:text-purple-300">
            <X size={16} />
          </button>
        </div>

        <div className="p-6">
          <div className="relative mb-6">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-500" />
            <input
              type="text"
              placeholder="Navigate to a module or quick action…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              className="w-full pl-10 p-3 rounded-lg border border-purple-500/10 bg-[#050508]/30 text-slate-200 focus:outline-none focus:border-purple-500/50"
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                if (e.key === 'Enter' && filtered.length > 0) {
                  onNavigate(filtered[0].tab);
                }
              }}
            />
          </div>

          <div className="space-y-1">
            <div className="px-3 mb-2 text-[9px] font-bold uppercase tracking-wider text-purple-500/60">Navigate</div>
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-slate-500 text-xs">No matching destinations.</div>
            ) : (
              filtered.map((d) => {
                const isActive = d.tab === currentTab;
                return (
                  <button
                    key={d.key}
                    onClick={() => { onNavigate(d.tab); }}
                    className={`w-full flex items-center justify-between px-4 py-3 rounded-lg transition-all ${isActive
                      ? 'bg-purple-600/20 border border-purple-500/40 text-purple-300'
                      : 'text-slate-300 hover:bg-purple-500/5 hover:border-purple-500/10 border border-transparent'}`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-7 h-7 rounded flex items-center justify-center ${d.accent === 'purple' ? 'bg-purple-500/10 border border-purple-500/20 text-purple-400' : d.accent === 'emerald' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : d.accent === 'blue' ? 'bg-blue-500/10 border border-blue-500/20 text-blue-400' : d.accent === 'rose' ? 'bg-rose-500/10 border border-rose-500/20 text-rose-400' : 'bg-slate-500/10 border border-slate-500/20 text-slate-400'}`}>
                        <d.icon size={13} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm truncate">{d.label}</div>
                        <div className="text-[10px] text-slate-500 truncate">{d.description}</div>
                      </div>
                    </div>
                    <ArrowRight size={11} className="text-purple-500/30 shrink-0" />
                  </button>
                );
              })
            )}

            <div className="mt-8 px-3 mb-2 text-[9px] font-bold uppercase tracking-wider text-purple-500/60">Keyboard Shortcuts</div>
            <div className="grid grid-cols-2 gap-3">
              <ShortcutRow keys={['Ctrl', 'K']} label="Open Command Palette" />
              <ShortcutRow keys={['Esc']} label="Close Palette / Notifications" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ShortcutRow({ keys, label }: { keys: string[]; label: string }) {
  return (
    <div className="flex items-center gap-2 p-2.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
      <div className="flex gap-1">
        {keys.map((k, i) => (
          <span key={i} className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-slate-700 bg-slate-800/50 text-slate-300">{k}</span>
        ))}
      </div>
      <span className="text-[10px] text-slate-500 font-medium">{label}</span>
    </div>
  );
}