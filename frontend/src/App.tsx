import { useEffect, useRef, useState } from 'react';
import {
  Activity, Bell, Building2, Calendar, ClipboardList, Clock, Construction,
  Edit, FileText, FolderLock, GraduationCap, LayoutDashboard, LogOut, Menu, Moon,
  PieChart, Settings, Shield, Sun, Truck, User, Users, X, BarChart3, Megaphone, Key
} from 'lucide-react';
import { api, API_URL, consumeDiscordOAuthState, formatDateTime, getDiscordAvatarUrl, getRedirectUri, type AuthState } from './lib/api';
import { type PublicPageKey, PublicPortal } from './pages/PublicPortal';
import { EmployeePortal, type EmployeeTab } from './pages/EmployeePortal';
import { ManagementPortal, type ManagementTab } from './pages/ManagementPortal';
import { OOSVault } from './pages/OOSVault';
import { ExecutivePortal, type ExecutiveTab } from './pages/ExecutivePortal';
import { DirectorVault } from './pages/DirectorVault';

type PortalTab = EmployeeTab | ManagementTab | ExecutiveTab | 'oos_portal' | 'director_vault';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.getItem('lkdot_theme') === 'dark');
  const [mode, setMode] = useState<'public' | 'portal'>('public');
  const [publicPage, setPublicPage] = useState<PublicPageKey>('home');
  const [portalTab, setPortalTab] = useState<PortalTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const authCallbackHandled = useRef(false);
  const [failedDiscordAvatarUrl, setFailedDiscordAvatarUrl] = useState<string | null>(null);
  const discordAvatarUrl = getDiscordAvatarUrl(auth?.user);
const [notifications, setNotifications] = useState<any[]>([]);
const [notifOpen, setNotifOpen] = useState(false);
const [refreshSignal, setRefreshSignal] = useState(0);
const [globalQuery, setGlobalQuery] = useState('');
const [vaultStatus, setVaultStatus] = useState<{ linked: boolean; isLinkedDirector: boolean } | null>(null);

async function loadVaultStatus() {
  try {
    const res = await api.get('/api/director-vault/status');
    setVaultStatus(res.data);
  } catch {}
}

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('lkdot_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  async function refreshAuth() {
    const token = localStorage.getItem('token');
    if (!token) return;
    try {
      const res = await api.get('/api/auth/me');
      setAuth(res.data);
    } catch {
      localStorage.removeItem('token');
      setAuth(null);
      setMode('public');
    }
  }

  async function loadNotifications() {
    if (!localStorage.getItem('token')) return;
    try {
      const res = await api.get('/api/operations/notifications');
      setNotifications(res.data);
    } catch {}
  }

  // Initial auth restore + URL ?code= or ?loginCode= handling
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const oauthCode = urlParams.get('code');
    const botLoginCode = urlParams.get('loginCode');
    const savedToken = localStorage.getItem('token');

    if (botLoginCode) {
      if (authCallbackHandled.current) return;
      authCallbackHandled.current = true;
      window.history.replaceState({}, document.title, '/');
      api.post('/api/auth/exchange-code', { code: botLoginCode })
        .then(res => {
          localStorage.setItem('token', res.data.token);
          setAuth(res.data);
          setMode('portal');
          window.history.replaceState({}, document.title, '/');
        })
        .catch(() => {
          setAuthError('bot_code');
          setPublicPage('login');
        });
    } else if (oauthCode) {
      if (authCallbackHandled.current) return;
      authCallbackHandled.current = true;
      const stateIsValid = consumeDiscordOAuthState(urlParams.get('state'));
      window.history.replaceState({}, document.title, '/');
      if (!stateIsValid) {
        setAuthError('oauth_state');
        setPublicPage('login');
        return;
      }
      api.post('/api/auth/discord-callback', { code: oauthCode, redirectUri: getRedirectUri() })
        .then(res => {
          localStorage.setItem('token', res.data.token);
          setAuth(res.data);
          setMode('portal');
          window.history.replaceState({}, document.title, '/');
        })
        .catch(() => {
          setAuthError('discord_oauth');
          setPublicPage('login');
        });
    } else if (urlParams.has('error')) {
      window.history.replaceState({}, document.title, '/');
      setAuthError('discord_oauth');
      setPublicPage('login');
    } else if (savedToken) {
      refreshAuth().then(() => {
        if (localStorage.getItem('token')) {
          setMode('portal');
          loadVaultStatus();
        }
      });
    }
  }, []);

  // WebSocket Real-Time Updates
  useEffect(() => {
    loadNotifications();
    const wsBase = API_URL.replace(/^http/, 'ws');
    const token = localStorage.getItem('token') || '';
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempts = 0;
    const maxReconnectAttempts = 10;
    const processedEvents = new Set<string>();
    const DEDUP_TTL_MS = 5 * 60 * 1000; // 5 minutes

    function connect() {
      if (!token) return;
      try {
        ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(token)}`);
        ws.onopen = () => {
          reconnectAttempts = 0;
          // After (re)connecting, refresh current data to recover missed events
          setRefreshSignal(s => s + 1);
          loadNotifications();
        };
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (!msg || !msg.type) return;

            // Deduplicate by event type + timestamp or payload hash
            const dedupKey = `${msg.type}:${msg.timestamp || ''}`;
            if (processedEvents.has(dedupKey)) return;
            processedEvents.add(dedupKey);
            setTimeout(() => processedEvents.delete(dedupKey), DEDUP_TTL_MS);

            const p = auth?.permissions;
            const isOOSUser = Boolean(p?.isOOS || p?.isExecutive);
            const isInvestigator = Boolean(p?.canReviewOOS || p?.isOOSLead || p?.isExecutive);

            // Handle OOS real-time events
            if (msg.type.startsWith('oos:')) {
              if (!isOOSUser) return;
              const action = msg.payload?.action;

              // Investigator-only events
              if (msg.type.startsWith('oos:evidence_') || msg.type.startsWith('oos:member_')) {
                if (!isInvestigator) return;
              }

              // Refresh OOS data on relevant events
              if (action === 'case_created' || action === 'case_updated' || action === 'assigned' ||
                  action === 'report_submitted' || action === 'disciplinary_proposed' ||
                  action === 'disciplinary_executed' || action === 'secondary_reviewed' ||
                  action === 'lead_rejected') {
                setRefreshSignal(s => s + 1);
              }
              if (action === 'evidence_uploaded' || action === 'evidence_accessed') {
                setRefreshSignal(s => s + 1);
              }
              if (action === 'member_added' || action === 'member_removed' || action === 'member_updated') {
                setRefreshSignal(s => s + 1);
              }
            }

            // Handle notification events
            if (msg.type === 'notification:created') {
              loadNotifications();
            }

            // Handle audit events
            if (msg.type === 'audit:created') {
              setRefreshSignal(s => s + 1);
            }
          } catch {
            // Ignore malformed WebSocket messages
          }
        };
        ws.onclose = () => {
          ws = null;
          if (reconnectAttempts < maxReconnectAttempts) {
            reconnectAttempts++;
            const delay = Math.min(1000 * 2 ** reconnectAttempts, 30000);
            reconnectTimer = setTimeout(connect, delay);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {}
    }

    connect();

    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
      ws = null;
      processedEvents.clear();
    };
  }, [auth?.user?.id]);

  function handleLoginSuccess(data: AuthState) {
    setAuthError(null);
    setAuth(data);
    setMode('portal');
    setPortalTab('dashboard');
    loadNotifications();
  }

  function handleLogout() {
    localStorage.removeItem('token');
    setAuth(null);
    setNotifications([]);
    setMode('public');
    setPublicPage('home');
  }

  const unreadCount = notifications.filter(n => !n.is_read).length;
  const p = auth?.permissions;
  const memberDivisions = (p?.divisions || []).filter(code => code !== 'OOS');

  const employeeNav: Array<{ key: EmployeeTab; label: string; icon: any }> = [
    { key: 'dashboard', label: 'Employee Dashboard', icon: LayoutDashboard },
    { key: 'profile', label: 'My Profile', icon: User },
    { key: 'attendance', label: 'My Hours & Attendance', icon: Clock },
    { key: 'assignments', label: 'Assignments & Calendar', icon: Calendar },
    { key: 'training', label: 'Training & Certs', icon: GraduationCap },
    { key: 'loa', label: 'Leave of Absence', icon: FileText },
    { key: 'roadwork', label: 'Roadwork Requests', icon: Construction },
    { key: 'complaints', label: 'Complaints', icon: Shield }
  ];

  const managementNav: Array<{ key: ManagementTab; label: string; icon: any }> = [
    { key: 'mgmt_dashboard', label: 'Management Overview', icon: BarChart3 },
    { key: 'employees', label: 'Employee Directory', icon: Users },
    { key: 'applications', label: 'Applications', icon: ClipboardList },
    { key: 'mgmt_attendance', label: 'Attendance & Corrections', icon: Clock },
    { key: 'mgmt_loa', label: 'LOA Reviews', icon: Calendar },
    { key: 'mgmt_roadwork', label: 'Roadwork Approvals', icon: Construction },
    { key: 'fleet', label: 'Fleet Management', icon: Truck },
    { key: 'scheduling', label: 'Scheduling & Tasks', icon: Activity },
    { key: 'announcements_docs', label: 'Announcements & Docs', icon: Megaphone },
    { key: 'analytics', label: 'Department Analytics', icon: PieChart }
  ];

  const executiveNav: Array<{ key: ExecutiveTab; label: string; icon: any }> = [
    { key: 'exec_dashboard', label: 'Executive Dashboard', icon: Shield },
    { key: 'audit_logs', label: 'Audit Logs', icon: FileText },
    { key: 'reports', label: 'Reports & Exports', icon: BarChart3 },
    { key: 'system_config', label: 'System Configuration', icon: Settings },
    { key: 'cms', label: 'Content Management', icon: Edit }
  ];

  // ==================== AUTHENTICATED PORTAL SHELL ====================
  if (mode === 'portal' && auth) {
    const isEmployeeTab = ['dashboard', 'profile', 'attendance', 'assignments', 'training', 'loa', 'roadwork', 'complaints'].includes(portalTab);
    const isMgmtTab = ['mgmt_dashboard', 'employees', 'applications', 'mgmt_attendance', 'mgmt_loa', 'mgmt_roadwork', 'fleet', 'scheduling', 'announcements_docs', 'analytics'].includes(portalTab);
    const isExecTab = ['exec_dashboard', 'audit_logs', 'reports', 'system_config', 'cms'].includes(portalTab);

    return (
      <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {/* Mobile Backdrop */}
        {sidebarOpen && <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 bg-black/50 z-30 lg:hidden" />}

        {/* Sidebar */}
        <aside className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-200 flex flex-col border-r border-slate-800 transform transition-transform ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2.5 cursor-pointer" onClick={() => setPortalTab('dashboard')}>
              <img src="/logo.png" alt="LKDOT" className="w-9 h-9 rounded-full object-cover" />
              <div>
                <div className="font-black text-sm tracking-tight text-white uppercase">Lakeview DOT</div>
                <div className="text-[10px] text-orange-400 font-bold uppercase tracking-widest">Operations Portal</div>
              </div>
            </div>
            <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400"><X size={18} /></button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
            <div>
              <p className="px-2.5 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">Employee Portal</p>
              <div className="space-y-0.5">
                {employeeNav.map(item => (
                  <button
                    key={item.key}
                    onClick={() => { setPortalTab(item.key); setSidebarOpen(false); }}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded font-medium transition ${portalTab === item.key ? 'bg-orange-600 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}
                  >
                    <item.icon size={14} /> {item.label}
                  </button>
                ))}
              </div>
            </div>

            {p?.isManagement && (
              <div>
                <p className="px-2.5 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">Management</p>
                <div className="space-y-0.5">
                  {managementNav.map(item => (
                    <button
                      key={item.key}
                      onClick={() => { setPortalTab(item.key); setSidebarOpen(false); }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded font-medium transition ${portalTab === item.key ? 'bg-orange-600 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}
                    >
                      <item.icon size={14} /> {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(memberDivisions.length > 0 || p?.isExecutive) && (
              <div>
                <p className="px-2.5 mb-1.5 text-[9px] font-bold uppercase tracking-widest text-sky-400">Division Access</p>
                {p?.isFTO && (
                  <button
                    onClick={() => { setPortalTab('fto'); setSidebarOpen(false); }}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded font-medium transition ${portalTab === 'fto' ? 'bg-sky-700 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}
                  >
                    <GraduationCap size={14} /> FTO Training Bureau
                  </button>
                )}
                <button
                  onClick={() => { setPortalTab('divisions_hub'); setSidebarOpen(false); }}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded font-medium transition ${portalTab === 'divisions_hub' ? 'bg-sky-700 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}
                >
                  <Building2 size={14} /> Division Dashboard
                </button>
              </div>
            )}

            {p?.isOOS && (
              <div>
                <p className="px-2.5 mb-1.5 text-[9px] font-bold uppercase tracking-widest text-purple-400">Office of Standards</p>
                <button
                  onClick={() => { setPortalTab('oos_portal'); setSidebarOpen(false); }}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded font-medium transition ${portalTab === 'oos_portal' ? 'bg-purple-700 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}
                >
                  <FolderLock size={14} /> OOS Vault
                </button>
              </div>
            )}

            {p?.isExecutive && (
              <div>
                <p className="px-2.5 mb-1.5 text-[9px] font-bold uppercase tracking-widest text-rose-400">Executive Command</p>
                <div className="space-y-0.5">
                  {executiveNav.map(item => (
                    <button
                      key={item.key}
                      onClick={() => { setPortalTab(item.key); setSidebarOpen(false); }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded font-medium transition ${portalTab === item.key ? 'bg-rose-700 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}
                    >
                      <item.icon size={14} /> {item.label}
                    </button>
                  ))}
                  {vaultStatus?.isLinkedDirector && (
                    <button
                      onClick={() => { setPortalTab('director_vault'); setSidebarOpen(false); }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded font-medium transition bg-slate-700 text-white font-semibold"
                    >
                      <Key size={14} /> Director Vault
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="p-3 border-t border-slate-800 space-y-2 text-[11px]">
            <button onClick={() => { setMode('public'); setPublicPage('home'); }} className="w-full py-1.5 px-3 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold">
              View Public Website
            </button>
            <button onClick={handleLogout} className="w-full py-1.5 px-3 rounded text-rose-400 hover:bg-slate-800 font-semibold flex items-center justify-center gap-1.5">
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-20 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-1.5 rounded border border-slate-200 dark:border-slate-700"><Menu size={18} /></button>
              <div className="hidden sm:block">
                <input
                  value={globalQuery}
                  onChange={e => setGlobalQuery(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && p?.isManagement) setPortalTab('employees'); }}
                  placeholder="Quick jump (press Enter to search directory)..."
                  className="w-72 px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              {auth.employee && (
                <span className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-bold ${auth.employee.is_on_duty ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                  <span className={`w-2 h-2 rounded-full ${auth.employee.is_on_duty ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                  {auth.employee.is_on_duty ? 'On Duty' : 'Off Duty'}
                </span>
              )}

              {/* Notification Center */}
              <div className="relative">
                <button onClick={() => setNotifOpen(!notifOpen)} className="p-2 rounded border border-slate-200 dark:border-slate-700 relative hover:bg-slate-100 dark:hover:bg-slate-800">
                  <Bell size={16} />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center">{unreadCount}</span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl z-50 overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs">
                      <span className="font-bold">Notifications</span>
                      <button onClick={async () => { await api.post('/api/operations/notifications/read-all'); loadNotifications(); }} className="text-orange-600 font-semibold hover:underline">Mark all read</button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-xs text-slate-400 text-center">No notifications.</p>
                      ) : notifications.map(n => (
                        <div
                          key={n.id}
                          onClick={async () => { await api.patch(`/api/operations/notifications/${n.id}/read`); loadNotifications(); }}
                          className={`p-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${n.is_read ? 'opacity-65' : 'bg-orange-50/40 dark:bg-orange-950/20'}`}
                        >
                          <p className="font-bold">{n.title}</p>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5">{n.message}</p>
                          <p className="text-[10px] text-slate-400 mt-1">{formatDateTime(n.created_at)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button onClick={() => setDarkMode(!darkMode)} title="Toggle dark/light theme" className="p-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
                {darkMode ? <Sun size={16} /> : <Moon size={16} />}
              </button>

              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                  {discordAvatarUrl && discordAvatarUrl !== failedDiscordAvatarUrl ? (
                    <img
                      src={discordAvatarUrl}
                      alt=""
                      className="h-full w-full rounded-full object-cover"
                      onError={() => setFailedDiscordAvatarUrl(discordAvatarUrl)}
                    />
                  ) : <User size={16} aria-hidden="true" />}
                </span>
                <div className="text-right hidden md:block">
                  <p className="text-xs font-bold leading-tight">{auth.employee?.display_name || auth.user?.discord_username || auth.user?.username}</p>
                  <p className="text-[10px] text-slate-500">{auth.employee?.rank || 'User Account'}</p>
                </div>
              </div>
            </div>
          </header>

          <main className="p-4 lg:p-6 max-w-7xl w-full mx-auto flex-1">
            {isEmployeeTab && (
              <EmployeePortal tab={portalTab as EmployeeTab} auth={auth} onRefreshAuth={refreshAuth} refreshSignal={refreshSignal} />
            )}
            {isMgmtTab && p?.isManagement && (
              <ManagementPortal tab={portalTab as ManagementTab} auth={auth} refreshSignal={refreshSignal} />
            )}
            {portalTab === 'fto' && p?.isFTO && (
              <ManagementPortal tab="fto" auth={auth} refreshSignal={refreshSignal} />
            )}
            {portalTab === 'divisions_hub' && (memberDivisions.length > 0 || p?.isExecutive) && (
              <ManagementPortal tab="divisions_hub" auth={auth} refreshSignal={refreshSignal} />
            )}
            {portalTab === 'oos_portal' && p?.isOOS && (
              <OOSVault auth={auth} refreshSignal={refreshSignal} />
            )}
            {isExecTab && p?.isExecutive && (
              <ExecutivePortal tab={portalTab as ExecutiveTab} auth={auth} refreshSignal={refreshSignal} />
            )}
            {portalTab === 'director_vault' && vaultStatus?.isLinkedDirector && (
              <DirectorVault tab="status" auth={auth} refreshSignal={refreshSignal} />
            )}
          </main>
        </div>
      </div>
    );
  }

  // ==================== PUBLIC PORTAL SHELL ====================
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-2 text-xs flex justify-between items-center">
        <span className="font-medium text-slate-600 dark:text-slate-400">Official Department Portal • Lakeview City Roleplay</span>
        <div className="flex items-center gap-4 font-semibold">
          <button onClick={() => setDarkMode(!darkMode)} className="flex items-center gap-1 hover:text-orange-600">
            {darkMode ? <Sun size={13} /> : <Moon size={13} />} {darkMode ? 'Light' : 'Dark'}
          </button>
          {auth ? (
            <>
              <button onClick={() => setMode('portal')} className="text-orange-600 font-bold hover:underline">Open Operations Portal</button>
              <button onClick={handleLogout} className="hover:text-rose-600">Logout</button>
            </>
          ) : (
            <button onClick={() => setPublicPage('login')} className="text-orange-600 font-bold hover:underline">Employee Login</button>
          )}
        </div>
      </div>

      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b-2 border-orange-600 shadow-xs">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => setPublicPage('home')}>
            <img src="/logo.png" alt="Lakeview DOT" className="w-11 h-11 rounded-full object-cover" />
            <div className="border-l-2 border-slate-200 dark:border-slate-700 pl-3">
              <div className="font-black text-base uppercase tracking-tight leading-none">Lakeview DOT</div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">Department of Transportation</div>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-bold uppercase tracking-wider">
{([
  ['home', 'Home'],
  ['about', 'About'],
  ['divisions', 'Divisions'],
  ['announcements', 'Announcements'],
  ['roadwork', 'Roadwork'],
  ['recruitment', 'Recruitment'],
  ['handbook', 'Handbook'],
  ['contact', 'Contact']
] as Array<[PublicPageKey, string]>).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setPublicPage(k)}
                className={`pb-1 transition ${publicPage === k ? 'text-orange-600 border-b-2 border-orange-600' : 'text-slate-600 dark:text-slate-300 hover:text-orange-600'}`}
              >
                {label}
              </button>
            ))}
          </nav>

          <button
            onClick={() => auth ? setMode('portal') : setPublicPage('login')}
            className="bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold uppercase tracking-wider px-5 py-2.5 rounded"
          >
            {auth ? 'My Portal' : 'Portal Login'}
          </button>
        </div>
      </header>

      <PublicPortal
        page={publicPage}
        onNavigate={setPublicPage}
        onLoginSuccess={handleLoginSuccess}
        refreshTrigger={refreshSignal}
        authError={authError}
      />

      <footer className="bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 py-8 px-6 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="LKDOT" className="w-12 h-12 rounded-full object-cover" />
            <div>
              <p>Lakeview City Department of Transportation</p>
            </div>
          </div>
          <div className="flex gap-4 font-semibold">
            <button onClick={() => setPublicPage('recruitment')} className="hover:text-orange-600">Apply</button>
            <button onClick={() => setPublicPage('roadwork')} className="hover:text-orange-600">Roadwork</button>
            <button onClick={() => setPublicPage('login')} className="hover:text-orange-600">Employee Login</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
