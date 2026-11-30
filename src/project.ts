// The project's own presets folder, through the dev server (presets-server.js). Not there when hosted elsewhere.
import type { Dir } from './folder';

const URL = '/api/presets', headers = { 'x-hydra-grid': '1' };
async function ask(path = '', init: RequestInit = {}) {
  const r = await fetch(URL + path, { ...init, headers });
  const body = await r.json().catch(() => ({ error: `the server answered ${r.status}` }));
  if (!r.ok || body.error) throw new Error(body.error ?? `the server answered ${r.status}`);
  return body;
}
export async function projectDir(): Promise<Dir | undefined> {
  let name: string;
  try { const b = await ask(); if (!Array.isArray(b.files)) return; name = `${b.name}/`; } catch { return; }
  return {
    name,
    async *values() { for (const f of (await ask()).files) yield { kind: 'file', name: f.name, getFile: async () => ({ text: async () => f.text }) }; },
    async getFileHandle(file) {
      return { createWritable: async () => { let s = ''; return { write: async (t: string) => { s = t; }, close: async () => { await ask(`/${encodeURIComponent(file)}`, { method: 'PUT', body: s }); } }; } };
    },
    removeEntry: async (file) => { await ask(`/${encodeURIComponent(file)}`, { method: 'DELETE' }); },
  };
}
