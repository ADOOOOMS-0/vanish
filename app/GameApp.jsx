'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,ArrowRight,MapPin,Radio,Users,Settings2,X,Check,ChevronRight,Copy,Plus,LocateFixed,Maximize,Radar,Clock3,CircleHelp,Layers3,Trophy,LogOut,ShieldCheck,Eye,EyeOff,BookOpen,RefreshCw,AlertTriangle,Snowflake,Footprints,ScanLine,Sparkles,CheckCheck,CheckCircle2} from 'lucide-react';
import Map from './Map';
import ActionAlerts from './ActionAlerts';
import RoomControls from './RoomControls';
import {useAlertSound} from './alert-sound';
import {AskQuestion,AnswerQuestion,QuestionRulesEditor,answerLabel,questionLabel} from './Questions';
import RewardDraw from './RewardDraw';
import PauseControls from './PauseControls';
import CardRoom,{ProofViewer} from './CardRoom';
import SoloLab from './SoloLab';
import {SOLO_NAME} from '../lib/solo.mjs';
import {CARD_TYPES,totalTime} from '../lib/cards.mjs';
import {FIELDS,DECK,LOCATION_STALE_MS,QUESTION_GPS_ACCURACY,CATCH_GPS_ACCURACY,huntElapsed} from '../lib/game.mjs';
import {clueLandmark} from '../lib/map-geometry.mjs';
import {createLocationTracker} from '../lib/location-tracker.mjs';
const fmt=ms=>{const t=Math.max(0,Math.floor(ms/1000));return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(n=>String(n).padStart(2,'0')).join(':')};
const timeZones=[...new Set(['America/Vancouver','UTC',...(Intl.supportedValuesOf?.('timeZone')??['America/Los_Angeles','America/Edmonton','America/Winnipeg','America/Toronto','America/Halifax','Europe/London','Europe/Paris','Asia/Tokyo','Australia/Sydney'])])];
const defaults={field:'vancouver',fieldName:'Vancouver',polygon:FIELDS.vancouver.polygon,hideMinutes:30,wanderMeters:200,gpsAccuracy:50,radiusEnabled:true,deck:['time','curse','wild']};
function TransitControls({game,me,call,busy,now}){
  const [line,setLine]=useState(me.transitLine||'');
  const express=game.effects?.some(effect=>effect.typeId==='express'&&!effect.done&&effect.until>now);
  const [exit,setExit]=useState('');
  return <section className="task-box" aria-label="Transit status">
    <strong>Transit status</strong>
    {me.onTransit?<p>On transit · {me.transitLine||'line not set'}</p>:<p>Set your line when you board to unlock Bus line Matching.</p>}
    {(!me.onTransit||!me.transitLine)&&<label>Transit line<input value={line} maxLength={24} placeholder="e.g. 99 or R4" onChange={event=>setLine(event.target.value)}/></label>}
    {me.onTransit&&express&&<label>Express Route exit<select value={exit} onChange={event=>setExit(event.target.value)}>
      <option value="">Choose when you may exit</option><option value="end">End of the line</option>
      <option value="outside" disabled={!me.transitLeftField}>Rode one stop after leaving the field</option>
    </select></label>}
    {(!me.onTransit||!me.transitLine)&&<button className="secondary" disabled={busy||!line.trim()} onClick={()=>call('transit',{onTransit:true,line})}>{me.onTransit?'Save transit line':'Board transit'}</button>}
    {me.onTransit&&<button className="secondary" disabled={busy||(express&&!exit)} onClick={async()=>{
      if(await call('transit',{onTransit:false,endOfLine:exit==='end',oneStopOutside:exit==='outside'}))setExit('');
    }}>Disembark</button>}
  </section>;
}

function HiderRoutes({me,call,busy}){
  const [routes,setRoutes]=useState(()=>[me.busLines?.[0]||'',me.busLines?.[1]||'']);
  return <section className="task-box" aria-label="Nearest stop routes">
    <strong>Nearest bus stop routes</strong>
    <p>Enter up to two bus routes at the stop nearest the centre of your hiding radius.</p>
    <div className="form-grid">{routes.map((line,index)=><label key={index}>Route {index+1}<input maxLength={24} value={line}
      onChange={event=>setRoutes(previous=>previous.map((value,i)=>i===index?event.target.value:value))}/></label>)}</div>
    <button className="secondary" disabled={busy} onClick={()=>call('hiderBusLines',{lines:routes.map(line=>line.trim().toUpperCase()).filter(Boolean)})}>Save nearest stop routes</button>
    {me.busLines?.length>0&&<p role="status">Saved · {me.busLines.join(', ')}</p>}
  </section>;
}

export default function GameApp(){
  const [preferredZone,setPreferredZone]=useState('');
  const timeZone=preferredZone||undefined;
  const at=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',timeZone});
  const [savedName,setSavedName]=useState(''),[solo,setSolo]=useState(false);
  const [game,setGame]=useState(null),[modal,setModal]=useState(null),[tab,setTab]=useState('field'),[name,setName]=useState(''),[joinCode,setJoinCode]=useState(''),[watchOnly,setWatchOnly]=useState(false);
  const [draft,setDraft]=useState(defaults),[drawing,setDrawing]=useState(false),[custom,setCustom]=useState([]),[fitKey,setFitKey]=useState(0),[locateKey,setLocateKey]=useState(0);
  const [gps,setGps]=useState('off'),[gpsError,setGpsError]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[sync,setSync]=useState('idle'),[now,setNow]=useState(Date.now());
  const [catchTarget,setCatchTarget]=useState('');
  const [thermometerHidden,setThermometerHidden]=useState(false);
  const [confirm,setConfirm]=useState(null),[clueFocus,setClueFocus]=useState(null);
  const session=useRef(null),tracker=useRef(null),offset=useRef(0),pending=useRef(false),revision=useRef(-1),seenQuestion=useRef(null),seenDraw=useRef(null),seenEvent=useRef(null),seenCast=useRef(null),latestGame=useRef(null);
  latestGame.current=game;
  async function call(action,data={},quiet=false,override){
    const s=override||session.current;if(!s)return null;if(!quiet){setBusy(true);setError('')}
    const joining=action==='create'||action==='join',lookup=action==='tentacleOptions';
    try{
      const snapshot=latestGame.current;
      const home=(action==='beginCast'&&snapshot?.cards?.some(c=>c.instanceId===data.cardId&&c.id==='home'))||(action==='payCast'&&snapshot?.cast?.typeId==='home');
      const questionGps=['ask','beginThermometer','finishThermometer'].includes(action);
      if(action==='start'||questionGps||action==='caught'||home){
        const limit=action==='start'?(snapshot?.settings.gpsAccuracy??50):questionGps?QUESTION_GPS_ACCURACY:action==='caught'?CATCH_GPS_ACCURACY:50;
        const fresh=await tracker.current?.ensureFresh(limit);
        if(session.current!==s)return null;
        if(!fresh)throw new Error(`Waiting for GPS within ${limit} m accuracy. Allow location access and try from an open area.`);
      }
      const res=await fetch('/api/game',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${s.token}`},body:JSON.stringify({code:s.code,action,data}),signal:AbortSignal.timeout(15000)});
      const result=await res.json();
      if(!joining&&session.current!==s)return null;
      if(!res.ok)throw new Error(result.error||'Could not sync the room.');
      if(lookup)return result;
      if(joining||result.revision>=revision.current){revision.current=result.revision;offset.current=result.serverNow-Date.now();setGame(result);setSync('live')}
      if(joining){localStorage.setItem('vanish.roomToken.'+result.code,s.token);session.current={code:result.code,token:s.token};localStorage.setItem('vanish.session',JSON.stringify(session.current));setModal(null);setTab('field');setFitKey(x=>x+1)}
      return result;
    }catch(e){
      if(!joining&&session.current!==s)return null;
      if(/session is banned from the room/i.test(e.message)&&session.current===s){
        leave();setError(e.message);
      }else if(action==='answer'&&/already (?:been answered|been recorded|recorded)/i.test(e.message)){
        setConfirm(null);setModal(null);setNotice(e.message);void call('poll',{},true,s);
      }else if(lookup)return null;
      else if(quiet)setSync('reconnecting');
      else setError(e.name==='TimeoutError'?'The connection timed out. Please retry.':e.message);
      return null;
    }
    finally{if(!quiet)setBusy(false)}
  }
  useEffect(()=>{
    const savedZone=localStorage.getItem('vanish.timeZone');
    if(timeZones.includes(savedZone))setPreferredZone(savedZone);
    const profileName=localStorage.getItem('vanish.name')||'';setName(profileName);setSavedName(profileName);
    try{const saved=JSON.parse(localStorage.getItem('vanish.session')||'null');if(saved?.code&&saved?.token){session.current=saved;call('poll',{},true)}}catch{}
    const code=new URLSearchParams(location.search).get('join');if(code){setJoinCode(code.toUpperCase());setModal('join')}
    const timer=setInterval(()=>setNow(Date.now()+offset.current),500);
    const poll=setInterval(async()=>{if(session.current&&!pending.current){pending.current=true;await call('poll',{},true);pending.current=false}},2500);
    return ()=>{clearInterval(timer);clearInterval(poll)};
  },[]);
  useEffect(()=>{if(notice){const t=setTimeout(()=>setNotice(''),3500);return ()=>clearTimeout(t)}},[notice]);
  function enableGps(){tracker.current?.start(true);void tracker.current?.refresh()}
  async function create(){const result=await call('create',{name},false,{code:'',token:crypto.randomUUID()});if(result&&draft!==defaults)await call('settings',draft)}
  async function join(){const code=joinCode.trim().toUpperCase();if(session.current?.code===code){if(await call('poll'))setModal(null);return}await call('join',{name,spectator:watchOnly},false,{code,token:localStorage.getItem('vanish.roomToken.'+code)||crypto.randomUUID()})}
  const me=game?.players.find(p=>p.id===game.meId),host=game&&game.meId===game.hostId,isHider=me?.team==='hider',isHunter=me?.team==='hunter',isSpectator=me?.team==='spectator';
  const activePlayers=game?.players.filter(p=>p.team!=='spectator'&&!p.spectatorRequested)||[],pendingSpectators=game?.players.filter(p=>p.spectatorRequested)||[];
  const priorRole=useRef(null);
  useEffect(()=>{
    const previous=priorRole.current;
    priorRole.current=me?.team;
    if(!previous||previous===me?.team)return;
    if(!isHunter&&modal==='ask')setModal(null);
    if(!isHider&&['answer','draw'].includes(modal))setModal(null);
    if((!isHunter&&['caught','editAnswer'].includes(confirm?.type))||
       (!isHider&&['answer','pick','vetoQuestion'].includes(confirm?.type)))setConfirm(null);
  },[me?.team]);
  const paused=!!game?.pause,playNow=game?.pause?.startedAt??now;
  const mapLocked=!!(game?.mapLockedUntil>playNow),returnOnly=mapLocked&&!!game?.pause?.returnTarget;
  const focusedThermometer=game?.questions.find(q=>q.id===clueFocus?.id&&q.type==='thermometer'&&q.from&&q.center);
  const fieldThermometer=focusedThermometer||(!game?.thermometerDraft&&
    game?.questions.findLast(q=>q.type==='thermometer'&&q.from&&q.center&&!q.vetoed&&!q.retired));
  const hasThermometerPoints=!!(game?.thermometerDraft?.from||fieldThermometer);
  const moving=!paused&&!!(game?.move&&!game.move.done),seekerFrozen=isHunter&&moving;
  const live=game&&['hiding','seeking'].includes(game.phase),settings=game?.settings||draft;
  const cancelled=game?.phase==='cancelled';
  const hasQuestions=settings.questionRules?Object.values(settings.questionRules).some(rule=>rule.enabled):settings.radiusEnabled;
  const recentPosition=p=>p?.pos&&now-p.pos.at<LOCATION_STALE_MS;
  const gpsForCatch=isHunter&&game.phase==='seeking'&&recentPosition(me)&&me.pos.accuracy<=CATCH_GPS_ACCURACY;
  const gpsForQuestion=isHunter&&game.phase==='seeking'&&recentPosition(me)&&me.pos.accuracy<=QUESTION_GPS_ACCURACY;
  const soloName=game?me?.name:savedName;
  const trackGps=!!me&&!isSpectator&&!me.spectatorRequested&&(live||game.phase==='lobby')&&!(solo&&soloName===SOLO_NAME);
  useEffect(()=>{
    if(!trackGps){setGps('off');setGpsError('');return}
    const room=session.current;
    const locationTracker=createLocationTracker({
      geolocation:navigator.geolocation,
      publish:position=>session.current===room&&call('location',position,true,room),
      report:(status,message)=>{setGps(status);setGpsError(message)},
      accuracyLimit:()=>latestGame.current?.pause?100000:latestGame.current?.phase==='lobby'?(latestGame.current.settings.gpsAccuracy??50):50,
    });
    tracker.current=locationTracker;
    let stopped=false,wakeLock,wakePending=false,permission;
    async function keepAwake(){
      if(!navigator.wakeLock||wakePending||(wakeLock&&!wakeLock.released))return;
      wakePending=true;
      try{
        const lock=await navigator.wakeLock.request('screen');
        if(stopped)await lock.release();
        else wakeLock=lock;
      }catch{}finally{wakePending=false}
    }
    function resume(){
      if(document.visibilityState!=='visible')return;
      locationTracker.start();
      void locationTracker.refresh();
      void keepAwake();
    }
    function permissionChanged(){if(permission.state==='granted'){locationTracker.start(true);resume()}}
    navigator.permissions?.query({name:'geolocation'}).then(status=>{
      if(stopped)return;
      permission=status;permission.addEventListener('change',permissionChanged);
      permissionChanged();
    }).catch(()=>{});
    resume();
    const timer=setInterval(resume,8000);
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    return ()=>{
      stopped=true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('online',resume);
      permission?.removeEventListener('change',permissionChanged);
      locationTracker.stop();
      tracker.current=null;
      wakeLock?.release().catch(()=>{});
    };
  },[trackGps,game?.code,game?.meId]);
  useEffect(()=>{if(game?.pause?.returning&&trackGps)enableGps()},[game?.pause?.returning,trackGps]);
  const unanswered=!paused&&!cancelled&&game?.questions.find(q=>q.answer===null&&!q.vetoed&&!q.retired&&!(me?.caught&&q.type==='photo')),myDraw=!paused&&!cancelled&&game?.draws?.find(d=>d.playerId===game.meId&&d.chosen===null),otherDraw=!paused&&!cancelled&&game?.draws?.find(d=>d.chosen===null&&d.playerId!==game.meId);
  const {sound,volume,play,changeSound,changeVolume}=useAlertSound(game,[
    ...(game?.notices||[]).map(n=>`notice:${n.seq}`),
    ...(isHider&&unanswered?[`question:${unanswered.id}`]:[]),
    ...(myDraw?[`draw:${myDraw.id}`]:[]),
    ...(isHider&&me.frozenAt&&!me.caught?[`freeze:${game.round}:${me.frozenAt}`]:[]),
    ...(isHunter?(game?.events||[]).map(e=>`event:${e.id}`):[]),
  ]);
  useEffect(()=>{if(isHider&&unanswered&&seenQuestion.current!==unanswered.id){seenQuestion.current=unanswered.id;setModal('answer')}},[isHider,unanswered?.id]);
  useEffect(()=>{
    const id=confirm?.type==='answer'?confirm.id:seenQuestion.current;
    if(modal!=='answer'&&confirm?.type!=='answer')return;
    if(unanswered?.id===id)return;
    if(confirm?.type==='answer')setConfirm(null);
    if(!unanswered)setModal(null);
    const answered=game?.questions.find(q=>q.id===id);
    if(answered?.answer!=null&&answered.answeredById!==game.meId)setNotice('Another hider already answered this question.');
  },[game?.questions,unanswered?.id,modal,confirm?.id]);
  useEffect(()=>{
    if(!paused)return;
    if(['ask','answer','draw'].includes(modal))setModal(null);
    if(['answer','pick','caught','editAnswer'].includes(confirm?.type))setConfirm(null);
    seenQuestion.current=null;seenDraw.current=null;
  },[paused]);
  useEffect(()=>{if(isHider&&myDraw&&!unanswered&&seenDraw.current!==myDraw.id){seenDraw.current=myDraw.id;setModal('draw')}},[isHider,myDraw?.id,unanswered?.id]);
  useEffect(()=>{const event=game?.events?.at(-1);if(isHunter&&event&&event.id!==seenEvent.current){seenEvent.current=event.id;setNotice(event.text)}},[game?.events,isHunter]);
  useEffect(()=>{const selected=game?.cast?.playerId===game?.meId?game?.cast:game?.obligations?.find(o=>!o.done&&o.playerId===game.meId);if(isHider&&!paused&&selected&&seenCast.current!==selected.id){seenCast.current=selected.id;setTab('cards')}},[game?.cast?.id,game?.obligations,isHider,paused]);
  useEffect(()=>{
    if(!cancelled)return;
    setModal(null);setConfirm(null);setDrawing(false);setTab('field');setClueFocus(null);
  },[cancelled]);
  const polygon=drawing?custom:settings.polygon,elapsed=game?huntElapsed(game,now):0,hideLeft=game?.hideEndsAt?game.hideEndsAt-playNow:0;
  async function saveSettings(){const value={...draft,...(draft.field==='custom'?{polygon:custom}:{})};if(game){if(await call('settings',value)){setModal(null);setDrawing(false);setFitKey(x=>x+1)}}else{setDraft(value);setModal(null);setDrawing(false);setFitKey(x=>x+1)}}
  function changeQuestionRules(questionRules){setDraft(d=>({...d,questionRules,radiusEnabled:questionRules.radius.enabled}))}
  function openQuestionSettings(){setDraft(game.settings);setModal('question-settings');setError('')}
  function openSettings(){setDraft(game?.settings||draft);setCustom((game?.settings||draft).field==='custom'?(game?.settings||draft).polygon:[]);setModal('setup');setError('')}
  async function copy(text,message){try{await navigator.clipboard.writeText(text);setNotice(message)}catch{setNotice(text)}}
  function changeField(field){setDraft(d=>({...d,field,fieldName:FIELDS[field]?.name||'Custom playing field',polygon:FIELDS[field]?.polygon||custom}));if(!game)setFitKey(x=>x+1)}
  function leave(){tracker.current?.stop();localStorage.removeItem('vanish.session');session.current=null;revision.current=-1;setGame(null);setGps('off');setModal(null);setTab('field');setWatchOnly(false);setConfirm(null);setSync('idle');setFitKey(x=>x+1)}
  const close=()=>{setModal(null);setError('');setConfirm(null)};
  const adjusted=game?.phase==='finished'?game.adjustedTime:game?totalTime(game,elapsed):elapsed;
  function exportLog(){const blob=new Blob([JSON.stringify({code:game.code,round:game.round,events:game.hostLog,questions:game.questions,scores:game.scores},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`vanish-${game.code}-round-${game.round}.json`;a.click();URL.revokeObjectURL(a.href)}
  function navigate(id){setTab(id);if(innerWidth<=800)window.scrollTo({top:0,behavior:'instant'})}
  if(solo&&soloName===SOLO_NAME)return <SoloLab name={soloName} timeZone={timeZone} onClose={()=>setSolo(false)}/>;
  return <main className={'app '+(live&&tab==='field'?'live-field':'')}>
    <header className="topbar"><button className="brand" onClick={()=>setTab('field')} aria-label="Vanish home"><span className="brand-mark"><Radar size={26}/></span><span>vanish<span className="brand-dot">.</span></span></button><div className="city-tag"><span className="tiny-dot"/> VANCOUVER, BC <span className="country">/ CANADA</span></div><div className="top-actions">{soloName===SOLO_NAME&&<button className="text-button" onClick={()=>setSolo(true)}>Solo test</button>}{(host||isSpectator)&&<button className="text-button" onClick={()=>host?setModal('spectators'):setTab('audit')}><Users size={16}/>{host?`Manage room${pendingSpectators.length?' ('+pendingSpectators.length+')':''}`:'Round log'}</button>}<button className="text-button help-top" onClick={()=>setModal('rules')}><CircleHelp size={17}/> How to play</button><span className="top-divider"/><button className="profile" onClick={()=>{setModal('profile');setError('')}} aria-label="Personal settings">{(me?.name||name||'P').slice(0,1).toUpperCase()}</button></div></header>
    <div className={'workspace '+(tab!=='field'?'no-map':'')}>
      <nav className="rail" aria-label="Main navigation"><div className="rail-main">{[{id:'field',icon:MapPin,label:'Field'},{id:'questions',icon:Radio,label:'Clues'},{id:'cards',icon:Layers3,label:'Cards'},{id:'scores',icon:Trophy,label:'Scores'}].map(n=><button key={n.id} className={'rail-item '+(tab===n.id?'active':'')} onClick={()=>navigate(n.id)} title={n.label}><n.icon size={21}/><span>{n.label}</span>{n.id==='questions'&&unanswered&&<i className="rail-badge"/>}</button>)}</div><button className="rail-item rail-bottom" onClick={()=>setModal('rules')} title="Game guide"><BookOpen size={20}/><span>Guide</span></button></nav>
      <section className="control-panel"><div className="panel-content">
        <div className="eyebrow"><span className="small-line"/>{game?`ROUND ${String(game.round).padStart(2,'0')} · ${game.phase==='lobby'?'THE LOBBY':game.phase==='hiding'?'HEAD START':game.phase==='seeking'?'THE HUNT':cancelled?'GAME CANCELLED':'ROUND COMPLETE'}`:'THE CITY IS YOUR PLAYGROUND'}</div>
        {host&&(game.phase==='lobby'||live)&&<button className="danger-text" disabled={busy} onClick={()=>{setError('');setConfirm({type:'cancelGame',text:'End this game for everyone? No score will be recorded for this round.'})}}>Cancel game</button>}
        {me?.pausedJoin&&me.team==='unassigned'&&<p role="status">You joined during a pause. Enable GPS and ask the host to assign your team in Manage room.</p>}
        {game&&<PauseControls game={game} busy={busy} call={call} onMap={()=>{navigate('field');setLocateKey(x=>x+1)}}/>}
        {host&&(game.phase==='lobby'||live)&&<button className="secondary" aria-pressed={game.shareLocations} disabled={busy} onClick={()=>{
          setError('');setConfirm({type:'shareLocations',enabled:!game.shareLocations,text:game.shareLocations
            ?'Hide hider locations from hunters again? Everyone else will receive an alert.'
            :'Show all player pins to both teams? Everyone else will receive an alert.'});
        }}><MapPin size={17}/>{game.shareLocations?'Stop sharing all locations':'Share all player locations'}</button>}
        {isHunter&&live&&!game.shareLocations&&<button className="secondary" disabled={busy} onClick={()=>setConfirm({
          type:'safetyMap',text:'Show everyone’s location for safety? This ends any active Tourist Trap and alerts both teams.',
        })}><ShieldCheck size={17}/>Show all locations for safety</button>}
        {game?.shareLocations&&<p className="micro left" role="status">All player locations are shared with both teams.</p>}
        {host&&live&&!!game.hostLog?.length&&<button className="secondary" onClick={()=>navigate('audit')}>Review catch log</button>}
        {host&&live&&<button className="secondary" disabled={busy} onClick={openQuestionSettings}><Settings2 size={17}/>Question settings<ChevronRight size={17}/></button>}
        {!game&&tab==='field'&&<>
          <h1>Go hide.<br/>Get lost.<br/><span>Be found.</span></h1><p className="intro">A city-sized game of hide & seek.<br/>Two teams. Two to twenty friends. All of Vancouver.</p>
          <button className="primary large" onClick={create} disabled={busy}><Plus size={19}/>{busy?'Creating your room…':'Create a game'}<ArrowUpRight size={20}/></button><button className="secondary large" onClick={()=>{setModal('join');setError('')}}>Join with a code<ArrowRight size={18}/></button><div className="connection-note"><ShieldCheck size={14}/> Private teams. Live sync. No accounts needed.</div>
          <div className="section-label">YOUR STARTING FIELD<button onClick={openSettings}>Customize <Settings2 size={13}/></button></div><button className="field-card" onClick={openSettings}><span className="field-icon"><MapPin size={22}/></span><span><strong>{draft.fieldName}</strong><small>British Columbia, Canada</small></span><ChevronRight size={17}/></button>
          <div className="setup-stats"><div><Clock3 size={18}/><strong>{draft.hideMinutes} min</strong><span>Head start</span></div><div><Footprints size={18}/><strong>{draft.wanderMeters} m</strong><span>Wander zone</span></div><div><Users size={18}/><strong>2–20</strong><span>Players</span></div></div><div className="adventure-note"><span>✳</span><p>A familiar city.<br/><strong>A completely different adventure.</strong></p></div>
        </>}
        {game&&tab==='field'&&<>
          <div className="game-heading"><h1>{game.phase==='lobby'?<>Gather<br/>your crew<span>.</span></>:game.phase==='hiding'?<>Disappear<span>.</span></>:cancelled?<>Game cancelled<span>.</span></>:game.phase==='finished'?<>Found<br/>at last<span>.</span></>:isHider?<>Stay<br/>invisible<span>.</span></>:<>The hunt<br/>is on<span>.</span></>}</h1><span className={'role-chip '+(isHider?'hider':'')}>{host?`HOST · ${me.team.toUpperCase()}`:me?.team==='unassigned'?'UNASSIGNED':me?.team?.toUpperCase()}</span></div>
          <div className="room-card"><div><span className="overline">GAME CODE</span><button className="code" onClick={()=>copy(game.code,'Game code copied')}>{game.code}<Copy size={16}/></button></div><button className="invite" onClick={()=>copy(`${location.origin}/?join=${game.code}`,'Invite link copied')}>Invite crew<ArrowUpRight size={15}/></button></div>
          {game.phase==='lobby'&&<>
            <p className="body-copy">Share the code. Assign your teams. Then turn the city into your playing field.</p><div className="section-label">THE CREW <span>{activePlayers.length} ACTIVE PLAYERS</span></div>
            <div className="players">{game.players.map(p=><div className="player-row" key={p.id}><span className={'avatar '+(p.team==='hider'?'hider':'')}>{p.name[0].toUpperCase()}<i className={p.online?'online':''}/></span><div className="player-name"><strong>{p.name}{p.id===game.meId&&<small> (you)</small>}</strong><small>{p.id===game.hostId?'Host · ':''}{p.spectatorRequested?'Awaiting spectator approval':p.team==='spectator'?'Spectating':p.gpsReady?'GPS ready':'Waiting for GPS'}</small></div>{host?<select aria-label={`Team for ${p.name}`} value={p.team} onChange={e=>call('team',{playerId:p.id,team:e.target.value})}>{p.id!==game.hostId&&<option value="unassigned">Assign team</option>}<option value="hunter">Hunter</option><option value="hider">Hider</option>{p.id!==game.hostId&&<option value="spectator">Spectator</option>}</select>:<span className={'team-name '+(p.team==='hider'?'purple':'')}>{p.team==='unassigned'?'Waiting':p.team}</span>}{host&&p.id!==game.hostId&&<button className="remove-player" aria-label={`Remove ${p.name}`} onClick={()=>setConfirm({type:'remove',id:p.id,text:`Remove ${p.name} from the lobby?`})}><X size={13}/></button>}</div>)}{Array.from({length:Math.max(0,4-activePlayers.length)},(_,i)=><div className="player-row empty-player" key={i}><span className="avatar"><Plus size={16}/></span><span>Waiting for a friend…</span></div>)}</div>
            <div className="compact-setting"><span><Clock3 size={16}/>{settings.hideMinutes} min head start</span><span><Footprints size={16}/>{settings.wanderMeters} m zone</span></div>{host?<><button className="secondary" onClick={openSettings}><Settings2 size={17}/>Game settings<ChevronRight size={17}/></button><button className="primary" onClick={()=>call('start')} disabled={busy||!activePlayers.some(p=>p.team==='hider')||!activePlayers.some(p=>p.team==='hunter')||activePlayers.some(p=>p.team==='unassigned')}>Start the game<ArrowRight size={18}/></button><p className="micro">Start with 2–20 players: at least one on each team, and fresh GPS for active players.</p></>:<div className="waiting-banner"><Radio size={18}/>Waiting for the host to start the game.</div>}
          </>}
          {game.phase==='seeking'&&!paused&&isHunter&&<TransitControls key={me.id} me={me} game={game} call={call} now={playNow} busy={busy}/>}
          {game.phase==='seeking'&&!paused&&isHider&&me.anchor&&<HiderRoutes key={me.id+'-'+me.anchor.lat+'-'+me.anchor.lng} me={me} call={call} busy={busy}/>}
          {live&&<>
            <div className="timer-block"><span className="overline">{game.phase==='hiding'?'HIDERS’ HEAD START':'HUNT TIME'}</span><div className="timer">{game.phase==='hiding'?fmt(hideLeft):fmt(elapsed)}</div><div className="timer-caption"><span className="tiny-dot"/>{game.phase==='hiding'?'Hunters, stay put. Hiders, make your move.':game.shareLocations?'All player pins are shared.':isHider?'Your location is visible to hiders and approved spectators.':'Use questions to narrow the field.'}</div>{game.phase==='seeking'&&adjusted!==elapsed&&<p className="micro left">Hiders’ score with bonuses · {fmt(adjusted)}</p>}</div>
            {game.phase==='seeking'&&!paused&&isHunter&&<>{game.effects?.some(e=>e.typeId==='gamblers'&&!e.done&&e.until>playNow)&&<button className="secondary" onClick={()=>navigate('cards')}>Gambler’s Feet is active. Roll for steps in Cards.</button>}<button className="primary" onClick={()=>{setModal('ask');setError('')}} disabled={(!hasQuestions&&!game.thermometerDraft)||!!unanswered||!!game.questionBlock}><Radio size={18}/>{unanswered?'Waiting for an answer…':game.thermometerDraft?'Finish thermometer':'Ask a question'}<ArrowUpRight size={18}/></button>{game.players.filter(player=>player.team==='hider'&&!player.caught).length>1&&<label>Hider to mark caught<select value={catchTarget} onChange={event=>setCatchTarget(event.target.value)}><option value="">Choose a hider</option>{game.players.filter(player=>player.team==='hider'&&!player.caught).map(player=><option key={player.id} value={player.id}>{player.name}</option>)}</select></label>}<button className="caught-button" disabled={seekerFrozen||!game.players.some(player=>player.team==='hider'&&!player.caught&&(catchTarget===player.id||game.players.filter(p=>p.team==='hider'&&!p.caught).length===1))} onClick={()=>setConfirm({type:'caught',text:'Confirm a catch? Catch guidance requires 50 m accuracy. The round log records your approximate distance.',id:game.players.find(player=>player.id===catchTarget&&!player.caught)?.id||game.players.find(player=>player.team==='hider'&&!player.caught)?.id})}><ScanLine size={19}/>Hider caught</button>{game.questionBlock&&<button className="secondary" onClick={()=>setTab('cards')}>{game.questionBlock} View cards</button>}<p className="micro">Catch distance is 50 m. Both players need fresh GPS accurate to 50 m or better.</p></>}
            {moving&&isHider&&!me.caught&&<button className="secondary" onClick={()=>navigate('cards')}><Footprints size={18}/>MOVE · {fmt(game.move.until-playNow)} · End early in Cards<ChevronRight size={17}/></button>}
            {game.phase==='seeking'&&!paused&&isHider&&<><div className={'hider-status '+(me.frozenAt?'frozen':'')}><span>{me.frozenAt?<Snowflake size={22}/>:<EyeOff size={22}/>}</span><div><strong>{me.caught?'You’ve been caught':me.frozenAt?'You are frozen. Stay still.':game.shareLocations?'Your location is shared.':'You’re off the radar.'}</strong><p>{me.frozenAt?'A hunter came within 500 m. They were not notified.':`Stay within ${me.wanderMeters??settings.wanderMeters} m of your zone center.`}</p></div></div>{unanswered&&<button className="primary" onClick={()=>setModal('answer')}><Radio size={17}/>Answer the hunters<ArrowRight size={17}/></button>}{myDraw&&<button className="primary" onClick={()=>setModal('draw')}><Layers3 size={17}/>Draw {myDraw.options.length}. Keep {myDraw.pickCount??1}.<Sparkles size={18}/></button>}{otherDraw&&<p className="body-copy">{game.players.find(p=>p.id===otherDraw.playerId)?.name} is choosing your team’s next card.</p>}</>}
            {game.phase==='hiding'&&<div className="waiting-banner"><Clock3 size={20}/>{isHider?'Your wander zone locks when this timer ends.':'The hunt begins automatically when the head start ends.'}</div>}
            <div className="section-label">YOUR TEAM</div>{game.players.filter(p=>isSpectator||p.team===me.team).map(p=><div className="mini-player" key={p.id}><span className={'avatar '+(isHider?'hider':'')}>{p.name[0]}</span><strong>{p.name}{p.id===me.id?' (you)':''}</strong><span>{p.caught?'Caught':isHider&&p.frozenAt?'Frozen':p.gpsReady?'GPS ready':recentPosition(p)?'Approximate GPS':'GPS stale'}</span></div>)}
            {isHunter&&game.events.length>0&&<div className="warning-box"><AlertTriangle size={18}/><div><strong>Zone alert</strong><p>{game.events[game.events.length-1].text}</p><small>{at(game.events[game.events.length-1].at)}</small></div></div>}
          </>}
          {cancelled&&<div className="task-box"><strong>The host ended the game</strong><p>No score was recorded for this round.</p>{host&&<><button className="secondary" onClick={()=>navigate('audit')}>Review round log</button><button className="primary" disabled={busy} onClick={()=>call('nextRound')}>Set up a new round</button></>}</div>}
          {game.phase==='finished'&&<><div className="result-card"><Trophy size={30}/><span className="overline">ALL HIDERS FOUND</span><div className="timer">{fmt(adjusted)}</div><p>Hiders’ score with bonuses · {fmt(game.endAt-game.hideEndsAt)} seeking</p></div><button className="primary" onClick={()=>setTab('scores')}>View the leaderboard<ArrowRight size={18}/></button>{host&&<><button className="secondary" onClick={()=>setTab('audit')}><BookOpen size={17}/>Review host log<ChevronRight size={17}/></button><button className="secondary" onClick={()=>call('nextRound')}><RefreshCw size={17}/>Set up next round</button></>}</>}
        </>}
        {tab==='questions'&&<><h2>Follow<br/>the clues<span>.</span></h2><p className="body-copy">Compare locations and narrow the field.</p>{!game?<Empty icon={Radio} title="The trail starts here." text="Create or join a game to ask your first question."><button className="primary" onClick={create}>Create a game<ArrowRight size={17}/></button></Empty>:isHider?<Empty icon={EyeOff} title="Hunters keep the question log." text="Your current question will appear here.">{unanswered&&<button className="primary" onClick={()=>setModal('answer')}>Answer question<ArrowRight size={17}/></button>}</Empty>:<>
          {isHunter&&game.phase==='seeking'&&!paused&&<button className="primary" disabled={!!unanswered||(!hasQuestions&&!game.thermometerDraft)||!!game.questionBlock} onClick={()=>setModal('ask')}><Plus size={17}/>{game.thermometerDraft?'Finish thermometer':'Ask a question'}</button>}
          {game.questions.length===0?<Empty icon={Radio} title="No questions yet." text="Questions become available when the hunt begins."/>:<div className="question-list">{[...game.questions].reverse().map((q,i)=><article className="question-card" key={q.id}>
            <div className="question-top"><span>{(q.type||'radius').toUpperCase()} / {String(game.questions.length-i).padStart(2,'0')}</span><small>{at(q.at)}</small></div>
            <h3>{questionLabel(q)}</h3><p>{q.askedName} · {q.answer==='unknown'||q.answer?.choice==='unknown'?'No cards awarded':q.free?'Free question':q.reward?`Draw ${q.reward.draw}, pick ${q.reward.pick}`:'Draw 3, pick 1'}</p>
            <div className="question-result"><span className={q.answer===null?'pending':'yes'}>{q.retired?'BEFORE MOVE':q.vetoed?'VETOED':answerLabel(q)}</span>
            {isHunter&&typeof q.answer==='boolean'&&game.phase==='seeking'&&!paused&&<button onClick={()=>setConfirm({type:'editAnswer',id:q.id,answer:!q.answer,text:`Change this answer to ${!q.answer?'YES':'NO'}? The field will be recalculated.`})}>Correct answer</button>}</div>
            {!mapLocked&&q.type==='thermometer'&&q.from&&q.center&&<button className="secondary" onClick={()=>{
              if(!thermometerHidden&&q.id===fieldThermometer?.id){
                setThermometerHidden(true);
              }else{
                setThermometerHidden(false);
                setClueFocus(previous=>({id:q.id,key:(previous?.key??0)+1}));navigate('field');
              }
            }}><MapPin size={16}/>{!thermometerHidden&&q.id===fieldThermometer?.id?'Hide points A and B':'Show points A and B'}</button>}
            {!mapLocked&&(q.neighbourhoodId||clueLandmark(q))&&<button className="secondary" onClick={()=>{
              setClueFocus(previous=>({id:q.id,key:(previous?.key??0)+1}));navigate('field');
            }}><MapPin size={16}/>{q.neighbourhoodId?'Show neighbourhood on map':'Show landmark on map'}</button>}
            {q.type==='photo'&&q.answer?.media&&<ProofViewer media={q.answer.media} session={session.current}/>}
            {q.answerNote&&<p className="body-copy"><strong>Hider note</strong> {q.answerNote}</p>}{q.history?.length>0&&<small className="corrected">Corrected {q.history.length} time{q.history.length>1?'s':''}</small>}
          </article>)}</div>}
        </>}</>}
        {tab==='cards'&&(game?<>{isHider&&myDraw&&<button className="primary" onClick={()=>setModal('draw')}><Sparkles size={17}/>Reveal your question reward</button>}<CardRoom game={game} call={call} session={session.current} busy={busy||paused} now={playNow} timeZone={timeZone}/></>:<Empty icon={Layers3} title="Action cards" text="Join a room to see your cards, active curses and dice."/>)}
        {tab==='scores'&&<><h2>Time<br/>well hidden<span>.</span></h2><p className="body-copy">The longer you disappear, the higher you climb.</p><div className="section-label">THIS ROOM’S LEADERBOARD</div>{!game?.scores.length?<Empty icon={Trophy} title="A record waiting to happen." text="A score is saved after all hiders are caught. The hiders’ score counts hunt time and earned bonuses."/>:[...game.scores].sort((a,b)=>b.duration-a.duration).map((s,i)=><div className="score-card" key={s.id}><span className="score-rank">{String(i+1).padStart(2,'0')}</span><div><strong>{s.hiders.join(' & ')}</strong><p>Round {s.round} · {s.field}</p><small>Seeking: {fmt(s.seekDuration)}</small></div><b>{fmt(s.duration)}</b></div>)}</>}
        {tab==='audit'&&<><h2>Behind<br/>the game<span>.</span></h2><p className="body-copy">The host’s post-round record.</p>{(isSpectator||host&&game.hostLog)?<><button className="secondary" onClick={exportLog}>Download round log<ArrowUpRight size={17}/></button><div className="audit-list">{game.hostLog.map(e=><div key={e.id}><small>{at(e.at)} · {e.type}</small><p>{e.type==='caught'?<strong>{e.text}</strong>:e.text}</p></div>)}</div></>:<Empty icon={ShieldCheck} text="The host log unlocks for the host after all hiders are caught."/>}</>}
      </div><footer className="panel-footer"><span><i className={'status-dot '+(game&&sync!=='live'?'amber':'')}/>{game?(sync==='live'?'Room synced':'Reconnecting…'):'Ready for an adventure'}</span><span>Vanish General Release 7.3.1</span></footer></section>
      {tab==='field'&&<section className="map-panel" aria-label="Playing field map">
        {mapLocked&&!returnOnly?<div className="map-locked"><EyeOff size={36}/><h2>Tourist Trap</h2><p>Navigation is locked for {fmt(game.mapLockedUntil-playNow)}.</p><button className="secondary" disabled={busy} onClick={()=>setConfirm({type:'safetyMap',text:'Show all player locations for safety and end Tourist Trap?'})}>Show all locations for safety</button></div>:<Map key={game?.code} now={playNow} timeZone={timeZone} showLocations={!!game&&!returnOnly} oldAnchors={returnOnly?undefined:game?.move?.oldAnchors} polygon={returnOnly?undefined:polygon} players={returnOnly?[{...me,pos:game.pause.returnTarget}]:game?.players} questions={returnOnly?undefined:game?.questions} clueFocus={returnOnly?undefined:clueFocus} thermometerDraft={returnOnly?undefined:game?.thermometerDraft} showThermometerPoints={!thermometerHidden} mapEdits={game?.mapEdits} canEdit={isHunter&&game.phase==='seeking'&&!paused&&!drawing} mapEditBusy={busy} onMapEdit={data=>call('mapEdit',data)} returnRoute={game?.pause?.returning?game.pause:null} mapPaused={paused} wander={settings.wanderMeters} selecting={drawing} onPoint={drawing?point=>setCustom(x=>[...x,point]):undefined} fitKey={fitKey} locateKey={locateKey} meId={game?.meId}/>}
        {!mapLocked&&<div className="map-top"><div className="map-title"><span className="map-title-icon"><MapPin size={17}/></span><div><strong>{drawing?'Draw your playing field':settings.fieldName}</strong><span>{drawing?`${custom.length} boundary points · tap the map`:'YOUR PLAYING FIELD'}</span></div><span className="map-live"><span className="tiny-dot"/>{live?'LIVE GAME':'FIELD PREVIEW'}</span></div><div className="map-tools">{hasThermometerPoints&&<button type="button" onClick={()=>setThermometerHidden(hidden=>!hidden)} title={thermometerHidden?'Show Thermometer points A and B':'Hide Thermometer points A and B'} aria-label={thermometerHidden?'Show Thermometer points A and B':'Hide Thermometer points A and B'}>{thermometerHidden?<Eye size={19}/>:<EyeOff size={19}/>}</button>}<button onClick={()=>setFitKey(x=>x+1)} title="Fit playing field" aria-label="Fit playing field"><Maximize size={19}/></button><button onClick={()=>{if(!me?.pos){if(trackGps)enableGps();setNotice(trackGps?'Waiting for your location.':'Live location is available while playing.')}else setLocateKey(x=>x+1)}} title="My location" aria-label="My location"><LocateFixed size={20}/></button></div></div>}
        {!game&&!drawing&&<div className="map-hero"><span className="coordinate">49°16′58″N &nbsp; 123°07′13″W</span><div className="hero-word">VANCOUVER<span>IS YOURS TO<br/>DISAPPEAR IN.</span></div><span className="map-deco"><ArrowUpRight size={42}/></span></div>}
        {drawing?<div className="draw-toolbar"><span>Tap the map to outline a custom field.</span><button onClick={()=>setCustom(x=>x.slice(0,-1))} disabled={!custom.length}>Undo</button><button className="primary" disabled={custom.length<3} onClick={()=>{setDraft(d=>({...d,field:'custom',polygon:custom,fieldName:'Custom playing field'}));setDrawing(false);setModal('setup')}}>Use this field<Check size={17}/></button></div>:<div className="map-bottom"><div className="legend"><span><i className="legend-field"/>Remaining field</span>{game?.questions.length>0&&<span><i className="legend-out"/>Ruled out</span>}{isHider&&game?.phase==='seeking'&&<span><i className="legend-wander"/>Wander zone</span>}</div><div className="field-note"><ShieldCheck size={16}/><span>{game?.shareLocations?'All player locations shared':isHider?'Your location is hidden from hunters':game?'Hider locations stay private':'Real streets. Real hiding places.'}</span></div></div>}
        {trackGps&&<button className={'gps-pill '+(gps==='on'?'enabled':'')} onClick={enableGps}><LocateFixed size={16}/>{gps==='error'?'Retry location access':gps==='on'&&me.gpsReady?'GPS auto-refresh on':gpsForCatch?'GPS ready to catch':gpsForQuestion?'GPS ready for questions':gps==='finding'?'Refreshing GPS…':'Waiting for accurate GPS'}</button>}
      </section>}
    </div>
    {(error||gpsError)&&!modal&&<div className="toast error" role="alert"><AlertTriangle size={18}/><span>{error||gpsError}</span><button onClick={()=>{setError('');setGpsError('')}} aria-label="Dismiss"><X size={16}/></button></div>}
    {notice&&<div className="toast" role="status"><CheckCircle2 size={18}/>{notice}</div>}
    {seekerFrozen&&<div className="freeze-banner"><Snowflake size={20}/>MOVE · Seekers stay still for {fmt(game.move.until-playNow)}.</div>}
    {isHider&&!paused&&game.phase==='seeking'&&me.frozenAt&&!me.caught&&<div className="freeze-banner" role="alert"><Snowflake size={20}/><span><strong>You are frozen.</strong> Stay where you are. A hunter came within 500 m.</span></div>}
    {isHider&&game.phase==='seeking'&&unanswered&&modal!=='answer'&&<button className="floating-action" onClick={()=>setModal('answer')}><Radio size={20}/>The hunters have a question<ArrowRight size={18}/></button>}
    {isHider&&myDraw&&modal!=='draw'&&!unanswered&&<button className="floating-action" onClick={()=>setModal('draw')}><Layers3 size={20}/>Your team’s card draw is ready<ArrowRight size={18}/></button>}
    {game&&<ActionAlerts key={game.code+'-'+game.meId} game={game} call={call} blocked={!!modal||!!confirm} onNavigate={navigate} timeZone={timeZone}/>}
    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><section className={'modal '+(modal==='draw'?'wide':'')} role="dialog" aria-modal="true" aria-label={modal==='setup'||modal==='question-settings'?'Game settings':modal==='join'?'Join a game':modal==='draw'?'Draw cards':'Game dialog'}><button className="modal-close" onClick={close} aria-label="Close dialog"><X size={21}/></button>
      {modal==='join'&&<><span className="modal-icon"><Users size={25}/></span><div className="eyebrow">YOUR CREW IS WAITING</div><h2>Let yourself in<span>.</span></h2><p>Enter the six-character code from your host.</p><label>Your name<input value={name} placeholder="Player name (optional)" maxLength={24} onChange={e=>{setName(e.target.value);localStorage.setItem('vanish.name',e.target.value)}}/></label><label>Game code<input className="join-input" autoFocus maxLength={6} placeholder="ABC123" value={joinCode} onChange={e=>setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g,''))} onKeyDown={e=>{if(e.key==='Enter'&&joinCode.length===6)join()}}/></label><label className="check-setting"><input type="checkbox" checked={watchOnly} onChange={e=>setWatchOnly(e.target.checked)}/> Request spectator access</label><button className="primary" disabled={busy||joinCode.length!==6} onClick={join}>{busy?'Joining…':'Join the game'}<ArrowRight size={18}/></button><p className="micro">{watchOnly?'The host must approve your request before you can see hidden information.':'Allow location when prompted. Your role controls who sees it.'}</p></>}
      {modal==='spectators'&&host&&<RoomControls game={game} call={call} busy={busy} confirm={setConfirm} formatTime={value=>new Date(value).toLocaleString([],{timeZone})}/>}
      {modal==='setup' &&<><div className="eyebrow">MAKE IT YOUR GAME</div><h2>Set the scene<span>.</span></h2><p>Fine-tune the chase before everyone disappears.</p><label>Playing field<select value={draft.field} onChange={e=>changeField(e.target.value)}><option value="downtown">Downtown & Stanley Park</option><option value="vancouver">Vancouver</option><option value="metro">Greater Vancouver</option><option value="custom">Custom boundary</option></select></label><p className="micro left">Presets are game boundaries, not official municipal limits.</p>{draft.field==='custom'&&<button className="secondary" onClick={()=>{setDrawing(true);setModal(null);setTab('field')}}><MapPin size={17}/>{custom.length?`Edit ${custom.length}-point field`:'Draw on the map'}<ArrowUpRight size={17}/></button>}<div className="form-grid"><label>Hiding head start<div className="input-unit"><input type="number" min={0} max={180} value={draft.hideMinutes} onChange={e=>setDraft({...draft,hideMinutes:Number(e.target.value)})}/><span>min</span></div></label><label>Wander radius<div className="input-unit"><input type="number" min={0} max={5000} value={draft.wanderMeters} onChange={e=>setDraft({...draft,wanderMeters:Number(e.target.value)})}/><span>m</span></div></label></div><p className="micro left">Set the head start to 0 to begin the hunt immediately.</p><label>Required GPS accuracy to start (metres)<input type="number" min={5} max={5000} value={draft.gpsAccuracy??50} onChange={e=>setDraft({...draft,gpsAccuracy:Number(e.target.value)})}/></label><p className="micro left">Every active player must meet this limit to start. Catches require a fix accurate to {CATCH_GPS_ACCURACY} m.</p><div className="setting-divider"/><div className="section-label">QUESTIONS AND REWARDS</div><QuestionRulesEditor value={draft.questionRules} onChange={changeQuestionRules}/><div className="section-label">HIDER CARD DECK</div>{DECK.map(c=><label className="check-setting" key={c.id}><input type="checkbox" checked={draft.deck.includes(c.id)} onChange={e=>setDraft({...draft,deck:e.target.checked?[...draft.deck,c.id]:draft.deck.filter(x=>x!==c.id)})}/><span className={'small-card '+c.color}>{c.symbol}</span><span><strong>{c.kind}</strong><small>{c.text}</small></span></label>)}<label className="check-setting"><input type="checkbox" checked={draft.photoUploads!==false} onChange={event=>setDraft({...draft,photoUploads:event.target.checked})}/>Allow in-app photo uploads</label>
      {draft.photoUploads===false&&<p className="micro left">Share photos with your team externally, then enter a proof note. Videos still use the app.</p>}
      <details className="deck-options"><summary>Choose card quantities</summary>
        {CARD_TYPES.filter(card=>draft.deck.includes(card.category)).map(card=><label key={card.id}>{card.name} · default {card.count}
          <input type="number" min={0} max={30} step={1} value={draft.cardQuantities?.[card.id]??((draft.cardTypes??CARD_TYPES.map(item=>item.id)).includes(card.id)?card.count:0)}
            onChange={event=>setDraft({...draft,cardTypes:[...new Set([...(draft.cardTypes??CARD_TYPES.map(item=>item.id)),card.id])],cardQuantities:{...draft.cardQuantities,[card.id]:Number(event.target.value)}})}/>
        </label>)}
        <button type="button" className="secondary" onClick={()=>setDraft({...draft,cardTypes:CARD_TYPES.map(card=>card.id),cardQuantities:{}})}>Restore default quantities</button>
      </details><button className="primary" disabled={busy||(draft.field==='custom'&&custom.length<3)} onClick={saveSettings}>Save game settings<Check size={18}/></button></>}
      {modal==='profile'&&<><span className="modal-icon"><Settings2 size={25}/></span><h2>Your corner<span>.</span></h2><p>A name your crew will recognize.</p><label>Player name<input value={name} maxLength={24} placeholder={me?.name||'Your name'} onChange={e=>setName(e.target.value)}/></label><button className="primary" disabled={busy} onClick={async()=>{if(game&&!await call('rename',{name}))return;localStorage.setItem('vanish.name',name);setSavedName(name);close()}}>Save name<Check size={18}/></button><label>Notification sound<select value={sound} onChange={event=>changeSound(event.target.value)}><option value="chime">Chime</option><option value="ping">Ping</option><option value="double">Double tap</option><option value="off">Off</option></select></label><label>Notification volume · {volume}%<input type="range" min={0} max={100} step={1} value={volume} onChange={event=>changeVolume(Number(event.target.value))}/></label><button className="secondary" disabled={sound==='off'||volume===0} onClick={()=>play(sound)}>Preview sound</button><label>Time zone<select value={preferredZone} onChange={e=>{setPreferredZone(e.target.value);localStorage.setItem('vanish.timeZone',e.target.value)}}><option value="">Automatic (device time zone)</option><optgroup label="Manual time zone">{timeZones.map(zone=><option value={zone} key={zone}>{zone.replaceAll('_',' ')}</option>)}</optgroup></select></label><p className="micro left">Applies to timestamps on this device. Game timers use the same clock for everyone.</p>{game&&<>{trackGps&&<button className="secondary" onClick={enableGps}><LocateFixed size={17}/>Enable / refresh GPS</button>}<p className="micro left">{gpsError||'GPS refreshes automatically while you play. Keep this tab visible and your screen awake for continuous tracking.'}</p><button className="danger-text" onClick={()=>setConfirm({type:'leave',text:'Leave this device session? Your player stays in the room. You’ll need the host to remove you before joining again.'})}><LogOut size={15}/>Leave on this device</button></>}</>}
      {modal==='question-settings'&&<><h2>Question settings<span>.</span></h2><QuestionRulesEditor value={draft.questionRules} onChange={changeQuestionRules}/><button className="primary" disabled={busy} onClick={async()=>{if(await call('questionSettings',{questionRules:draft.questionRules??game.settings.questionRules}))close()}}>Save question settings<Check size={18}/></button></>}
      {modal==='ask'&&game&&<AskQuestion game={game} call={call} busy={busy} onDone={close}/>}
      {modal==='answer'&&unanswered&&<><div className="eyebrow">INCOMING FROM THE HUNTERS</div><AnswerQuestion key={unanswered.id} question={unanswered} game={game} now={now} busy={busy} session={session.current} onVeto={()=>setConfirm({type:'vetoQuestion',id:unanswered.id,text:'Use one Veto a Question card to cancel this clue?'})} onAnswer={(answer,note,mediaId)=>setConfirm({type:'answer',id:unanswered.id,answer,note,mediaId,text:`${unanswered.type==='photo'&&answer==='photo'?'Send this photo response?':`Confirm “${answerLabel(unanswered,answer)}”?`} The first reply is shared with the hunters.`})}/><p className="micro">Only one hider needs to answer. Confirm before sending.</p></>}
      {modal==='draw'&&(myDraw?<RewardDraw key={myDraw.id} draw={myDraw} overLimit={game.cards.length>(game.handLimit??5)} busy={busy} onReveal={()=>call('reveal',{id:myDraw.id})} onKeep={indices=>setConfirm({type:'pick',id:myDraw.id,indices,text:`Keep ${indices.length===1?'this card':`these ${indices.length} cards`}? Your selection goes into the shared hand.`})} onResolve={()=>{close();navigate('cards')}}/>:<Empty icon={CheckCircle2} title="Draw complete."><button className="primary" onClick={()=>{close();setTab('cards')}}>View your cards<ArrowRight size={17}/></button></Empty>)}
      {modal==='rules'&&<><div className="eyebrow">YOUR CREW. ONE BIG PLAYING FIELD.</div><h2>The art of<br/>disappearing<span>.</span></h2><div className="rules">{[
        ['Build your crew.','Create a room, share its code, and assign everyone to a team. Start with 2–20 players, with at least one hunter and one hider. The host can play on either team. Everyone enables GPS.'],
        ['Get a head start.','Choose a game boundary, hiding time, and wander radius. When hiding ends, each hider’s last GPS position becomes their zone center.'],
        ['Ask. Answer. Eliminate.','Hunters ask radius, thermometer, matching, measuring, tentacles, and photo questions. The first confirmed hider reply is used. Location clues can narrow the field, and hunters can edit the marked regions on the map.'],
        ['Draw your advantage.','A randomly selected hider reveals the question reward and keeps the configured number of cards for the shared hand. Use Cards to pay casting costs and track active effects. Approved spectators can see both teams and the shared hand.'],
        ['Freeze, then get found.','A hider freezes when any hunter comes within 500 m. Hunters receive no freeze alert. A hunter can mark nearby hiders caught within 50 m. All hiders must be caught to stop the clock and save the score.']
      ].map(([title,text],i)=><div key={title}><b>0{i+1}</b><p><strong>{title}</strong>{text}</p></div>)}</div><div className="rule-note"><MapPin size={19}/><p>Keep the app open with your screen awake. GPS must be less than 30 seconds old and accurate to {CATCH_GPS_ACCURACY} m for a catch. Zone checks allow a small GPS accuracy margin. The hunt timer starts at zero when the head start ends. Rooms and leaderboards are available for 7 days.</p></div><button className="primary" onClick={close}>Let’s play<ArrowRight size={18}/></button></>}
      {error&&<div className="inline-error" role="alert"><AlertTriangle size={17}/>{error}</div>}
    </section></div>}
    {confirm&&<div className="modal-backdrop confirm-backdrop"><section className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-label="Confirm action"><span className="modal-icon"><CheckCheck size={25}/></span><h2>{confirm.type==='cancelGame'?'Cancel game':'Make it official'}<span>?</span></h2><p>{confirm.text}</p><div className="answer-buttons"><button className="secondary" disabled={busy} onClick={()=>setConfirm(null)}>Go back</button><button className="primary" disabled={busy} onClick={async()=>{if(confirm.type==='leave'){leave();return}const result=await call(confirm.type,{...confirm,playerId:confirm.id,confirmed:true});if(result){if(['answer','pick','vetoQuestion','transferHost'].includes(confirm.type))setModal(null);if(confirm.type==='caught')setCatchTarget('');setConfirm(null)}}}>{busy?'Saving…':confirm.type==='cancelGame'?'Yes, cancel game':'Confirm'}<Check size={17}/></button></div>{error&&<div className="inline-error" role="alert">{error}</div>}</section></div>}
  </main>;
}
function Empty({icon:Icon,title,text,children}){return <div className="empty-state"><Icon/>{title&&<strong>{title}</strong>}{text&&<p>{text}</p>}{children}</div>}
