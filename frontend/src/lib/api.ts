import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001';
export const DISCORD_CLIENT_ID = import.meta.env.VITE_DISCORD_CLIENT_ID || '1569636166414766182';
export const DISCORD_INVITE_LINK = import.meta.env.VITE_DISCORD_INVITE_LINK || 'https://discord.gg/N8sB6XTXxC';

export function getRedirectUri() {
  return import.meta.env.VITE_DISCORD_REDIRECT_URI || `${window.location.origin}/`;
}

export function startDiscordLogin() {
  const stateBytes = window.crypto.getRandomValues(new Uint8Array(32));
  const state = Array.from(stateBytes, byte => byte.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('lkdot_discord_oauth_state', state);

  const authorizeUrl = new URL('https://discord.com/api/oauth2/authorize');
  authorizeUrl.searchParams.set('client_id', DISCORD_CLIENT_ID);
  authorizeUrl.searchParams.set('redirect_uri', getRedirectUri());
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('scope', 'identify');
  authorizeUrl.searchParams.set('state', state);
  window.location.assign(authorizeUrl.toString());
}

export function consumeDiscordOAuthState(receivedState: string | null) {
  const expectedState = sessionStorage.getItem('lkdot_discord_oauth_state');
  sessionStorage.removeItem('lkdot_discord_oauth_state');
  return Boolean(expectedState && receivedState && expectedState === receivedState);
}

export function getDiscordAvatarUrl(user?: { discord_id?: string | number | null; discord_avatar?: string | null } | null) {
  if (!user?.discord_id || !user.discord_avatar) return null;
  const extension = user.discord_avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${encodeURIComponent(String(user.discord_id))}/${encodeURIComponent(user.discord_avatar)}.${extension}?size=64`;
}

export const api = axios.create({
  baseURL: API_URL,
  timeout: 15000
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export interface Permissions {
  rankLevel: number;
  divisions: string[];
  isEmployee: boolean;
  isManagement: boolean;
  isExecutive: boolean;
  isDeputy: boolean;
  isDirector: boolean;
  isAdmin: boolean;
  isOOS: boolean;
  isOOSSupervisor: boolean;
  isOOSLead: boolean;
  canReviewOOS: boolean;
  canLeadOOS: boolean;
  isFTO: boolean;
  divisionRoles: Record<string, 'Member' | 'Supervisor' | 'Director'>;
}

export interface AuthState {
  user: any;
  employee: any;
  permissions: Permissions;
}

export function formatDateTime(dt?: string | null) {
  if (!dt) return '—';
  const normalized = dt.includes('T') || dt.endsWith('Z') ? dt : dt.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dt;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDateOnly(dt?: string | null) {
  if (!dt) return '—';
  const normalized = dt.includes('T') || dt.endsWith('Z') ? dt : dt.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dt;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
