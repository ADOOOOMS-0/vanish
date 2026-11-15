'use client';
import {useMemo} from 'react';
import Map from './Map';

export default function QuestionRadius({question,players,meId,now}){
  const hiders=useMemo(()=>players.filter(p=>p.team==='hider').map(p=>({...p,anchor:undefined})),[players]);
  const questions=useMemo(()=>[question],[question]);
  if(!question.center)return null;
  const radius=question.meters>=1000?`${question.meters/1000} km`:`${question.meters} m`;
  return <figure className="question-radius">
    <div className="question-radius-heading"><strong>{radius} radius</strong><span>{question.relation==='inside'?'Within the circle?':'Outside the circle?'}</span></div>
    <div className="question-radius-map" role="region" aria-label={`${radius} radius around ${question.askedName}'s question location`}>
      <Map key={question.id} focusQuestion={question} questions={questions} players={hiders} meId={meId} now={now}/>
    </div>
    <figcaption>The circle is centered on {question.askedName}’s location when asked. Purple pins show your team’s last synced positions.</figcaption>
  </figure>;
}
