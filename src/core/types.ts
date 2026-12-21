// Core types. Pure data: the whole game state is plain JSON so it can be
// saved, hashed, cloned and (later) sent over a network unchanged.

export type LocId = 'CP' | 'EMB' | 'HY' | 'TS' | 'AT' | 'ES' | 'CH' | 'GV' | 'WS' | 'BB';
export type HeroId = 'cap' | 'iron' | 'thor' | 'hulk' | 'widow' | 'witch';
export type OrderId = 'bots' | 'deploy' | 'seize' | 'strike' | 'sorcery' | 'fortify' | 'accelerate';
export type GambitId = 'ambush' | 'shock' | 'snare' | 'gaze' | 'decoy' | 'siphon';
export type Seat = 'human' | 'ai';

export type Phase = 'setupEngines' | 'plot' | 'chooseHero' | 'heroTurn' | 'doomTurn' | 'gameOver';

export interface HeroState {
  id: HeroId;
  loc: LocId;
  hp: number;
  maxHp: number;
  acted: boolean;
  xp: number;
  level: 1 | 2 | 3;
  // stats for the results screen
  kos: number;
  dmgDoom: number;
  dmgEngines: number;
  botsDestroyed: number;
  rescued: number;
}

export interface EngineState {
  id: number;
  loc: LocId;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface GambitMarker {
  loc: LocId;
  card: GambitId;
}

export interface DoomState {
  loc: LocId;
  hp: number;
  maxHp: number;
  energy: number;
  track: OrderId[]; // index 0 = cheapest slot (cost 1)
  hand: GambitId[];
  deck: GambitId[];
  discard: GambitId[];
  unbound: boolean;
  rise: number; // how many Doom Rises marks the Clock has passed
}

export interface TurnState {
  hero: HeroId;
  ap: number;
  boost: number; // extra dice for the next roll
  secondWindUsed: boolean;
  powerUsed: boolean;
  freeMoveUsed: boolean;
  ended: boolean;
}

export interface GameStats {
  civiliansCaptured: number;
  civiliansRescued: number;
  engineDestroyedRounds: number[];
  unboundRound: number;
  clockFrom: { tick: number; ko: number; capture: number; accelerate: number };
  ordersUsed: Record<OrderId, number>;
  gambitsTriggered: number;
  gambitsDisarmed: number;
  doomPasses: number;
  levelUps: { hero: HeroId; level: number; round: number }[];
}

export interface GameState {
  version: 1;
  seed: number;
  rng: [number, number, number, number];
  numHeroes: 4 | 5;
  seats: { doom: Seat; heroes: Partial<Record<HeroId, Seat>> };
  heroes: HeroState[];
  doom: DoomState;
  engines: EngineState[];
  bots: Record<LocId, number>;
  civilians: Record<LocId, number>;
  gambits: GambitMarker[];
  clock: number;
  clockMax: number;
  resolve: number;
  round: number;
  phase: Phase;
  turn: TurnState | null;
  plotDone: boolean;
  winner: 'heroes' | 'doom' | null;
  winReason: string;
  stats: GameStats;
  actionCount: number;
  log: LogLine[];
}

export interface LogLine {
  n: number;
  round: number;
  side: 'hero' | 'doom' | 'sys';
  text: string;
}

// ---------- Actions ----------
export type FightTarget = 'bots' | 'engine' | 'doom';

export type Action =
  | { type: 'placeEngines'; locs: LocId[] }
  | { type: 'plot'; placements: { card: GambitId; loc: LocId }[] }
  | { type: 'chooseHero'; hero: HeroId }
  | { type: 'move'; to: LocId }
  | { type: 'fight'; loc: LocId; target: 'bots' | 'doom' }
  | { type: 'sabotage' }
  | { type: 'rescue' }
  | { type: 'recover' }
  | { type: 'power'; loc?: LocId; target?: FightTarget; slot?: number }
  | { type: 'resolve'; spend: 'boost' | 'secondWind' | 'assemble' }
  | { type: 'endTurn' }
  | { type: 'order'; order: 'bots'; from: LocId; to: LocId; target?: HeroId }
  | { type: 'order'; order: 'deploy'; locs: LocId[] }
  | { type: 'order'; order: 'seize' }
  | { type: 'order'; order: 'strike'; to: LocId; target?: HeroId }
  | { type: 'order'; order: 'sorcery'; mode: 'bolt'; target: HeroId }
  | { type: 'order'; order: 'sorcery'; mode: 'teleport'; to: LocId }
  | { type: 'order'; order: 'fortify'; mode: 'engine'; engine: number }
  | { type: 'order'; order: 'fortify'; mode: 'heal' }
  | { type: 'order'; order: 'accelerate' }
  | { type: 'doomPass' };

export type OrderAction = Extract<Action, { type: 'order' }>;

// ---------- Events (for the log, animations and sound) ----------
export type GameEvent =
  | { k: 'round'; round: number }
  | { k: 'clock'; delta: number; total: number; reason: string }
  | { k: 'energy'; delta: number; total: number; reason: string }
  | { k: 'roll'; side: 'hero' | 'doom'; who: string; label: string; dice: number[]; rerolled?: number[]; hits: number }
  | { k: 'move'; hero: HeroId; from: LocId; to: LocId; how: 'walk' | 'fly' | 'quinjet' | 'assemble' | 'ko' }
  | { k: 'doomMove'; from: LocId; to: LocId; how: 'walk' | 'teleport' }
  | { k: 'heroDamage'; hero: HeroId; amount: number; blocked: number; hp: number }
  | { k: 'heroHeal'; hero: HeroId; amount: number; hp: number }
  | { k: 'ko'; hero: HeroId }
  | { k: 'doomDamage'; amount: number; hp: number }
  | { k: 'doomHeal'; amount: number; hp: number }
  | { k: 'engineDamage'; engine: number; amount: number; hp: number }
  | { k: 'engineRepair'; engine: number; amount: number; hp: number }
  | { k: 'engineDestroyed'; engine: number; loc: LocId }
  | { k: 'unbound' }
  | { k: 'doomRise'; tier: number }
  | { k: 'bots'; loc: LocId; delta: number; total: number; reason: string }
  | { k: 'botsMove'; from: LocId; to: LocId; n: number }
  | { k: 'rescue'; hero: HeroId; loc: LocId; n: number }
  | { k: 'capture'; loc: LocId; n: number }
  | { k: 'civilians'; loc: LocId; delta: number; total: number }
  | { k: 'resolve'; delta: number; total: number; reason: string }
  | { k: 'gambitPlaced'; loc: LocId }
  | { k: 'gambit'; card: GambitId; loc: LocId; hero: HeroId; disarmed: boolean }
  | { k: 'order'; order: OrderId; cost: number }
  | { k: 'doomPass' }
  | { k: 'power'; hero: HeroId }
  | { k: 'xp'; hero: HeroId; delta: number; total: number }
  | { k: 'levelUp'; hero: HeroId; level: 2 | 3; title: string; hpGain: number }
  | { k: 'turnStart'; hero: HeroId }
  | { k: 'turnEnd'; hero: HeroId }
  | { k: 'gameOver'; winner: 'heroes' | 'doom'; reason: string }
  | { k: 'log'; side: 'hero' | 'doom' | 'sys'; text: string };
