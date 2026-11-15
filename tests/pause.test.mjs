import test from 'node:test';
import assert from 'node:assert/strict';
import { distance } from '../lib/game.mjs';
import { pauseAction, pauseLocation, pauseView } from '../lib/pause.mjs';

const t = 1_800_000_000_000;
const point = { lat: 49.26, lng: -123.15 };
const nearby = { ...point, lat: point.lat + 0.0005 };
const far = { ...point, lat: point.lat + 0.002 };
const context = { distance, log: (game, type) => game.log.push(type) };

function round() {
  return {
    hostId: 'host', phase: 'seeking', startAt: t - 60000, hideEndsAt: t - 30000,
    players: [
      { id: 'host', team: 'hider', pos: { ...point, at: t, accuracy: 5 } },
      { id: 'hunter', team: 'hunter', pos: { ...point, at: t, accuracy: 5 } },
      { id: 'spectator', team: 'spectator' },
    ],
    effects: [{ until: t + 10000, penaltyUntil: t + 10000, doors: {
      first: { retryAt: t + 8000 }, second: { retryAt: t - 1000 },
    } }],
    move: { until: t + 4000 },
    log: [],
  };
}

test('only the host can pause and the map positions stay frozen during the break', () => {
  const g = round();
  const [host, hunter, spectator] = g.players;
  assert.throws(() => pauseAction(g, hunter, 'pause', t, context), /Only the host/);
  assert.equal(pauseAction(g, host, 'pause', t, context), true);
  pauseLocation(g, hunter, { ...far, at: t + 1000, accuracy: 5 }, context);
  assert.deepEqual(hunter.pos, { ...point, at: t, accuracy: 5 });
  assert.deepEqual(pauseView(g, spectator, t + 1000, distance), {
    startedAt: t, returning: false, readyCount: 0, totalCount: 2,
  });
  assert.throws(() => pauseAction(g, hunter, 'resume', t + 1000, context), /Only the host/);
  pauseAction(g, host, 'resume', t + 5000, context);
  pauseLocation(g, hunter, { ...far, at: t + 6000, accuracy: 5 }, context);
  assert.equal(pauseView(g, host, t + 6000, distance).returnPosition, undefined);
  assert.equal(pauseView(g, spectator, t + 6000, distance).returnTarget, undefined);
  assert.equal(pauseView(g, hunter, t + 6000, distance).returnPosition.lat, far.lat);
  assert.equal(pauseView(g, hunter, t + 6000, distance).ready, false);
  assert.deepEqual(hunter.pos, { ...point, at: t, accuracy: 5 });
});

test('return needs fresh fixes from all players and preserves remaining timer durations', () => {
  const g = round();
  const [host, hunter] = g.players;
  pauseAction(g, host, 'pause', t, context);
  pauseAction(g, host, 'resume', t + 1000, context);
  pauseLocation(g, host, { ...point, at: t - 1, accuracy: 5 }, context);
  assert.equal(pauseView(g, host, t + 1000, distance).ready, false);
  pauseLocation(g, host, { ...nearby, at: t + 2000, accuracy: 5 }, context);
  pauseAction(g, host, 'resume', t + 3000, context);
  assert.equal(pauseView(g, host, t + 3000, distance).readyCount, 1);
  pauseLocation(g, hunter, { ...far, at: t + 4000, accuracy: 101 }, context);
  assert.ok(g.pause);
  pauseLocation(g, hunter, { ...point, at: t + 32000, accuracy: 5 }, context);
  assert.ok(g.pause, 'the host fix has expired');
  pauseLocation(g, host, { ...nearby, at: t + 33000, accuracy: 200 }, context);
  assert.equal(g.pause, undefined);
  assert.equal(g.startAt, t - 27000);
  assert.equal(g.hideEndsAt, t + 3000);
  assert.equal(g.effects[0].until, t + 43000);
  assert.equal(g.effects[0].penaltyUntil, t + 43000);
  assert.equal(g.effects[0].doors.first.retryAt, t + 41000);
  assert.equal(g.effects[0].doors.second.retryAt, t - 1000);
  assert.equal(g.move.until, t + 37000);
  assert.deepEqual(host.pos, { ...nearby, at: t + 33000, accuracy: 200 });
  assert.deepEqual(g.log, ['pause', 'return', 'resume']);
});

test('the host can force resume while other players are far away or have no fresh fix', () => {
  const g=round(), [host,hunter]=g.players;
  pauseAction(g,host,'pause',t,context);
  pauseLocation(g,hunter,{...far,at:t+500,accuracy:150},context);
  assert.throws(()=>pauseAction(g,hunter,'forceResume',t+1000,context),/Only the host/);
  assert.equal(pauseAction(g,host,'forceResume',t+1000,context),true);
  assert.equal(g.pause,undefined);
  assert.equal(g.hideEndsAt,t-29000);
  assert.equal(hunter.pos.lat,far.lat);
  assert.equal(host.pos.at,t);
});

test('fresh fixes already inside the return radius resume as soon as the host checks',()=>{
  const g=round(), [host,hunter]=g.players;
  pauseAction(g,host,'pause',t,context);
  pauseLocation(g,host,{...nearby,at:t+500,accuracy:150},context);
  pauseLocation(g,hunter,{...nearby,at:t+500,accuracy:150},context);
  assert.ok(g.pause);
  pauseAction(g,host,'resume',t+1000,context);
  assert.equal(g.pause,undefined);
});
