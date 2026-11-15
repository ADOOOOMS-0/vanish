import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocationTracker } from '../lib/location-tracker.mjs';

function setup(publish) {
  let time = 100000;
  let watched;
  const reads = [];
  const uploads = [];
  const cleared = [];
  const tracker = createLocationTracker({
    geolocation: {
      watchPosition: success => { watched = success; return 0; },
      clearWatch: id => cleared.push(id),
      getCurrentPosition: (success, error) => reads.push({ success, error }),
    },
    publish: fix => { uploads.push(fix); return publish ? publish() : true; },
    report: () => {},
    accuracyLimit: () => 50,
    now: () => time,
  });
  const fix = (accuracy = 12, timestamp = time) => ({
    coords: { latitude: 49.28, longitude: -123.12, accuracy },
    timestamp,
  });
  tracker.start();
  return { tracker, reads, uploads, cleared, fix, watch: p => watched(p), advance: ms => { time += ms; } };
}

test('a scheduled read uploads a new fix even when the player stays still', async () => {
  const { tracker, reads, uploads, fix, advance } = setup();
  const initial = tracker.refresh();
  reads.shift().success(fix());
  assert.equal(await initial, true);
  advance(8000);
  const update = tracker.refresh();
  reads.shift().success(fix());
  assert.equal(await update, true);
  assert.equal(await tracker.ensureFresh(), true);
  assert.deepEqual(uploads[0], uploads[1]);
  assert.equal(reads.length, 0);
});

test('a GPS-dependent action joins a pending refresh and waits for server acknowledgment', async () => {
  let acknowledge;
  const { tracker, reads, uploads, fix } = setup(() => new Promise(resolve => { acknowledge = resolve; }));
  const scheduled = tracker.refresh();
  let allowed = false;
  const action = tracker.ensureFresh().then(result => { allowed = result; });
  assert.equal(reads.length, 1);
  reads.shift().success(fix());
  assert.equal(uploads.length, 1);
  await Promise.resolve();
  assert.equal(allowed, false);
  acknowledge(true);
  await Promise.all([scheduled, action]);
  assert.equal(allowed, true);
});

test('a cached or imprecise fix cannot unlock a GPS-dependent action', async () => {
  const { tracker, reads, uploads, fix, advance } = setup();
  const initial = tracker.refresh();
  const old = fix();
  reads.shift().success(old);
  await initial;
  advance(21000);
  const stale = tracker.ensureFresh();
  reads.shift().success(old);
  assert.equal(await stale, false);
  assert.equal(uploads.length, 1);
  const imprecise = tracker.ensureFresh();
  reads.shift().success(fix(75));
  assert.equal(await imprecise, false);
  assert.equal(await tracker.ensureFresh(100), true);
});

test('late position callbacks cannot send updates after leaving a room', async () => {
  const { tracker, reads, uploads, cleared, fix, watch } = setup();
  const pending = tracker.refresh();
  tracker.stop();
  watch(fix());
  reads.shift().success(fix());
  assert.equal(await pending, false);
  assert.deepEqual(cleared, [0]);
  assert.equal(uploads.length, 0);
});
