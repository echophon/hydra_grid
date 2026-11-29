// What Hydra extensions expect: a global Hydra (as in its own editor), loadScript, and setFunction.
import { defs, type Def } from './defs';

/** hear about every function defined from now on, however the extension does it */
export function watchFunctions(hydra: any) {
  const gen = hydra.generator;
  const add = gen._addMethod.bind(gen);
  gen._addMethod = (name: string, t: Def) => {
    const r = add(name, t);
    // Hydra prepends the implicit second color to combining functions' inputs
    defs.add({ ...t, name, inputs: t.type.startsWith('combine') ? t.inputs.slice(1) : t.inputs });
    return r;
  };
}

/** names added by plain assignment, like hydra-abbreviations' `gS.rt = gS.rotate` */
export function findAliases(hydra: any) {
  const proto = hydra.generator.sourceClass.prototype;
  const own = (o: object, k: string) => Object.getOwnPropertyDescriptor(o, k)?.value; // never run a getter
  const known = new Map<unknown, Def>();
  for (const k of Object.keys(proto)) { const d = defs.method(k); if (d?.name === k) known.set(own(proto, k), d); }
  for (const [k, f] of Object.entries(hydra.generator.generators)) { const d = defs.source(k); if (d?.name === k) known.set(f, d); }
  for (const o of [proto, globalThis]) for (const k of Object.keys(o)) {
    const d = typeof own(o, k) === 'function' ? known.get(own(o, k)) : undefined;
    if (d && (d.type === 'src') === (o === globalThis) && d.name !== k) defs.alias(k, d);
  }
}

const loading = new Map<string, Promise<void>>();
/** load a script once; structure edits re-run the code, and must not load it again. Failures may be retried. */
export function loadScript(url: string): Promise<void> {
  const href = new URL(url, document.baseURI).href;
  let p = loading.get(href);
  if (!p) {
    p = new Promise<void>((done, fail) => {
      const s = document.createElement('script');
      let problem = '';
      const broke = (e: ErrorEvent) => { if (e.filename === href || !e.filename) problem = e.message; };
      addEventListener('error', broke);
      const end = (why: string) => { removeEventListener('error', broke); if (!why) return done(); s.remove(); fail(new Error(why)); };
      s.onload = () => end(problem && `${url}: ${problem}`);
      s.onerror = () => end(`couldn’t load ${url}`);
      s.src = href;
      document.head.append(s);
    });
    loading.set(href, p);
    p.catch(() => loading.delete(href));
  }
  return p;
}
