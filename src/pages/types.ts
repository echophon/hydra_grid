export const W = 16;
export const H = 8;
export type Put = (x: number, y: number, level: number) => void;
export interface Page {
  name: string;
  hint: string;
  key(x: number, y: number, down: boolean, now: number): void;
  tick?(now: number): void;
  draw(put: Put): void;
  describe(x: number, y: number): string;
  /** may a mouse slide from key to key here? */
  slides?(x: number, y: number): boolean;
  /** all keys are considered up (page switch) */
  release(): void;
}
