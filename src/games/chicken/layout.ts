// Board geometry for 小雞過馬路, in lane units (1 unit = one lane height = board height ÷ 9.6).
// Rows from the bottom: 0 = start sidewalk (0.8 units), 1–8 = lanes, 9 = finish sidewalk (0.8 units).

export const BOARD_UNITS = 9.6;

/** Vertical centre of a row, measured from the top of the board, in lane units. */
export function rowY(row: number): number {
  if (row <= 0) return 9.2;
  if (row >= 9) return 0.4;
  return 9.3 - row;
}

/** Top edge of lane k (1–8), from the top of the board, in lane units. */
export function laneTop(k: number): number {
  return 8.8 - k;
}

/** Two-way road: lanes 1–4 drive to the right, lanes 5–8 to the left. */
export function laneDir(lane: number): 1 | -1 {
  return lane <= 4 ? 1 : -1;
}

/** Car footprint in lane units. */
export const CAR_LEN = 1.5;
