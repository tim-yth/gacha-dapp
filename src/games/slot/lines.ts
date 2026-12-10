// Pay-line presentation: colours, side-marker positions and overlay paths.
import { SLOT_LINES } from '../../../shared/games/slot';

/** One system colour per line (index = line). */
export const LINE_COLOR = [
  'var(--sys-red)',
  'var(--sys-blue)',
  'var(--sys-green)',
  'var(--sys-orange)',
  'var(--sys-purple)',
  'var(--sys-teal)',
  'var(--sys-pink)',
  'var(--sys-indigo)',
  'var(--sys-yellow)',
  'var(--sys-cyan)',
] as const;

/** Number colour on a solid marker (dark on yellow, white elsewhere). */
export const LINE_INK = LINE_COLOR.map((c) => (c === 'var(--sys-yellow)' ? 'rgba(0, 0, 0, 0.78)' : '#ffffff'));

/**
 * Side markers sit next to the row each line starts and ends on (every line
 * starts and ends on the same row), clustered per row; straight lines sit on
 * the row centre. Values are in cells from the top of the reel window.
 */
export const MARKER_Y: readonly number[] = (() => {
  const y = new Array<number>(SLOT_LINES.length).fill(0);
  const groups: [number[], number[]][] = [
    [[5, 0, 9, 3], [0.125, 0.375, 0.625, 0.875]],
    [[7, 1, 8], [1.2, 1.5, 1.8]],
    [[4, 2, 6], [2.2, 2.5, 2.8]],
  ];
  for (const [lines, ys] of groups) lines.forEach((l, i) => (y[l] = ys[i]));
  return y;
})();

/** Overlay polyline for a line in window units (5 × 3 cells), marker to marker. */
export function linePoints(line: number): string {
  const rows = SLOT_LINES[line];
  const my = MARKER_Y[line];
  const p: string[] = [`0,${my}`];
  rows.forEach((row, reel) => p.push(`${reel + 0.5},${row + 0.5}`));
  p.push(`5,${my}`);
  return p.join(' ');
}

/** Cells (reel, row) covered by the first `count` reels of a line. */
export function lineCells(line: number, count: number): [number, number][] {
  return SLOT_LINES[line].slice(0, count).map((row, reel) => [reel, row]);
}
