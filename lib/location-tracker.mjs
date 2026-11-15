const OPTIONS = { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 };
const MAX_FIX_AGE = 20000; // Refresh before the server's 30-second deadline.

export function createLocationTracker({ geolocation, publish, report, accuracyLimit, now = Date.now }) {
  let active = false;
  let denied = false;
  let generation = 0;
  let watchId = null;
  let accepted = null;
  let reading = null;
  let sending = null;

  function ready(limit = accuracyLimit()) {
    return !!accepted && now() - accepted.timestamp < MAX_FIX_AGE && accepted.accuracy <= limit;
  }

  function stop() {
    active = false;
    generation++;
    if (watchId !== null) geolocation.clearWatch(watchId);
    watchId = null;
    accepted = null;
    reading = null;
    sending = null;
  }

  function failed(error, source) {
    if (source !== generation || !active) return;
    if (error.code === 1) {
      denied = true;
      stop();
      report('error', 'Allow location access in your browser settings to resume GPS.');
    } else if (!ready()) {
      report('finding', '');
    }
  }

  async function submit(position, source, requested) {
    while (sending) {
      if (!requested) return false;
      await sending;
    }
    if (!active || source !== generation) return false;
    const { latitude: lat, longitude: lng, accuracy } = position.coords;
    const timestamp = Number.isFinite(position.timestamp) ? Math.min(now(), position.timestamp) : now();
    if (now() - timestamp >= MAX_FIX_AGE || (accepted && timestamp <= accepted.timestamp)) return ready();
    // Keep a recent good fix if the location provider briefly becomes less precise.
    if (ready() && accuracy > accuracyLimit()) return true;
    if (accepted && now() - accepted.sentAt < 2500 && accuracy >= accepted.accuracy) return ready();

    const pending = (async () => {
      try {
        const result = await publish({ lat, lng, accuracy });
        if (!result || !active || source !== generation) return false;
        accepted = { accuracy, timestamp, sentAt: now() };
        report(ready() ? 'on' : 'finding', '');
        return ready();
      } catch {
        return false;
      }
    })();
    sending = pending;
    try { return await pending; }
    finally { if (sending === pending) sending = null; }
  }

  function refresh() {
    if (!active) return Promise.resolve(false);
    if (reading) return reading;
    const source = generation;
    if (!ready()) report('finding', '');
    const pending = new Promise((resolve) => {
      geolocation.getCurrentPosition(
        (position) => resolve(submit(position, source, true)),
        (error) => { failed(error, source); resolve(false); },
        OPTIONS,
      );
    });
    reading = pending;
    return pending.finally(() => { if (reading === pending) reading = null; });
  }

  function start(retry = false) {
    if (active || (denied && !retry)) return;
    if (!geolocation) {
      report('error', 'Location is unavailable in this browser.');
      return;
    }
    denied = false;
    active = true;
    const source = ++generation;
    report('finding', '');
    watchId = geolocation.watchPosition(
      (position) => { void submit(position, source, false); },
      (error) => failed(error, source),
      OPTIONS,
    );
  }

  async function ensureFresh(limit = accuracyLimit()) {
    if (ready(limit)) return true;
    await refresh();
    return ready(limit);
  }

  return { start, stop, refresh, ensureFresh };
}
