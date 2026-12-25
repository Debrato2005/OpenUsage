import type { Rgb } from './field';

const names: Record<string, string> = { 'unlit-high': '--unlit-high', 'unlit-low': '--unlit-low', gap: '--unlit-gap', shine: '--shine', tick: '--tick', other: '--lit-other', usual: '--lit-usual', peak: '--lit-peak', low: '--lit-low', warn: '--lit-warn', strong: '--text-strong', line: '--line', edge: '--control-border' };
const steps = ['', '-high', '-low', '-mid'];
/** The canvas takes its colours from the names of the theme, so the theme has one home. */
export function resolver() {
  const style = getComputedStyle(document.documentElement);
  return (ink: string): Rgb => {
    const [slot, step] = ink.split(':'), hex = style.getPropertyValue(names[ink] ?? `--lit-${slot}${steps[Number(step ?? 0)] ?? ''}`).trim().slice(1);
    // The build writes #ffffff as #fff.
    const value = parseInt(hex.length === 3 ? hex.replace(/./g, '$&$&') : hex, 16);
    return Number.isNaN(value) ? [233, 226, 211] : [value >> 16 & 255, value >> 8 & 255, value & 255];
  };
}
