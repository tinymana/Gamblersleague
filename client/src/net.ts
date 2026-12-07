/** WebSocket connection with automatic reconnect and token resume. */
import type { C2S, S2C } from '../../shared/src/protocol';

/** The league's hosted server (Render). Used when the game is served from another site, e.g. GitHub Pages. */
export const LEAGUE_SERVER = 'wss://gamblers-league.onrender.com/ws';

/**
 * Server address: ?server= query → saved choice → build-time VITE_SERVER_URL → same origin when
 * the page comes from the server itself (Render, localhost) → the hosted league server.
 */
export function serverUrl(): string {
  const q = new URLSearchParams(location.search).get('server');
  if (q) {
    try {
      localStorage.setItem('gl.server', q);
    } catch {}
    return toWs(q);
  }
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('gl.server');
  } catch {}
  if (saved) return toWs(saved);
  const env = import.meta.env.VITE_SERVER_URL;
  if (env) return toWs(env);
  const host = location.hostname;
  const servedByGameServer = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.onrender.com') || /^\d+\.\d+\.\d+\.\d+$/.test(host);
  if (servedByGameServer) return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  return LEAGUE_SERVER;
}

function toWs(u: string): string {
  let url = u.trim().replace(/^http/, 'ws');
  if (!/^wss?:\/\//.test(url)) url = `wss://${url}`;
  if (!/\/ws\/?$/.test(url)) url = url.replace(/\/$/, '') + '/ws';
  return url;
}

const tokenKey = (url: string) => `gl.token:${url}`;
export const loadToken = (url: string): string | null => {
  try {
    return localStorage.getItem(tokenKey(url));
  } catch {
    return null;
  }
};
export const saveToken = (url: string, token: string | null) => {
  try {
    if (token) localStorage.setItem(tokenKey(url), token);
    else localStorage.removeItem(tokenKey(url));
  } catch {}
};

type Status = 'connecting' | 'open' | 'closed';

export class Net {
  private ws: WebSocket | null = null;
  private handlers = new Set<(m: S2C) => void>();
  private statusHandlers = new Set<(s: Status) => void>();
  private retry = 0;
  private wantOpen = false;
  /** Sent first on every (re)connect: the resume or join request. */
  hello: C2S | null = null;
  status: Status = 'closed';

  constructor(readonly url: string) {}

  on(fn: (m: S2C) => void): () => void {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }

  onStatus(fn: (s: Status) => void): () => void {
    this.statusHandlers.add(fn);
    return () => this.statusHandlers.delete(fn);
  }

  private setStatus(s: Status) {
    this.status = s;
    for (const f of this.statusHandlers) f(s);
  }

  connect(): void {
    this.wantOpen = true;
    if (this.ws && this.ws.readyState <= 1) return;
    this.setStatus('connecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setStatus('open');
      if (this.hello) ws.send(JSON.stringify(this.hello));
    };
    ws.onmessage = (e) => {
      let msg: S2C;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.t === 'error' && msg.fatal) this.wantOpen = false;
      for (const f of this.handlers) f(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setStatus('closed');
      if (this.wantOpen) {
        const delay = Math.min(8000, 500 * 2 ** this.retry++);
        setTimeout(() => this.wantOpen && this.connect(), delay);
      }
    };
  }

  send(msg: C2S): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close(): void {
    this.wantOpen = false;
    this.ws?.close();
  }
}
