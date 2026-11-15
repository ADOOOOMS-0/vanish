'use client';
import {useState} from 'react';

export default function RoomControls({game,busy,call,confirm,formatTime}){
  const [duration,setDuration]=useState('30');
  const minutes=duration==='permanent'?null:Number(duration);
  const live=game.phase==='hiding'||game.phase==='seeking';
  const [swapPlayer,setSwapPlayer]=useState('');
  const first=game.players.find(player=>player.id===swapPlayer);
  const opponents=game.players.filter(player=>first&&['hunter','hider'].includes(player.team)&&player.team!==first.team);
  const [swapWith,setSwapWith]=useState('');
  const second=opponents.find(player=>player.id===swapWith);
  return <>
    <h2>Manage room<span>.</span></h2>
    <label>Ban duration<select value={duration} onChange={event=>setDuration(event.target.value)}>
      <option value="15">15 minutes</option><option value="30">30 minutes</option>
      <option value="60">1 hour</option><option value="1440">24 hours</option>
      <option value="permanent">Permanent (life of this room)</option>
    </select></label>
    {live&&<details className="task-box">
      <summary>Swap teams</summary>
      <p>Exchange two opposing players at once, including in a two-player round.</p>
      <label>First player<select value={swapPlayer} onChange={event=>{setSwapPlayer(event.target.value);setSwapWith('')}}>
        <option value="">Choose a player</option>
        {game.players.filter(player=>['hunter','hider'].includes(player.team)).map(player=><option key={player.id} value={player.id}>{player.name} · {player.team}</option>)}
      </select></label>
      <label>Opposing player<select value={second?.id||''} disabled={!first} onChange={event=>setSwapWith(event.target.value)}>
        <option value="">Choose an opponent</option>
        {opponents.map(player=><option key={player.id} value={player.id}>{player.name} · {player.team}</option>)}
      </select></label>
      <button className="secondary" disabled={busy||!first||!second} onClick={()=>confirm({
        type:'swapTeams',id:first.id,otherId:second.id,text:`Swap teams for ${first.name} and ${second.name}?`,
      })}>Swap players</button>
    </details>}
    {game.players.map(player=>{
      const self=player.id===game.meId;
      const roles=player.spectatorRequested?['unassigned','spectator']:
        self?['hunter','hider']:['hunter','hider','spectator',...(!live||player.team==='unassigned'?['unassigned']:[])];
      return <div className="task-box" key={player.id}>
      <strong>{player.name}{self?' (you · host)':''}</strong>
      <p>{player.spectatorRequested?'Spectator request':player.pausedJoin?'Waiting for a team':player.team}</p>
      {(live||game.phase==='lobby'||player.spectatorRequested)&&
        <label>Role for {player.name}<select disabled={busy} value={player.team} onChange={event=>{
          const team=event.target.value;
          if(live)confirm({type:'team',id:player.id,team,text:`Change ${player.name}’s role to ${team}?`});
          else void call('team',{playerId:player.id,team});
        }}>{roles.map(role=><option key={role} value={role} disabled={(live||player.spectatorRequested)&&role==='unassigned'}>{role[0].toUpperCase()+role.slice(1)}</option>)}</select></label>}
      {player.spectatorRequested&&<button className="secondary" disabled={busy} onClick={()=>call('remove',{playerId:player.id})}>Decline request</button>}
      {!self&&<>
      {['hunter','hider'].includes(player.team)&&<button className="secondary" disabled={busy} onClick={()=>confirm({type:'transferHost',id:player.id,text:`Make ${player.name} the host? They will take over the room controls.`})}>Make host</button>}
      <button className="danger-text" disabled={busy} onClick={()=>confirm({type:'ban',id:player.id,minutes,text:`Ban ${player.name} ${minutes===null?'for the life of this room':`for ${minutes} minutes`}?`})}>Ban player</button>
      </>}
    </div>})}
    {!!game.bans?.length&&<h3>Room bans</h3>}
    {game.bans?.map(ban=><div className="task-box" key={ban.id}>
      <strong>{ban.name}</strong><p>{ban.until===null?'Permanent':`Expires ${formatTime(ban.until)}`}</p>
      <button className="secondary" disabled={busy} onClick={()=>call('unban',{playerId:ban.id})}>Lift ban</button>
    </div>)}
  </>;
}
