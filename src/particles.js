import { CANVAS_HEIGHT, CANVAS_WIDTH, PALETTE } from './config.js';

export const MAX_PARTICLES = 120;
export const AMBIENT_MOTE_COUNT = 24;

/**
 * Creates a small ambient + burst particle state container.
 * Uses deterministic initial spacing so simulation tests stay repeatable.
 */
export function createParticleState() {
  const motes = [];
  for (let i = 0; i < AMBIENT_MOTE_COUNT; i += 1) {
    const t = i / AMBIENT_MOTE_COUNT;
    motes.push({
      x: ((i * 197) % CANVAS_WIDTH),
      y: 175 + ((i * 89) % (CANVAS_HEIGHT - 210)),
      vx: 10 + (i % 5) * 4,
      vy: -3 + (i % 3) * 2.5,
      size: 1.4 + (i % 3) * 0.7,
      alpha: 0.16 + (i % 4) * 0.06,
      phase: t * Math.PI * 2,
    });
  }

  return {
    motes,
    bursts: [],
  };
}

/**
 * Emits a radial burst of short-lived particles (e.g., EMP spark, warp snag, clear shimmer).
 */
export function spawnBurst(state, x, y, options = {}) {
  if (!state.particles) {
    return 0;
  }

  const {
    count = 10,
    color = PALETTE.windStream,
    speedMin = 35,
    speedMax = 115,
    life = 0.55,
    size = 3,
  } = options;

  let added = 0;
  for (let i = 0; i < count; i += 1) {
    if (state.particles.bursts.length >= MAX_PARTICLES) {
      state.particles.bursts.shift();
    }
    const angle = (Math.PI * 2 * i) / count + (state.elapsed * 1.7 + i * 0.37) % 0.4;
    const speedRatio = count > 1 ? (i % 4) / 3 : 0.5;
    const speed = speedMin + (speedMax - speedMin) * speedRatio;
    state.particles.bursts.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life,
      maxLife: life,
      size: size * (0.75 + (i % 3) * 0.2),
      color,
    });
    added += 1;
  }
  return added;
}

/**
 * Spawns a subtle shuttle wake trail particle behind the moving player shuttle.
 */
export function spawnShuttleTrail(state) {
  if (!state.particles || !state.player) {
    return;
  }
  const speed = Math.hypot(state.player.vx, state.player.vy);
  if (speed < 40) {
    return;
  }
  if (state.particles.bursts.length >= MAX_PARTICLES) {
    state.particles.bursts.shift();
  }
  state.particles.bursts.push({
    x: state.player.x - Math.cos(state.player.facingAngle) * 10,
    y: state.player.y - Math.sin(state.player.facingAngle) * 10,
    vx: -state.player.vx * 0.08,
    vy: -state.player.vy * 0.08,
    life: 0.28,
    maxLife: 0.28,
    size: 2.8,
    color: PALETTE.shuttleTrim,
  });
}

/**
 * Advances ambient loft lint motes and active burst/trail particles.
 */
export function updateParticles(state, dt) {
  if (!state.particles) {
    return;
  }

  // Ambient dust/lint motes drift faster when towers are energized
  const avgWind =
    state.towers && state.towers.length > 0
      ? state.towers.reduce((sum, t) => sum + t.currentWind, 0) / state.towers.length
      : 0;
  const windBoost = 1 + (avgWind / 100) * 1.1;

  for (const mote of state.particles.motes) {
    mote.phase += dt * 1.3;
    mote.x += mote.vx * windBoost * dt;
    mote.y += (mote.vy + Math.sin(mote.phase) * 5) * dt;

    if (mote.x > CANVAS_WIDTH + 8) mote.x = -8;
    if (mote.x < -8) mote.x = CANVAS_WIDTH + 8;
    if (mote.y < 168) mote.y = CANVAS_HEIGHT - 38;
    if (mote.y > CANVAS_HEIGHT - 34) mote.y = 172;
  }

  const nextBursts = [];
  for (const p of state.particles.bursts) {
    const nextLife = p.life - dt;
    if (nextLife > 0) {
      p.life = nextLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.max(0, 1 - dt * 2.2);
      p.vy *= Math.max(0, 1 - dt * 2.2);
      nextBursts.push(p);
    }
  }
  state.particles.bursts = nextBursts;
}
