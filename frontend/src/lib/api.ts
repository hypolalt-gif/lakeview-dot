import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001';
export const DISCORD_CLIENT_ID = import.meta.env.VITE_DISCORD_CLIENT_ID || '1569636166414766182';
export const DISCORD_INVITE_LINK = import.meta.env.VITE_DISCORD_INVITE_LINK || 'https://discord.gg/N8sB6XTXxC';

export function getRedirectUri() {
  return import.meta.env.VITE_DISCORD_REDIRECT_URI || `${window.location.origin}/`;
}

export function getDiscordLoginUrl() {
  return `https://discord.com/api/oauth2/authorize?client_id=${DISCORD_CLIENT_ID}&redirect_uri=${encodeURIComponent(getRedirectUri())}&response_type=code&scope=identify`;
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
  isFTO: boolean;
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
