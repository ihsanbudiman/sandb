import { makeBackend, type Transport } from './backend';
import type { Backend, Capabilities } from './types';
import type { CommandName } from './generated/wire';
import { tauriTransport } from './tauri';

// The bridge and demo clients load on first use, so production startup does not parse either one.
function lazyTransport(load: () => Promise<Transport>): Transport {
  let loaded: Promise<Transport> | undefined;
  const transport = () => (loaded ??= load());
  return {
    async call<T>(name: CommandName, args?: Record<string, unknown> | Uint8Array, headers?: Record<string, string>): Promise<T> {
      return (await transport()).call<T>(name, args, headers);
    },
    async stream(name, args, onEvent) {
      return (await transport()).stream(name, args, onEvent);
    },
  };
}

function bridgeTransport(): Transport {
  return lazyTransport(() => import('./http').then((m) => m.httpTransport));
}

function demoTransport(): Transport {
  return lazyTransport(() => import('./mock').then((m) => m.mockTransport));
}

const desktop: Capabilities = {
  fileExport: true,
  quitPrompt: true,
  unsavedFlag: true,
  nativeMenu: true,
  windowEffects: true,
  pageUnload: false,
  updates: true,
  secretStorage: 'encrypted',
  ai: true,
  mcp: true,
  notifications: true,
};

const bridge: Capabilities = {
  fileExport: false,
  quitPrompt: false,
  unsavedFlag: false,
  nativeMenu: false,
  windowEffects: false,
  pageUnload: true,
  updates: false,
  secretStorage: 'memory',
  ai: true,
  mcp: false,
  notifications: false,
};

const demo: Capabilities = {
  fileExport: false,
  quitPrompt: false,
  unsavedFlag: false,
  nativeMenu: false,
  windowEffects: false,
  pageUnload: true,
  updates: false,
  secretStorage: 'none',
  ai: false,
  mcp: false,
  notifications: false,
};

function pick(): Backend {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) return makeBackend(tauriTransport, desktop);
  if (import.meta.env.DEV && import.meta.env.VITE_BACKEND === 'bridge') return makeBackend(bridgeTransport(), bridge);
  if (typeof document !== 'undefined') {
    // Browser tests must prove they are on the isolated demo backend before they run SQL.
    document.documentElement.dataset.sandbBackend = 'mock';
  }
  return makeBackend(demoTransport(), demo);
}

export const api: Backend = pick();

export * from './generated/wire';
export * from './types';
