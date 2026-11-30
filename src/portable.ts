// What a shared sketch needs to play its modulation in a Hydra that doesn't have the grid.
import source from './library.js?raw';

export const LIB = source.trim();
const BLOCK = /\n*\/\/ ---- lfo and mod[^\n]*\n[^]*?\n\/\/ ----[ \t]*(?=\n|$)/;
/** where the definitions are in a text */
export function libIn(text: string): [number, number] | undefined {
  const m = BLOCK.exec(text);
  return m ? [m.index + /^\n*/.exec(m[0])![0].length, m.index + m[0].length] : undefined;
}
export const withoutLib = (text: string) => text.replace(BLOCK, '');
/** the definitions at the end if they're used, and not if they aren't */
export function withLib(text: string): string {
  const rest = withoutLib(text), needs = /(?<![\w$.])(lfo|mod|mute)\s*\(/.test(rest);
  if (!needs) return rest;
  const at = libIn(text);
  return at && text.slice(...at) === LIB ? text : `${rest.replace(/\s+$/, '')}\n\n${LIB}\n`;
}
/** the same definitions, for the grid's own use */
export const portable = new Function(`${LIB}\nreturn { mod, mute }`) as () => { mod: unknown; mute: unknown };
