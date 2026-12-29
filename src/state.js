import { GAME_CONFIG, GAME_STATES } from './config.js';
import { createParticleState } from './particles.js';

/**
 * Creates a fresh mutable game state object for a given level index and blueprint.
 */
export function createGameState(levelIndex = 0, levelBlueprint = null) {
  const state = {
    mode: GAME_STATES.MENU,
    levelIndex,
    elapsed: 0,
    levelTime: 0,
    bestTimes: {},
    muted: false,

    // Stealth / alert tracking
    alert: 0,
    maxAlert: GAME_CONFIG.maxAlert,
    failReason: '',

    // Equalization tracking
    equalizeHoldTimer: 0,
    equalizeHoldRequired: GAME_CONFIG.equalizeHoldSeconds,
    allBalanced: false,

    // Active entities (populated via loadLevelIntoState)
    levelMeta: null,
    player: {
      x: 160,
      y: 320,
      vx: 0,
      vy: 0,
      radius: GAME_CONFIG.playerRadius,
      facingAngle: 0,
      invulnTimer: 0,
      activeNodeId: null,
    },
    nodes: [],
    towers: [],
    warpThreads: [],

    // EMP state
    emp: {
      interval: 10,
      timer: 10,
      lockDuration: 4.5,
      lastUsedNodeId: null,
      lockedNodeId: null,
      lockTimer: 0,
      pulseWaveRadius: 0,
      pulseWaveAlpha: 0,
      pulseOriginX: 480,
      pulseOriginY: 300,
    },

    // UI / feedback
    selectedNodeIndex: 0,
    statusMessage: '',
    statusMessageTimer: 0,
    shakeTimer: 0,
    trailTimer: 0,
    particles: createParticleState(),
  };

  if (levelBlueprint) {
    loadLevelIntoState(state, levelIndex, levelBlueprint);
  }

  return state;
}

/**
 * Populates an existing state container with a level blueprint without replacing
 * top-level references like `muted`.
 */
export function loadLevelIntoState(state, levelIndex, levelBlueprint) {
  state.levelIndex = levelIndex;
  state.elapsed = 0;
  state.levelTime = 0;
  state.alert = 0;
  state.failReason = '';
  state.equalizeHoldTimer = 0;
  state.allBalanced = false;
  state.selectedNodeIndex = 0;
  state.shakeTimer = 0;
  state.trailTimer = 0;
  state.particles = createParticleState();

  state.levelMeta = {
    id: levelBlueprint.id,
    name: levelBlueprint.name,
    subtitle: levelBlueprint.subtitle,
    targetWind: levelBlueprint.targetWind,
    tolerance: levelBlueprint.tolerance ?? GAME_CONFIG.equalizeTolerance,
    holdSeconds: levelBlueprint.holdSeconds ?? GAME_CONFIG.equalizeHoldSeconds,
  };
  state.equalizeHoldRequired = state.levelMeta.holdSeconds;

  state.player.x = levelBlueprint.playerStart.x;
  state.player.y = levelBlueprint.playerStart.y;
  state.player.vx = 0;
  state.player.vy = 0;
  state.player.facingAngle = 0;
  state.player.invulnTimer = 0;
  state.player.activeNodeId = null;

  state.nodes = levelBlueprint.nodes.map((node) => ({
    id: node.id,
    label: node.label,
    x: node.x,
    y: node.y,
    angleDeg: node.initialAngleDeg,
    targetAngleDeg: node.initialAngleDeg,
    power: node.power ?? 100,
    spinPhase: 0,
    spinSpeed: 0,
    links: node.links.map((link) => ({ ...link })),
    locked: false,
    lockTimer: 0,
  }));

  state.towers = levelBlueprint.towers.map((tower) => ({
    id: tower.id,
    label: tower.label,
    x: tower.x,
    y: tower.y,
    currentWind: tower.initialWind ?? 0,
    targetWind: levelBlueprint.targetWind,
    rawInputWind: tower.initialWind ?? 0,
    balanced: false,
    overdriven: false,
  }));

  state.warpThreads = (levelBlueprint.warpThreads ?? []).map((thread) => ({
    ...thread,
    x1: thread.baseX1,
    y1: thread.baseY1,
    x2: thread.baseX2,
    y2: thread.baseY2,
    phase: thread.phaseOffset ?? 0,
  }));

  state.emp = {
    interval: levelBlueprint.empInterval,
    timer: levelBlueprint.empInterval,
    lockDuration: levelBlueprint.empLockDuration,
    lastUsedNodeId: null,
    lockedNodeId: null,
    lockTimer: 0,
    pulseWaveRadius: 0,
    pulseWaveAlpha: 0,
    pulseOriginX: levelBlueprint.empOrigin?.x ?? 480,
    pulseOriginY: levelBlueprint.empOrigin?.y ?? 300,
  };

  setStatusMessage(state, levelBlueprint.introHint ?? `${levelBlueprint.name}: Equalize all tower gauges!`, 4.0);
  return state;
}

/**
 * Transitions the game state machine to a valid next mode.
 */
export function transitionMode(state, nextMode, reason = '') {
  const validModes = Object.values(GAME_STATES);
  if (!validModes.includes(nextMode)) {
    throw new Error(`Invalid game mode: ${nextMode}`);
  }
  state.mode = nextMode;
  if (nextMode === GAME_STATES.GAME_OVER) {
    state.failReason = reason || 'Loft alert reached 100%!';
  } else if (nextMode === GAME_STATES.PLAYING) {
    state.failReason = '';
  }
  return state.mode;
}

/**
 * Sets a temporary banner status message for HUD feedback.
 */
export function setStatusMessage(state, message, duration = 2.5) {
  state.statusMessage = message;
  state.statusMessageTimer = duration;
}

/**
 * Adjusts stealth alert safely within [0, maxAlert] and triggers GAME_OVER on breach.
 */
export function addAlert(state, delta, reason = 'Detected by tapestry loft sensors!') {
  if (state.mode !== GAME_STATES.PLAYING) {
    return state.alert;
  }
  state.alert = Math.max(0, Math.min(state.maxAlert, state.alert + delta));
  if (state.alert >= state.maxAlert) {
    transitionMode(state, GAME_STATES.GAME_OVER, reason);
  }
  return state.alert;
}

/**
 * Formats a duration in seconds as `MM:SS.d` for HUD and overlay readouts.
 */
export function formatDuration(seconds) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalTenths = Math.floor(safe * 10 + 1e-6);
  const mins = Math.floor(totalTenths / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

/**
 * Records a completed level time if it beats the current best for that level.
 */
export function recordBestTime(state) {
  const id = state.levelMeta?.id ?? state.levelIndex + 1;
  const prev = state.bestTimes[id];
  if (prev === undefined || state.levelTime < prev) {
    state.bestTimes[id] = state.levelTime;
    return true;
  }
  return false;
}
