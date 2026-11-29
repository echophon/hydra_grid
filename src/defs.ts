// The functions the grid knows: Hydra's own list, plus whatever extensions add with setFunction.
import functions from 'hydra-synth/src/glsl/glsl-functions.js';

export type Kind = 'src' | 'coord' | 'color' | 'combine' | 'combineCoord' | 'unknown';
export interface Def {
  name: string;
  type: Kind;
  inputs: { name: string; type: string; default: number }[];
  glsl?: string;
}

const core: Def[] = (functions.default ?? functions)();

/** Sources and methods are separate: with hydra-abbreviations, s() is solid and .s() is scale. */
export class Defs {
  private sources = new Map<string, Def>();
  private methods = new Map<string, Def>();
  private own = new Set(core.map((d) => d.name));
  /** functions added by extensions, in the order they came */
  readonly extra: Def[] = [];
  /** goes up whenever something is added or changed */
  version = 0;

  constructor() { for (const d of core) this.table(d.type).set(d.name, d); }
  private table(type: Kind) { return type === 'src' ? this.sources : this.methods; }
  source(name: string) { return this.sources.get(name); }
  method(name: string) { return this.methods.get(name); }
  isOwn(name: string) { return this.own.has(name); }

  /** a function was defined (setFunction). Names starting with _ are private to their extension. */
  add(d: Def) {
    if (d.name.startsWith('_')) return;
    const t = this.table(d.type), old = t.get(d.name);
    const inputs = (d.inputs ?? []).map((i) => ({ name: i.name, type: i.type, default: typeof i.default === 'number' ? i.default : NaN })); // a default may be a whole Output
    if (old && old.glsl === d.glsl && JSON.stringify(old.inputs) === JSON.stringify(inputs)) return; // defined again by a re-run
    const def = { name: d.name, type: d.type, inputs, glsl: d.glsl };
    t.set(d.name, def);
    this.version++;
    if (this.own.has(d.name)) return;
    const i = this.extra.findIndex((e) => e.name === d.name);
    if (i < 0) this.extra.push(def); else this.extra[i] = def;
  }
  /** another name for a function we know */
  alias(name: string, d: Def) {
    const t = this.table(d.type);
    if (t.get(name) === d || this.own.has(name)) return;
    if (t.get(name) && t.get(name)!.name === name) return; // a real function has that name
    t.set(name, d);
    this.version++;
  }
}
export const defs = new Defs();

/** code that inserts an extension's function (sources replace the chain's source) */
export const snippet = (d: Def) => (d.type === 'src' ? `${d.name}()` : `.${d.name}(${d.type.startsWith('combine') ? 'osc(8)' : ''})`);
