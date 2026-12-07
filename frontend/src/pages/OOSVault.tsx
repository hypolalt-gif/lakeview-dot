import { useEffect, useState } from 'react';
import {
  ArrowRight, Bell, BookOpen, BarChart3, FileText, FolderOpen, Gavel, GraduationCap,
  Hash, History, LayoutDashboard, LayoutList, Link, LogOut, Menu, Moon, Settings, Shield, ShieldAlert,
  Sun, User, Users, X, Activity
} from 'lucide-react';
import { getDiscordAvatarUrl, type AuthState } from '../lib/api';
import { AlertBanner, Breadcrumb } from '../components/UI';
import { VaultDashboard } from './OOSVault/Dashboard';
import { OOSInvestigations } from './OOSVault/Investigations';
import { OOSEvidenceVault } from './OOSVault/EvidenceVault';
import { OOSReports } from './OOSVault/Reports';
import { OOSDisciplinary } from './OOSVault/Disciplinary';
import { OOSDirectory } from './OOSVault/Directory';
import { OSSTraining } from './OOSVault/Training';
import { OOSAuditLogs } from './OOSVault/Audit';
import { OOSVaultSettings } from './OOSVault/Settings';
import { OOSMasterDatabase } from './OOSVault/MasterDatabase';
import { OOSTraineeArea } from './OOSVault/TraineeArea';
import { OOSSimulationCenter } from './OOSVault/SimulationCenter';
import { OOSInvestigationBoard } from './OOSVault/InvestigationBoard';
import { OOSInvestigationWorkspace } from './OOSVault/InvestigationWorkspace';
import { OOSInvestigatorAssignments } from './OOSVault/InvestigatorAssignments';
import { OOSInterviewCenter } from './OOSVault/OOSInterviewCenter';
import { OOSCaseHandover } from './OOSVault/OOSCaseHandover';
import { OOSCaseClosure } from './OOSVault/OOSCaseClosure';
import { OOSInvestigationAnalytics } from './OOSVault/OOSInvestigationAnalytics';
import { ForensicEvidenceDashboard } from './OOSVault/ForensicEvidenceDashboard';
import { EvidenceGallery } from './OOSVault/EvidenceGallery';
import { ChainOfCustody } from './OOSVault/ChainOfCustody';
import { EvidenceAnnotations } from './OOSVault/EvidenceAnnotations';
import { EvidenceComparison } from './OOSVault/EvidenceComparison';
import { EvidenceRelationships } from './OOSVault/EvidenceRelationships';
import { EvidenceVerification } from './OOSVault/EvidenceVerification';
import { EvidenceManifests } from './OOSVault/EvidenceManifests';
import { AccessHistory } from './OOSVault/AccessHistory';
import { PersonnelDashboard } from './OOSVault/PersonnelDashboard';
import { PersonnelDirectory } from './OOSVault/PersonnelDirectory';
import { InvestigatorProfile } from './OOSVault/InvestigatorProfile';
import { OrganizationChart } from './OOSVault/OrganizationChart';
import { PersonnelAnalytics } from './OOSVault/PersonnelAnalytics';
import { PersonnelNotes } from './OOSVault/PersonnelNotes';
import { GlobalSearch } from './OOSVault/GlobalSearch';
import { CommandPalette } from './OOSVault/CommandPalette';
import { NotificationsPanel } from './OOSVault/NotificationsPanel';
import { SystemStatus } from './OOSVault/SystemStatus';

type OOSSubTab =
  | 'vault_dashboard'
  | 'investigations'
  | 'evidence_vault'
  | 'reports'
  | 'disciplinary'
  | 'directory'
  | 'training'
  | 'audit_logs'
  | 'settings'
  | 'master_database'
  | 'trainee_area'
  | 'simulation_center'
  | 'investigation_board'
  | 'investigation_workspace'
  | 'investigator_assignments'
  | 'interview_center'
  | 'case_handover'
  | 'case_closure'
  | 'investigation_analytics'
  | 'forensic_dashboard'
  | 'evidence_gallery'
  | 'chain_of_custody'
  | 'evidence_annotations'
  | 'evidence_comparison'
  | 'evidence_relationships'
  | 'evidence_verification'
  | 'evidence_manifests'
  | 'access_history'
  | 'personnel_dashboard'
  | 'personnel_directory'
  | 'investigator_profiles'
  | 'personnel_notes'
  | 'org_chart'
  | 'personnel_analytics';

const VAULT_ENTERED_KEY = 'oos_vault_entered';

function hasEnteredVault() {
  try {
    return Boolean(localStorage.getItem(VAULT_ENTERED_KEY));
  } catch {
    return false;
  }
}

function markVaultEntered() {
  try {
    localStorage.setItem(VAULT_ENTERED_KEY, String(Date.now()));
  } catch {}
}

const SUBTAB_LABELS: Record<OOSSubTab, string> = {
  vault_dashboard: 'Command Dashboard',
  investigations: 'Investigations',
  evidence_vault: 'Evidence Vault',
  reports: 'Investigation Reports',
  disciplinary: 'Disciplinary Reviews',
  directory: 'Personnel Directory',
  training: 'Training Academy',
  audit_logs: 'Audit Logs',
  settings: 'Vault Settings',
  master_database: 'Master Database',
  trainee_area: 'Trainee Training Area',
  simulation_center: 'Simulation Center',
  investigation_board: 'Investigation Board',
  investigation_workspace: 'Case Workspace',
  investigator_assignments: 'Investigator Assignments',
  interview_center: 'Interview Center',
  case_handover: 'Case Handover',
  case_closure: 'Supervisor Review & Closure',
  investigation_analytics: 'Investigation Analytics',
  forensic_dashboard: 'Forensic Evidence Dashboard',
  evidence_gallery: 'Evidence Gallery',
  chain_of_custody: 'Chain of Custody',
  evidence_annotations: 'Forensic Annotations',
  evidence_comparison: 'Evidence Comparison',
  evidence_relationships: 'Evidence Relationships',
  evidence_verification: 'Evidence Verification',
  evidence_manifests: 'Evidence Manifests',
  access_history: 'Evidence Access History',
  personnel_dashboard: 'Personnel Intelligence',
  personnel_directory: 'Personnel Directory',
  investigator_profiles: 'Investigator Profiles',
  personnel_notes: 'Personnel Notes',
  org_chart: 'Organizational Chart',
  personnel_analytics: 'Personnel Analytics'
};

const SUBTAB_ICONS: Record<OOSSubTab, React.ComponentType<{ size?: number; className?: string }>> = {
  vault_dashboard: LayoutDashboard,
  investigations: FolderOpen,
  evidence_vault: Shield,
  reports: FileText,
  disciplinary: Gavel,
  directory: Users,
  training: GraduationCap,
  audit_logs: History,
  settings: Settings,
  master_database: ShieldAlert,
  trainee_area: BookOpen,
  simulation_center: Activity,
  investigation_board: FolderOpen,
  investigation_workspace: Shield,
  investigator_assignments: Users,
  interview_center: Activity,
  case_handover: ArrowRight,
  case_closure: ShieldAlert,
  investigation_analytics: LayoutList,
  forensic_dashboard: BarChart3,
  evidence_gallery: Shield,
  chain_of_custody: Users,
  evidence_annotations: FileText,
  evidence_comparison: Link,
  evidence_relationships: Link,
  evidence_verification: Hash,
  evidence_manifests: FileText,
  access_history: History,
  personnel_dashboard: Shield,
  personnel_directory: Users,
  investigator_profiles: FileText,
  personnel_notes: Activity,
  org_chart: BarChart3,
  personnel_analytics: LayoutList
};

const NAV_SECTIONS: Array<{ key: string; label: string; tabs: OOSSubTab[]; perm?: (p: any) => boolean }> = [
  {
    key: 'operations',
    label: 'Operations',
    tabs: ['vault_dashboard', 'investigations', 'evidence_vault', 'reports', 'investigation_board', 'investigation_workspace', 'investigator_assignments', 'interview_center', 'case_handover', 'forensic_dashboard', 'evidence_gallery', 'chain_of_custody', 'evidence_annotations', 'evidence_comparison', 'evidence_relationships', 'evidence_verification', 'evidence_manifests', 'access_history', 'personnel_directory', 'investigator_profiles', 'personnel_notes', 'org_chart'],
    perm: (p) => Boolean(p?.isOOS || p?.isExecutive)
  },
  {
    key: 'oversight',
    label: 'Oversight',
    tabs: ['disciplinary', 'directory', 'audit_logs', 'case_closure', 'investigation_analytics', 'personnel_dashboard', 'personnel_analytics'],
    perm: (p) => Boolean(p?.canReviewOOS || p?.isExecutive || p?.isOOSLead)
  },
  {
    key: 'administration',
    label: 'Administration',
    tabs: ['training', 'settings', 'master_database'],
    perm: (p) => Boolean(p?.isOOS || p?.isExecutive)
  },
  {
    key: 'training_sim',
    label: 'Training',
    tabs: ['simulation_center'],
    perm: (p) => Boolean(p?.isOOS || p?.isExecutive)
  }
];

function VaultEntrance({ onEnter }: { onEnter: () => void }) {
  const [entered, setEntered] = useState(false);

  return (
    <div className="flex items-center justify-center min-h-screen bg-[#050508]">
      <div className="relative w-full max-w-2xl px-6">
        <div className="flex items-center justify-center mb-10">
          <div className="relative inline-block">
            <div className="w-28 h-28 mx-auto relative">
              <div className="absolute inset-0 rounded-full border-2 border-purple-500/30 bg-purple-500/5 shadow-[0_0_30px_rgba(168,85,247,0.15)] animate-pulse"></div>
              <div className="absolute inset-1 rounded-full border border-purple-500/20"></div>
              <Shield className="absolute inset-0 flex items-center justify-center text-purple-400 drop-shadow-[0_0_10px_rgba(168,85,247,0.3)]" size={32} />
              <div className="absolute bottom-[-8px] left-1/2 -translate-x-1/2 text-[10px] font-bold text-purple-400 tracking-widest uppercase">OOS</div>
            </div>
          </div>
        </div>

        <div className="text-center">
          <h1 className="text-2xl font-black text-white uppercase tracking-tighter mb-2">Office of Standards</h1>
          <p className="text-purple-400 text-xs font-semibold uppercase tracking-widest mb-6">Intelligence Operations Platform</p>

          <div className="flex items-center justify-center relative mb-8">
            <div className="relative w-48 h-56">
              <div className={`absolute top-0 left-0 w-24 h-56 bg-[#0a0a0f] border border-purple-500/30 rounded-t-lg rounded-bl-lg shadow-xl ${entered ? '-translate-x-24 transition-transform duration-700 ease-out' : 'transition-transform duration-700 ease-out'}`} />
              <div className={`absolute top-0 right-0 w-24 h-56 bg-[#0a0a0f] border border-purple-500/30 rounded-t-lg rounded-br-lg shadow-xl ${entered ? 'translate-x-24 transition-transform duration-700 ease-out' : 'transition-transform duration-700 ease-out'}`} />
              <div className="absolute left-24 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-purple-500 shadow-[0_0_8px_rgba(128,0,128,0.5)] border border-purple-300/50" />
              <div className={`absolute inset-0 bg-gradient-to-r from-purple-500/20 via-transparent to-transparent opacity-0 ${entered ? 'opacity-100 transition-opacity duration-1000' : 'opacity-0'}`} />
            </div>
          </div>

          <p className="text-slate-500 text-[10px] mb-6 tracking-widest uppercase">Authorized Personnel Only</p>

          <button
            onClick={() => { setEntered(true); setTimeout(() => onEnter(), 750); }}
            disabled={entered}
            className="px-7 py-3 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider rounded shadow-[0_0_15px_rgba(128,0,128,0.25)] transition-all flex items-center justify-center gap-2 mx-auto disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {entered ? <span className="flex items-center gap-1">Sealing Vault…</span> : <span>Enter OOS Vault</span>}
          </button>

          <p className="text-[9px] text-slate-600 mt-5 tracking-tighter uppercase">Secure session established • All access is logged</p>
        </div>
      </div>
    </div>
  );
}

export function OOSVault({ auth, refreshSignal }: { auth: AuthState; refreshSignal: number }) {
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.getItem('lkdot_theme') === 'dark');
  const [entered, setEntered] = useState(hasEnteredVault());
  const [subTab, setSubTab] = useState<OOSSubTab>('vault_dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifications] = useState<any[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [wsConnected] = useState<boolean | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const p = auth?.permissions;
  const discordAvatarUrl = getDiscordAvatarUrl(auth?.user);
  const isTrainee = Boolean(auth?.employee?.oos_role === 'Trainee Agent');
  const isOOSUser = Boolean(p?.isOOS || p?.isExecutive);

  const unreadCount = notifications.filter(n => !n.is_read).length;

  if (!entered) {
    return <VaultEntrance onEnter={() => { markVaultEntered(); setEntered(true); }} />;
  }

  if (!isOOSUser) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <AlertBanner type="error" message="Access Denied: Office of Standards (OOS) records and tools are restricted to authorized OOS personnel and Executive Board." />
      </div>
    );
  }

  if (isTrainee) {
    return <OOSTraineeArea onMsg={setMsg} />;
  }

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem(VAULT_ENTERED_KEY);
    window.location.reload();
  };

  const visibleTabs = NAV_SECTIONS.filter(section => {
    if (!section.perm) return true;
    return section.perm(p);
  }).flatMap(section => section.tabs);

  const breadcrumbItems = [
    { label: 'OOS Vault' },
    { label: SUBTAB_LABELS[subTab] }
  ];

  const handleKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      setCommandPaletteOpen(!commandPaletteOpen);
    }
    if (e.key === 'Escape' && commandPaletteOpen) {
      setCommandPaletteOpen(false);
    }
    if (e.key === 'Escape' && notifOpen) {
      setNotifOpen(false);
    }
  };

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const renderSubTab = () => {
    const commonProps = { auth, refreshSignal, onMsg: setMsg };
    switch (subTab) {
      case 'vault_dashboard': return <VaultDashboard {...commonProps} />;
      case 'investigations': return <OOSInvestigations {...commonProps} />;
      case 'evidence_vault': return <OOSEvidenceVault {...commonProps} />;
      case 'reports': return <OOSReports {...commonProps} />;
      case 'disciplinary': return <OOSDisciplinary {...commonProps} />;
      case 'directory': return <OOSDirectory {...commonProps} />;
      case 'training': return <OSSTraining {...commonProps} />;
      case 'audit_logs': return <OOSAuditLogs {...commonProps} />;
      case 'settings': return <OOSVaultSettings {...commonProps} />;
      case 'master_database': return <OOSMasterDatabase {...commonProps} />;
      case 'simulation_center': return <OOSSimulationCenter {...commonProps} />;
      case 'investigation_board': return <OOSInvestigationBoard {...commonProps} />;
      case 'investigation_workspace': return <OOSInvestigationWorkspace {...commonProps} />;
      case 'investigator_assignments': return <OOSInvestigatorAssignments {...commonProps} />;
      case 'interview_center': return <OOSInterviewCenter {...commonProps} />;
      case 'case_handover': return <OOSCaseHandover {...commonProps} />;
      case 'case_closure': return <OOSCaseClosure {...commonProps} />;
      case 'investigation_analytics': return <OOSInvestigationAnalytics {...commonProps} />;
      case 'forensic_dashboard': return <ForensicEvidenceDashboard {...commonProps} />;
      case 'evidence_gallery': return <EvidenceGallery {...commonProps} />;
      case 'chain_of_custody': return <ChainOfCustody {...commonProps} />;
      case 'evidence_annotations': return <EvidenceAnnotations {...commonProps} />;
      case 'evidence_comparison': return <EvidenceComparison {...commonProps} />;
      case 'evidence_relationships': return <EvidenceRelationships {...commonProps} />;
      case 'evidence_verification': return <EvidenceVerification {...commonProps} />;
      case 'evidence_manifests': return <EvidenceManifests {...commonProps} />;
      case 'access_history': return <AccessHistory {...commonProps} />;
      case 'personnel_dashboard': return <PersonnelDashboard {...commonProps} />;
      case 'personnel_directory': return <PersonnelDirectory {...commonProps} />;
      case 'investigator_profiles': return <InvestigatorProfile {...commonProps} employeeId="" />;
      case 'personnel_notes': return <PersonnelNotes {...commonProps} employeeId="" />;
      case 'org_chart': return <OrganizationChart {...commonProps} />;
      case 'personnel_analytics': return <PersonnelAnalytics {...commonProps} />;
      default: return <VaultDashboard {...commonProps} />;
    }
  };

  return (
    <div className="min-h-screen bg-[#050508] text-slate-200 flex flex-col">
      {commandPaletteOpen && (
        <CommandPalette
          isOpen={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          auth={auth}
          currentTab={subTab}
          onNavigate={(tab: string) => { setSubTab(tab as OOSSubTab); setCommandPaletteOpen(false); setSidebarOpen(false); }}
        />
      )}

      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar */}
        <aside
          className={`fixed lg:static inset-y-0 left-0 z-40 w-64 transition-all duration-300 ${
            sidebarCollapsed ? 'w-16' : 'w-64'
          } bg-[#0a0a0f] border-r border-purple-500/10 flex flex-col`}
        >
          <div className="p-2.5 border-b border-purple-500/10 flex items-center justify-between">
            <div className="flex items-center gap-2 cursor-pointer" onClick={() => { setSubTab('vault_dashboard'); setSidebarOpen(false); }}>
              <div className={`w-7 h-7 rounded border border-purple-500/30 bg-purple-500/5 flex items-center justify-center ${sidebarCollapsed ? 'hidden' : ''}`}>
                <Shield size={12} className="text-purple-400" />
              </div>
              {!sidebarCollapsed && (
                <div>
                  <div className="text-xs font-black text-white uppercase tracking-tighter">OOS Vault</div>
                  <div className="text-[9px] text-purple-400 font-bold uppercase tracking-wider">Intelligence HQ</div>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setSidebarCollapsed(!sidebarCollapsed)} className="p-1.5 rounded hover:bg-purple-500/5 text-purple-400" title="Collapse sidebar">
                {sidebarCollapsed ? <ArrowRight size={12} /> : <X size={12} />}
              </button>
              <button onClick={() => setSidebarOpen(!sidebarOpen)} className="lg:hidden p-1.5 rounded hover:bg-purple-500/5 text-purple-400">
                <Menu size={12} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {visibleTabs.map((tab) => {
              const section = NAV_SECTIONS.find(s => s.tabs.includes(tab));
              const Icon = SUBTAB_ICONS[tab];
              return (
                <div key={tab} className="mb-1">
                  {!sidebarCollapsed && section && (
                    <div className="px-2 mb-1">
                      <p className="px-2 mb-0.5 text-[9px] font-bold uppercase tracking-widest text-purple-500/50">{section.label}</p>
                    </div>
                  )}
                  <button
                    key={tab}
                    onClick={() => { setSubTab(tab); setSidebarOpen(false); }}
                    className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium transition-all ${subTab === tab
                      ? 'bg-purple-600/20 border border-purple-500/40 text-purple-300 shadow-[0_0_8px_rgba(128,0,128,0.1)]'
                      : 'text-slate-500 hover:text-purple-400 hover:bg-purple-500/5'}`}
                  >
                    <div className="w-5 shrink-0">
                      <Icon size={11} className="text-purple-400" />
                    </div>
                    {!sidebarCollapsed && <span className="text-[11px]">{SUBTAB_LABELS[tab]}</span>}
                  </button>
                </div>
              );
            })}

            <div className="mt-4 px-2">
              <div className="px-2 mb-1 text-[9px] font-bold uppercase tracking-widest text-purple-500/50">System</div>
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-rose-500 hover:bg-rose-500/5 hover:text-rose-400 transition-all font-medium text-[11px]"
              >
                <LogOut size={11} className="shrink-0" />
                {!sidebarCollapsed && <span>Sign Out</span>}
              </button>
            </div>
          </div>
        </aside>

        {sidebarOpen && !sidebarCollapsed && (
          <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 bg-black/60 z-30 lg:hidden" />
        )}

        {/* Main Content */}
        <div className="flex-1 overflow-y-auto bg-[#050508] p-3 lg:p-4">
          <header className="sticky top-0 z-30 bg-[#050508]/80 backdrop-blur-md border-b border-purple-500/10 px-3 lg:px-4 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {!sidebarCollapsed && (
                <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-1.5 rounded border border-purple-500/20 hover:bg-purple-500/5"><Menu size={14} /></button>
              )}
              <Breadcrumb items={breadcrumbItems} />
            </div>

            <div className="flex items-center gap-2">
              <GlobalSearch
                query={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onClear={() => setSearchQuery('')}
                auth={auth}
              />

              <div className="relative">
                <button onClick={() => setNotifOpen(!notifOpen)} className="p-1.5 rounded border border-purple-500/20 relative hover:bg-purple-500/5 text-purple-300">
                  <Bell size={14} />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 text-[8px] font-bold flex items-center justify-center">{unreadCount}</span>
                  )}
                </button>
                {notifOpen && (
                  <NotificationsPanel
                    notifications={notifications}
                    onClose={() => setNotifOpen(false)}
                  />
                )}
              </div>

              <button onClick={() => setDarkMode((prev) => !prev)} className="p-1.5 rounded border border-purple-500/20 hover:bg-purple-500/5 text-purple-300" title="Toggle theme">
                {darkMode ? <Sun size={14} /> : <Moon size={14} />}
              </button>

              <SystemStatus wsConnected={wsConnected} />

              <div className="flex items-center gap-1.5 pl-1.5 border-l border-purple-500/10">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0a0a0f] border border-purple-500/30 text-purple-400">
                  {discordAvatarUrl ? (
                    <img src={discordAvatarUrl} alt="" className="h-full w-full rounded-full object-cover border border-purple-500/20" />
                  ) : <User size={12} />}
                </span>
                <div className="text-right hidden md:block">
                  <p className="text-xs font-bold text-white leading-tight">{auth.employee?.display_name || auth.user?.username}</p>
                  <p className="text-[9px] text-purple-400 font-bold uppercase tracking-wider">{p?.isExecutive ? 'Executive Board' : p?.isOOSLead ? 'OOS Lead Agent' : 'OOS Investigator'}</p>
                </div>
              </div>

              <button onClick={handleLogout} className="p-1.5 rounded border border-rose-500/20 hover:bg-rose-500/5 text-rose-400" title="Sign Out">
                <LogOut size={14} />
              </button>
            </div>
          </header>

          {msg && <AlertBanner type={msg.type} message={msg.text} onClose={() => setMsg(null)} />}

          <div className="flex-1 overflow-y-auto bg-[#050508] p-3 lg:p-4">
            {renderSubTab()}
          </div>
        </div>
      </div>

    </div>
  );
}