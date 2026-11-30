// The project's presets folder, for the page: a page can't open a folder by its path, but its server can.
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const NAME = /^[^.\\/\0][^\\/\0]*\.js$/i;

/** @param {string} folder */
export function presetsServer(folder) {
  const dir = resolve(folder);
  let queue = Promise.resolve(), n = 0;
  async function handle(req, res) {
    const send = (code, body = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
    // Presets are code that runs. Other websites, and other machines, must not be able to write (or read) them:
    // they can't send this header, and a name that only points at this machine isn't localhost.
    const { host = '', origin } = req.headers;
    if (!LOCAL.test(host) || (origin && origin !== `http://${host}`) || req.headers['x-hydra-grid'] !== '1') return send(403, { error: 'not from this page' });
    if (req.method === 'GET') {
      await mkdir(dir, { recursive: true });
      const files = (await readdir(dir, { withFileTypes: true })).filter((f) => f.isFile() && NAME.test(f.name));
      return send(200, { name: basename(dir), path: dir, files: await Promise.all(files.map(async (f) => ({ name: f.name, text: await readFile(join(dir, f.name), 'utf8') }))) });
    }
    const name = decodeURIComponent((req.url ?? '').split('?')[0].slice(1));
    if (!NAME.test(name)) return send(400, { error: `not a preset’s name: ${name}` });
    if (req.method === 'DELETE') { await rm(join(dir, name), { force: true }); return send(200); }
    if (req.method !== 'PUT') return send(405, { error: 'GET, PUT or DELETE' });
    const parts = [];
    for await (const c of req) parts.push(c);
    const temp = join(dir, `.${process.pid}-${++n}.tmp`); // whole or not at all
    await mkdir(dir, { recursive: true });
    try { await writeFile(temp, Buffer.concat(parts)); await rename(temp, join(dir, name)); } catch (e) { await rm(temp, { force: true }); throw e; }
    send(200);
  }
  const use = (server) => { server.middlewares.use('/api/presets', (req, res) => {
    queue = queue.then(() => handle(req, res)).catch((e) => { if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: String(e.message ?? e) })); });
  }); };
  return { name: 'presets-folder', configureServer: use, configurePreviewServer: use };
}
