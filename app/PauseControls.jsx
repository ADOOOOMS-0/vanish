'use client';
import { LocateFixed, Pause, Play } from 'lucide-react';
import { RETURN_RADIUS_METERS } from '../lib/pause.mjs';

function returnMessage(pause) {
  if (pause.ready) return 'You are within range. Stay here until everyone returns.';
  if (!pause.returnPosition) return 'Keep location access on while the game gets a fresh GPS fix.';
  return `Your marked location is ${pause.distanceMeters} m away. Return within ${RETURN_RADIUS_METERS} m.`;
}

export default function PauseControls({ game, busy, call, onMap }) {
  if (!game || !['hiding', 'seeking'].includes(game.phase)) return null;

  const host = game.meId === game.hostId;
  const pause = game.pause;
  if (!pause) {
    return host ? <button className="secondary" disabled={busy} onClick={() => call('pause')}>
      <Pause size={16} /> Pause timer
    </button> : null;
  }

  let title = 'Timer paused';
  if (pause.returning) title = pause.returnTarget ? 'Return to your marked location' : 'Waiting for players to return';

  return <section className="task-box" aria-label="Paused round">
    <strong>{title}</strong>
    {pause.returning ? <>
      <p role="status">{pause.readyCount} of {pause.totalCount} players have returned.</p>
      {pause.returnTarget && <>
        <p>{returnMessage(pause)}</p>
        <button className="secondary" onClick={onMap}><LocateFixed size={16} /> Open return map</button>
      </>}
    </> : <>
      <p>The timer and map markers are frozen. You can move freely during the break. Play resumes when everyone returns within {RETURN_RADIUS_METERS} m of their mark.</p>
      {host && <button className="primary" disabled={busy} onClick={() => call('resume')}>
        <Play size={16} /> Start return check
      </button>}
    </>}
    {host && <button className="secondary" disabled={busy} onClick={() => call('forceResume')}>
      <Play size={16} /> Force resume
    </button>}
  </section>;
}
