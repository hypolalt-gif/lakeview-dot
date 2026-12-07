import { useState } from 'react';
import { Clock } from 'lucide-react';

export function OOSVaultSettings({ auth }: { auth: any }) {
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.getItem('lkdot_theme') === 'dark');
  const [notifications, setNotifications] = useState<boolean>(true);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2"><Clock size={18} className="text-purple-400" /> Vault Settings</h2>
        <p className="text-[10px] text-slate-500 mt-1">Configure your OOS Vault experience and session preferences.</p>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-white uppercase tracking-tighter text-[10px] mb-1">Theme</h3>
              <p className="text-[10px] text-slate-500">Dark or light interface mode.</p>
            </div>
            <button
              onClick={() => { setDarkMode(!darkMode); localStorage.setItem('lkdot_theme', darkMode ? 'false' : 'true'); document.documentElement.classList.toggle('dark', !darkMode); }}
              className={`w-14 h-7 rounded-full border-2 p-0.5 transition-all ${darkMode ? 'bg-purple-600 border-purple-600' : 'border-slate-600'} flex items-center justify-between`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-md transform transition-transform ${darkMode ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-purple-500/5">
            <div>
              <h3 className="font-bold text-sm text-white uppercase tracking-tighter text-[10px] mb-1">Notifications</h3>
              <p className="text-[10px] text-slate-500">Receive real-time OOS updates via WebSocket.</p>
            </div>
            <button
              onClick={() => setNotifications(!notifications)}
              className={`w-14 h-7 rounded-full border-2 p-0.5 transition-all ${notifications ? 'bg-purple-600 border-purple-600' : 'border-slate-600'} flex items-center justify-between`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-md transform transition-transform ${notifications ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-white uppercase tracking-tighter text-[10px] mb-1">Your Access</h3>
              <p className="text-[10px] text-slate-500">{auth.employee?.display_name || 'Unknown'} — {auth.employee?.rank || 'User'}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-[10px] text-emerald-400 font-bold">Authenticated</span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-purple-500/5">
            <div>
              <h3 className="font-bold text-sm text-white uppercase tracking-tighter text-[10px] mb-1">OOS Permissions</h3>
              <p className="text-[10px] text-slate-500">Your current vault access level.</p>
            </div>
            <div className="flex gap-2">
              <span className="px-2 py-1 rounded border border-purple-500/20 bg-purple-500/5 text-[10px] text-purple-400 font-bold">OOS Member</span>
              <span className="px-2 py-1 rounded border border-purple-500/20 bg-purple-500/5 text-[10px] text-purple-400 font-bold">Case Access</span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-purple-500/5">
            <div>
              <h3 className="font-bold text-sm text-white uppercase tracking-tighter text-[10px] mb-1">Vault Entrance</h3>
              <p className="text-[10px] text-slate-500">Skip the vault entrance on future visits.</p>
            </div>
            <span className="text-[10px] text-purple-400 font-bold">Remembered</span>
          </div>
        </div>
      </div>

      <div className="bg-[#0a0a0f] border border-purple-500/10 rounded-lg p-3">
        <div className="space-y-3">
          <h3 className="font-bold text-[9px] text-white uppercase tracking-tighter mb-3">Security Notice</h3>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            All OOS Vault access is logged and audit-tracked. Unauthorized access attempts are recorded. Do not share your credentials. Evidence downloads and access are integrity-verified via SHA-256 hashing.
          </p>
        </div>
      </div>
    </div>
  );
}
