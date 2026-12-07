import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { StatusIndicator } from '../../components/UI';

export function SystemStatus({ wsConnected }: { wsConnected: boolean | null }) {
  const [backendStatus, setBackendStatus] = useState<'online' | 'offline' | 'checking'>('checking');
  const [notificationStatus, setNotificationStatus] = useState<'online' | 'offline' | 'checking'>('checking');

  useEffect(() => {
    async function checkHealth() {
      try {
        const res = await fetch(`${api.defaults.baseURL || 'http://localhost:3001'}/api/health`, { signal: AbortSignal.timeout(5000) });
        if (res.ok) setBackendStatus('online');
        else setBackendStatus('offline');
      } catch {
        setBackendStatus('offline');
      }

      try {
        const res = await fetch(`${api.defaults.baseURL || 'http://localhost:3001'}/api/operations/notifications`, { signal: AbortSignal.timeout(5000) });
        if (res.ok || res.status === 401) setNotificationStatus('online');
        else setNotificationStatus('offline');
      } catch {
        setNotificationStatus('offline');
      }
    }
    checkHealth();
  }, []);

  const wsStatus = wsConnected === null ? 'checking' : (wsConnected ? 'online' : 'offline');

  return (
    <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg border border-purple-500/10 bg-[#050508]/30">
      <div className="flex items-center gap-2">
        <StatusIndicator status={backendStatus as any} label="Backend" />
      </div>
      <div className="w-px h-3 bg-purple-500/20 mx-1" />
      <div className="flex items-center gap-2">
        <StatusIndicator status={wsStatus as any} label="WebSocket" />
      </div>
      <div className="w-px h-3 bg-purple-500/20 mx-1" />
      <div className="flex items-center gap-2">
        <StatusIndicator status={notificationStatus as any} label="Notifications" />
      </div>
    </div>
  );
}