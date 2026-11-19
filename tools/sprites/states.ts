// The Ghost animation states that `npm run sprites` generates from tools/sprites/ghost-source.svg
// (design.md "Ghost_UI", Calm_Style and motion). Each state shows one option of each slot in the
// source, turns or shifts some parts into a pose, and adds calm motions. Its still frame is the
// same pose with no motion, which the Ghost_UI shows while the reduced-motion preference is on
// (Requirement 14 criterion 7). Every motion starts and ends at the pose, so a state ends on its
// still frame.

/** No motion runs longer than this. Movement that starts by itself and stops within 5 seconds needs no pause button (WCAG 2.2.2). */
export const MAX_MOTION_MS = 5_000;
/**
 * Each step between two keyframes takes at least this long, so no part changes direction more
 * than about three times a second, and nothing looks like shaking (Calm_Style, 2.9, 8.11).
 */
export const MIN_STEP_MS = 350;
/** The farthest a motion moves a part from its pose, in units of the source's viewBox. */
export const MAX_SHIFT = 6;
/** The largest turn a motion gives a part from its pose, in degrees. */
export const MAX_TURN = 20;

/** The slots in the source. Each state picks one option of each, or none. */
export const SLOTS = ['eyes', 'mouth', 'arm-left', 'arm-right', 'thought'] as const;
export type Slot = (typeof SLOTS)[number];

interface MotionTiming {
  /** How long each step between two keyframes takes. */
  readonly stepsMs: readonly number[];
  /** How many times the motion plays. */
  readonly repeat: number;
}

/**
 * A motion of one part. A translate motion moves the part by [x, y] at each keyframe, in the
 * part's own frame, so a turned arm moves along its length. A rotate motion turns the part by an
 * angle in degrees around its data-pivot. The first and last keyframes are the pose.
 */
export type Motion =
  | (MotionTiming & { readonly type: 'translate'; readonly keyframes: readonly (readonly [x: number, y: number])[] })
  | (MotionTiming & { readonly type: 'rotate'; readonly keyframes: readonly number[] });

export interface GhostStateSpec {
  /** The state's name in GHOST_STATES, and its file name in src/ui/sprites/. */
  readonly name: string;
  /** What the state shows and when the Ghost_UI uses it, for the generated module's comment. */
  readonly use: string;
  /** The option that each slot shows, by id, or null for none. */
  readonly slots: Readonly<Record<Slot, string | null>>;
  /** The turn of each part that has a data-pivot, in degrees. A positive turn is clockwise. */
  readonly turns: Readonly<Record<string, number>>;
  /** Parts moved by [x, y] from where the source draws them. */
  readonly shifts?: Readonly<Record<string, readonly [x: number, y: number]>>;
  /** The motion of each part that moves. */
  readonly motions: Readonly<Record<string, Motion>>;
}

/** The whole Ghost rises a little and settles, twice. */
const FLOAT: Motion = { type: 'translate', keyframes: [[0, 0], [0, -3], [0, 0]], stepsMs: [1_200, 1_200], repeat: 2 };
/** The whole Ghost gives two small hops. */
const HOP: Motion = { type: 'translate', keyframes: [[0, 0], [0, -4], [0, 0]], stepsMs: [450, 450], repeat: 2 };
/** A raised arm waves twice. */
const WAVE: Motion = { type: 'rotate', keyframes: [0, -16, 0, -16, 0], stepsMs: [400, 400, 400, 400], repeat: 1 };
/** A pointing arm reaches a little further three times. The right arm reaches toward +x, the left toward -x. */
const reach = (x: number): Motion => ({ type: 'translate', keyframes: [[0, 0], [x, 0], [0, 0]], stepsMs: [450, 450], repeat: 3 });

/** The arms hang at the Ghost's sides. */
const ARMS_DOWN = { 'arm-left': -40, 'arm-right': 40 };
const RESTING = { eyes: 'eyes-open', mouth: 'mouth-smile', 'arm-left': 'arm-left-nub', 'arm-right': 'arm-right-nub', thought: null };

/** Every Ghost animation state, in the order that GHOST_STATES in src/ui/sprites/index.ts lists them. */
export const GHOST_STATE_SPECS: readonly GhostStateSpec[] = [
  {
    name: 'idle',
    use: 'Floats with a smile. For the Page_Summary, notices, and other messages.',
    slots: RESTING,
    turns: ARMS_DOWN,
    motions: { ghost: FLOAT },
  },
  {
    name: 'wave',
    use: 'Waves hello. For an Unsolicited_Offer.',
    slots: RESTING,
    turns: { 'arm-left': -40, 'arm-right': -50 },
    motions: { ghost: FLOAT, 'arm-right': WAVE },
  },
  {
    name: 'think',
    use: 'Looks up at a thought. For the waiting message.',
    slots: { ...RESTING, mouth: 'mouth-small', thought: 'thought-dots' },
    turns: ARMS_DOWN,
    shifts: { face: [3, -3] },
    motions: { ghost: FLOAT },
  },
  {
    name: 'point-left',
    use: 'Points and looks to its left. For a Guidance_Step whose Target_Element is left of the Ghost.',
    slots: { ...RESTING, 'arm-left': 'arm-left-reach' },
    turns: { 'arm-left': 0, 'arm-right': 40 },
    shifts: { face: [-4, 0] },
    motions: { ghost: FLOAT, 'arm-left': reach(-3) },
  },
  {
    name: 'point-right',
    use: 'Points and looks to its right. For a Guidance_Step whose Target_Element is right of the Ghost.',
    slots: { ...RESTING, 'arm-right': 'arm-right-reach' },
    turns: { 'arm-left': -40, 'arm-right': 0 },
    shifts: { face: [4, 0] },
    motions: { ghost: FLOAT, 'arm-right': reach(3) },
  },
  {
    name: 'point-up',
    use: 'Points and looks up. For a Guidance_Step whose Target_Element is above the Ghost.',
    slots: { ...RESTING, 'arm-right': 'arm-right-reach' },
    turns: { 'arm-left': -40, 'arm-right': -75 },
    shifts: { face: [1, -4] },
    motions: { ghost: FLOAT, 'arm-right': reach(3) },
  },
  {
    name: 'point-down',
    use: 'Points and looks down. For a Guidance_Step whose Target_Element is below the Ghost.',
    slots: { ...RESTING, 'arm-right': 'arm-right-reach' },
    turns: { 'arm-left': -40, 'arm-right': 55 },
    shifts: { face: [2, 4] },
    motions: { ghost: FLOAT, 'arm-right': reach(3) },
  },
  {
    name: 'careful',
    use: 'Looks calm and careful, with its arms in. For a Scam_Warning.',
    slots: { ...RESTING, mouth: 'mouth-small' },
    turns: { 'arm-left': -55, 'arm-right': 55 },
    motions: { ghost: FLOAT },
  },
  {
    name: 'happy',
    use: 'Smiles with its eyes closed and its arms open. For a finished task, such as the end of Show_Me_Mode.',
    slots: { ...RESTING, eyes: 'eyes-happy', mouth: 'mouth-grin' },
    turns: { 'arm-left': 15, 'arm-right': -15 },
    motions: { ghost: HOP },
  },
];
