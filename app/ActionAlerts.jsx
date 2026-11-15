'use client';
import {useState} from 'react';
import {Radio,X} from 'lucide-react';

export default function ActionAlerts({game,call,blocked=false,onNavigate,timeZone}){
  const [through,setThrough]=useState(0);
  const notices=(game.notices||[]).filter(n=>n.seq>through);
  const current=notices[0];
  if(!current||blocked)return null;
  function dismiss(all=false){
    const seq=all?notices.at(-1).seq:current.seq;
    setThrough(seq);
    void call('ackNotices',{through:seq},true);
  }
  return <div className="modal-backdrop activity-backdrop">
    <section className="modal activity-modal" role="alertdialog" aria-modal="true" aria-label="Game update">
      <button className="modal-close" aria-label="Dismiss update" onClick={()=>dismiss()}><X size={20}/></button>
      <span className="modal-icon"><Radio size={24}/></span>
      <div className="eyebrow">GAME UPDATE · {notices.length} UNREAD</div>
      <h2>{current.title}</h2>
      <p>{current.text}</p>
      <small>{new Date(current.at).toLocaleTimeString([],{timeZone})}</small>
      <div className="answer-buttons">
        <button className="secondary" onClick={()=>dismiss()}>Dismiss</button>
        <button className="primary" onClick={()=>{dismiss();onNavigate(current.tab)}}>Open {current.tab==='field'?'Field':current.tab==='questions'?'Clues':'Cards'}</button>
      </div>
      {notices.length>1&&<button className="secondary" onClick={()=>dismiss(true)}>Dismiss all updates</button>}
    </section>
  </div>;
}
