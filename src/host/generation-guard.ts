// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// AXIS IDE is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, version 3 of the License only.
//
// AXIS IDE is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with AXIS IDE.  If not, see <https://www.gnu.org/licenses/>.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Monotonic generation counter for stale-result drops.
 *
 * A caller bumps the guard when new work starts; async continuations compare
 * the generation they captured against the current one and bail out when the
 * guard has moved on. This replaces ad-hoc `let gen = 0; ++gen` counters.
 * Abort/cancellation itself stays with `AbortController` — this only answers
 * "is my generation still the latest?".
 */

export interface GenerationGuard {
  /** Advance the generation and return the new value. */
  bump(): number;
  /** Current generation value. */
  current(): number;
  /** True when `generation` is still the latest. */
  isCurrent(generation: number): boolean;
}

/** Create an independent guard starting at generation 0. */
export function makeGenerationGuard(): GenerationGuard {
  let generation = 0;
  return {
    bump: () => {
      generation += 1;
      return generation;
    },
    current: () => generation,
    isCurrent: (g: number) => g === generation,
  };
}
