// SPDX-License-Identifier: GPL-3.0-only
export const memory: { readonly buffer: ArrayBuffer };
export function engine_buffer(): number;
export function engine_moves(): number;
export function engine_next(kind: number, value: number, recipient: number): number;
export function engine_score(fuses: number, red: number, yellow: number, green: number, blue: number, white: number): number;
export function engine_over(fuses: number, last: number, red: number, yellow: number, green: number, blue: number, white: number): number;
export function engine_playable(card: number, stackHeight: number): number;
