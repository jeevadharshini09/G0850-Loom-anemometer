import { updateAnemometers } from './anemometer.js';
import { createAudioController } from './audio.js';
import { GAME_CONFIG, GAME_STATES, PALETTE } from './config.js';
import { updateEmpSystem } from './emp.js';
import { createInputManager } from './input.js';
import { getLevelBlueprint, LEVELS } from './levels.js';
import { spawnBurst, spawnShuttleTrail, updateParticles } from './particles.js';
import { updatePlayer } from './player.js';
import { renderEntities } from './render/entityRenderer.js';
import { renderHud } from './render/hudRenderer.js';
import { renderLoftBackground } from './render/loftRenderer.js';
import {
  createGameState,
  loadLevelIntoState,
  recordBestTime,
  transitionMode,
} from './state.js';
import { updateTowers } from './towers.js';
import { updateWarpThreads } from './warpThreads.js';

/**
 * Advances one deterministic simulation frame of G0850: Loom Anemometer.
 * Exported separately from DOM/RAF wiring for automated testing.
 */
export function stepGame(state, inputState, dt, audio = null) {
  const safeDt = Math.min(Math.max(0, dt), GAME_CONFIG.maxDt);

  if (state.mode === GAME_STATES.PAUSED) {
    return state.mode;
  }

  state.elapsed += safeDt;

  if (state.statusMessageTimer > 0) {
    state.statusMessageTimer = Math.max(0, state.statusMessageTimer - safeDt);
  }

  // Always animate subtle wind/thread motion in background when not playing
  if (state.mode !== GAME_STATES.PLAYING) {
    updateAnemometers(state, safeDt);
    updateWarpThreads(state, safeDt);
    updateParticles(state, safeDt);
    return state.mode;
  }

  state.levelTime += safeDt;

  if (state.shakeTimer > 0) {
    state.shakeTimer = Math.max(0, state.shakeTimer - safeDt);
  }

  const blueprint = getLevelBlueprint(state.levelIndex);
  const playerResult = updatePlayer(state, inputState, blueprint.bounds, safeDt);
  if (playerResult.rotated && audio) {
    audio.playRotorTick();
  }

  state.trailTimer = (state.trailTimer ?? 0) + safeDt;
  if (state.trailTimer >= 0.065) {
    state.trailTimer = 0;
    spawnShuttleTrail(state);
  }

  const prevEmpSecond = Math.ceil(state.emp.timer);
  const empResult = updateEmpSystem(state, safeDt);
  const nextEmpSecond = Math.ceil(state.emp.timer);
  if (empResult.pulsed) {
    spawnBurst(state, state.emp.pulseOriginX, state.emp.pulseOriginY, {
      count: 14,
      color: PALETTE.empPulse,
      speedMin: 45,
      speedMax: 140,
      life: 0.6,
      size: 3.2,
    });
    if (audio) {
      audio.playEmpPulse();
    }
  } else if (
    audio &&
    typeof audio.playEmpWarningTick === 'function' &&
    nextEmpSecond < prevEmpSecond &&
    nextEmpSecond > 0 &&
    nextEmpSecond <= 3
  ) {
    audio.playEmpWarningTick();
  }

  const warpResult = updateWarpThreads(state, safeDt, blueprint.bounds);
  if (warpResult.hit) {
    state.shakeTimer = 0.25;
    spawnBurst(state, state.player.x, state.player.y, {
      count: 16,
      color: PALETTE.warpThread,
      speedMin: 55,
      speedMax: 160,
      life: 0.55,
      size: 3.5,
    });
    if (inputState) {
      inputState.moveTarget = null;
    }
    if (audio) {
      audio.playWarpHit();
    }
    if (state.mode === GAME_STATES.GAME_OVER && audio) {
      audio.playFailTone();
    }
    updateParticles(state, safeDt);
    return state.mode;
  }

  updateAnemometers(state, safeDt);

  const prevMode = state.mode;
  const wasBalanced = state.allBalanced;
  const towerResult = updateTowers(state, safeDt);
  updateParticles(state, safeDt);

  if (
    !wasBalanced &&
    towerResult.allBalanced &&
    !towerResult.levelCleared &&
    audio &&
    typeof audio.playBalancedChime === 'function'
  ) {
    audio.playBalancedChime();
  }

  if (prevMode === GAME_STATES.PLAYING && state.mode === GAME_STATES.GAME_OVER && audio) {
    audio.playFailTone();
    return state.mode;
  }

  if (towerResult.levelCleared) {
    for (const tower of state.towers) {
      spawnBurst(state, tower.x, tower.y, {
        count: 12,
        color: PALETTE.tapestryGold,
        speedMin: 40,
        speedMax: 125,
        life: 0.85,
        size: 3.4,
      });
    }
    recordBestTime(state);
    const isLastLevel = state.levelIndex >= LEVELS.length - 1;
    transitionMode(
      state,
      isLastLevel ? GAME_STATES.VICTORY : GAME_STATES.LEVEL_COMPLETE,
    );
    if (audio) {
      audio.playVictoryChime();
    }
  }

  return state.mode;
}

/**
 * Creates and starts the interactive HTML5 Canvas game controller.
 */
export function createGameController(canvas, uiCallbacks = {}) {
  const ctx = canvas.getContext('2d');
  const audio = createAudioController();
  const state = createGameState(0, getLevelBlueprint(0));

  let rafId = null;
  let lastTimestamp = 0;

  function syncUi() {
    if (uiCallbacks.onStateChange) {
      uiCallbacks.onStateChange(state);
    }
  }

  function startLevel(levelIndex, immediatePlay = true) {
    const blueprint = getLevelBlueprint(levelIndex);
    loadLevelIntoState(state, levelIndex, blueprint);
    input.clearTransient();
    transitionMode(state, immediatePlay ? GAME_STATES.PLAYING : GAME_STATES.MENU);
    syncUi();
  }

  function restartCurrentLevel() {
    startLevel(state.levelIndex, true);
  }

  function handleConfirm() {
    if (state.mode === GAME_STATES.MENU) {
      transitionMode(state, GAME_STATES.PLAYING);
      syncUi();
    } else if (state.mode === GAME_STATES.LEVEL_COMPLETE) {
      const nextIndex = Math.min(LEVELS.length - 1, state.levelIndex + 1);
      startLevel(nextIndex, true);
    } else if (state.mode === GAME_STATES.GAME_OVER) {
      restartCurrentLevel();
    } else if (state.mode === GAME_STATES.VICTORY) {
      startLevel(0, true);
    }
  }

  function toggleMute() {
    state.muted = !state.muted;
    audio.setMuted(state.muted);
    syncUi();
    return state.muted;
  }

  function togglePause() {
    if (state.mode === GAME_STATES.PLAYING) {
      transitionMode(state, GAME_STATES.PAUSED);
      input.clearTransient();
      audio.playPauseToggle?.();
      syncUi();
    } else if (state.mode === GAME_STATES.PAUSED) {
      transitionMode(state, GAME_STATES.PLAYING);
      audio.playPauseToggle?.();
      syncUi();
    }
    return state.mode;
  }

  const input = createInputManager(canvas, () => state, {
    onRestart: restartCurrentLevel,
    onConfirm: handleConfirm,
    onToggleMute: toggleMute,
    onTogglePause: togglePause,
    onRotorAdjust: () => audio.playRotorTick(),
  });

  function render() {
    ctx.save();
    if (state.shakeTimer > 0) {
      const mag = state.shakeTimer * 18;
      const sx = Math.sin(state.elapsed * 95) * mag;
      const sy = Math.cos(state.elapsed * 110) * mag * 0.7;
      ctx.translate(sx, sy);
    }
    renderLoftBackground(ctx, state);
    renderEntities(ctx, state, input.state);
    ctx.restore();
    renderHud(ctx, state);
  }

  function loop(timestamp) {
    if (!lastTimestamp) {
      lastTimestamp = timestamp;
    }
    const dt = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;

    const prevMode = state.mode;
    stepGame(state, input.state, dt, audio);
    if (state.mode !== prevMode) {
      syncUi();
    }

    render();
    rafId = window.requestAnimationFrame(loop);
  }

  return {
    state,
    start() {
      syncUi();
      if (rafId === null) {
        lastTimestamp = 0;
        rafId = window.requestAnimationFrame(loop);
      }
    },
    stop() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      input.destroy();
    },
    startLevel,
    restartCurrentLevel,
    toggleMute,
    togglePause,
  };
}
