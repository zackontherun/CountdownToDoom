// Every form has its own colour, and it colours everything at once: the portrait, the attacks, the
// light round the hero and their name.
import { HEROES } from '../core/data';
import type { HeroId } from '../core/types';

export type Glow = {
  ink: string; // the main colour
  spark: string; // the second colour in the same light
  tone: string; // laid over the portrait
};
const forms: Record<HeroId, [Glow, Glow, Glow]> = {
  // Red, white and blue. Then lightning, borrowed.
  cap: [
    { ink: HEROES.cap.color, spark: '#bcd3ff', tone: 'transparent' },
    { ink: '#6f9dff', spark: '#ff4d5e', tone: 'transparent' },
    { ink: '#c9ecff', spark: '#ffffff', tone: '#8fd4ff66' },
  ],
  // Repulsors. Extremis burns under the skin. Then every arc reactor at once.
  iron: [
    { ink: HEROES.iron.color, spark: '#ffb14a', tone: 'transparent' },
    { ink: '#ff8a1c', spark: '#ffd98a', tone: '#ff7a0f9c' },
    { ink: '#63e3ff', spark: '#e8fbff', tone: '#3fd2ff80' },
  ],
  // His own lightning is blue. The Odinforce is gold. The runes give off their own blue light.
  thor: [
    { ink: HEROES.thor.color, spark: HEROES.thor.color, tone: 'transparent' },
    { ink: '#ffc21f', spark: '#fff0b8', tone: '#ffae00d9' },
    { ink: '#8fe0ff', spark: '#ffc21f', tone: 'transparent' },
  ],
  // Gamma, and then too much of it.
  hulk: [
    { ink: HEROES.hulk.color, spark: '#d7ffd0', tone: 'transparent' },
    { ink: '#5dff3f', spark: '#dcffd2', tone: '#3dff2466' },
    { ink: '#bcff2e', spark: '#f6ffd4', tone: '#a6ff1a8c' },
  ],
  widow: [
    { ink: HEROES.widow.color, spark: HEROES.widow.color, tone: 'transparent' },
    { ink: '#ff3838', spark: '#ffb02e', tone: '#ff1f1f80' },
    { ink: '#ff1f3d', spark: '#ffe6e6', tone: '#ff0f2ea6' },
  ],
  // Chaos magic is red. The Darkhold makes it darker.
  witch: [
    { ink: HEROES.witch.color, spark: '#ff3d57', tone: 'transparent' },
    { ink: '#e8152f', spark: '#ff6a3c', tone: '#c4001c99' },
    { ink: '#ff4a5e', spark: '#ffffff', tone: '#ff2a4680' },
  ],
};
export const glowOf = (id: HeroId, level = 1): Glow => forms[id][Math.max(1, Math.min(3, level)) - 1];
