export const RETURN_RADIUS_METERS = 100;
const RETURN_FIX_MAX_AGE_MS = 30000;

function returnStatus(pause, player, now, distance) {
  const target = pause.targets[player.id];
  const fix = pause.fixes[player.id];
  if (!target || !fix || fix.at > now || now - fix.at >= RETURN_FIX_MAX_AGE_MS) {
    return { ready: false };
  }

  const distanceMeters = distance(target, fix);
  return {
    ready: distanceMeters <= RETURN_RADIUS_METERS,
    returnPosition: fix,
    distanceMeters: Math.ceil(distanceMeters),
  };
}

function resumeIfReady(g, now, { distance, log }, forced = false) {
  const pause = g.pause;
  const players = g.players.filter(player => Object.hasOwn(pause.targets, player.id));
  if (!forced && !players.every(player => returnStatus(pause, player, now, distance).ready)) return;

  const elapsed = now - pause.startedAt;
  g.startAt += elapsed;
  g.hideEndsAt += elapsed;

  function extendDeadline(state, key) {
    if (state[key] > pause.startedAt) state[key] += elapsed;
  }

  if (g.move && !g.move.done) extendDeadline(g.move, "until");
  for (const effect of g.effects ?? []) {
    if (effect.done) continue;
    extendDeadline(effect, "until");
    extendDeadline(effect, "penaltyUntil");
    for (const door of Object.values(effect.doors ?? {})) extendDeadline(door, "retryAt");
  }

  for (const player of players) {
    const {returnPosition} = returnStatus(pause, player, now, distance);
    if (returnPosition) player.pos = returnPosition;
  }
  delete g.pause;
  log(g, "resume", forced ? "The host forced the round to resume." : "Everyone returned to their marked location and the timer resumed.", now);
}

export function pauseAction(g, player, action, now, context) {
  if (!["pause", "resume", "forceResume"].includes(action)) return false;
  if (player.id !== g.hostId) throw new Error("Only the host can pause or resume the round.");
  if (g.phase !== "hiding" && g.phase !== "seeking") throw new Error("The round must be in progress.");

  if (action === "pause") {
    if (g.pause) return true;
    const players = g.players.filter(p => !p.spectatorRequested && (p.team === "hunter" || p.team === "hider"));
    if (players.some(p => !p.pos)) throw new Error("Wait for each player to share a location before pausing.");
    g.pause = {
      startedAt: now,
      returningAt: null,
      targets: Object.fromEntries(players.map(p => [p.id, { lat: p.pos.lat, lng: p.pos.lng }])),
      fixes: {},
    };
    context.log(g, "pause", "The host paused the timer and saved everyone’s location.", now);
    return true;
  }

  if (!g.pause) throw new Error("Pause the round before asking players to return.");
  if (action === "forceResume") {
    resumeIfReady(g, now, context, true);
    return true;
  }
  if (g.pause.returningAt === null) {
    g.pause.returningAt = Math.max(now, g.pause.startedAt);
    context.log(g, "return", "The host asked everyone to return to their marked location.", now);
  }
  resumeIfReady(g, now, context);
  return true;
}

export function pauseLocation(g, player, position, context) {
  const pause = g.pause;
  if (!pause || !Object.hasOwn(pause.targets, player.id)) return;
  if (position.at < pause.startedAt || position.at < (pause.fixes[player.id]?.at ?? -Infinity)) return;

  pause.fixes[player.id] = position;
  if (pause.returningAt !== null) resumeIfReady(g, position.at, context);
}

export function pauseView(g, player, now, distance) {
  const pause = g.pause;
  if (!pause) return null;

  const players = g.players.filter(p => Object.hasOwn(pause.targets, p.id));
  const summary = {
    startedAt: pause.startedAt,
    returning: pause.returningAt !== null,
    readyCount: players.filter(p => returnStatus(pause, p, now, distance).ready).length,
    totalCount: players.length,
  };
  if (!summary.returning || !Object.hasOwn(pause.targets, player.id)) return summary;
  return { ...summary, returnTarget: pause.targets[player.id], ...returnStatus(pause, player, now, distance) };
}
