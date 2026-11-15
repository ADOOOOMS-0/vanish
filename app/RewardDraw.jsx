'use client';
import {useState} from 'react';
import {Radar} from 'lucide-react';

export default function RewardDraw({draw,overLimit,busy,onReveal,onKeep,onResolve}){
  const [chosen,setChosen]=useState([]);
  const count=draw.pickCount??1;
  const revealed=draw.revealed===draw.options.length;
  const canChoose=revealed&&!overLimit&&!busy;
  function select(index){
    if(count===1){onKeep([index]);return}
    setChosen(current=>current.includes(index)?current.filter(i=>i!==index):current.length<count?[...current,index]:current);
  }
  return <>
    <div className="eyebrow">QUESTION REWARD</div>
    <h2>Draw {draw.options.length}. Keep {count}<span>.</span></h2>
    {overLimit?<div className="task-box"><strong>Your hand is over its limit.</strong><button className="secondary" onClick={onResolve}>Use or discard cards first</button></div>:<p>Reveal each card, then select {count===1?'one to keep':`${count} to keep`} for the shared hand.</p>}
    <div className="draw-zone">
      {!revealed&&<button className="card-stack" onClick={onReveal} disabled={busy}><Radar size={40}/><strong>VANISH.</strong><span>REVEAL CARD {draw.revealed+1} / {draw.options.length}</span></button>}
      <div className="revealed-cards">{draw.options.slice(0,draw.revealed).map((card,i)=><button className={`action-card ${card.color}${chosen.includes(i)?' reward-selected':''}`} key={card.instanceId} disabled={!canChoose} aria-pressed={count===1?undefined:chosen.includes(i)} onClick={()=>select(i)}>
        <span className="overline">{card.kind}</span><span className="card-symbol">{card.symbol}</span><h3>{card.name}</h3><p>{card.text}</p><span className="pick-label">{!revealed?'Reveal all cards':chosen.includes(i)?'Selected ✓':count===1?'Keep this card':'Select this card'}</span>
      </button>)}</div>
    </div>
    {count>1&&<button className="primary" disabled={!canChoose||chosen.length!==count} onClick={()=>onKeep(chosen)}>Keep {count} cards · {chosen.length} selected</button>}
    <p className="micro">Your shared hand is visible to hiders and approved spectators.</p>
  </>;
}
