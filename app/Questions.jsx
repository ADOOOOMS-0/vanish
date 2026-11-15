'use client';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {ArrowUpRight,MapPin,Radio} from 'lucide-react';
import Map from './Map';
import QuestionRadius from './QuestionRadius';
import {ProofUpload} from './CardRoom';
import {distance} from '../lib/game.mjs';
import {DEFAULT_QUESTION_RULES,QUESTION_LABELS,nearestFeature,photoReward} from '../lib/questions.mjs';
import {neighbourhoodAt} from '../lib/neighbourhoods.mjs';
import myMaps from '../lib/my-maps-data.mjs';

const names=QUESTION_LABELS;
const units=m=>m>=1000?`${(m/1000).toLocaleString(undefined,{maximumFractionDigits:2})} km`:`${Math.round(m)} m`;
const suffixes=['Street','Avenue','Drive','Way','Boulevard','Road','Lane','Crescent','Court','Place','Terrace','Trail'];
const referenceCategories=['school','grocery','tennis','library','bus-stop','fast-food','cafe','park','coast'];

export function QuestionRulesEditor({value,onChange}){
  const rules={...DEFAULT_QUESTION_RULES,...value};
  const change=(type,patch)=>onChange({...rules,[type]:{...rules[type],...patch}});
  function updateOption(type,index,patch){
    change(type,{options:rules[type].options.map((option,i)=>i===index?{...option,...patch}:option)});
  }
  return <div className="question-rules">
    {Object.entries(names).map(([type,name])=>{
      const rule=rules[type];
      return <details key={type} className="deck-options">
        <summary>{name} · {rule.enabled?`Draw ${rule.draw}, pick ${rule.pick}`:'Off'}</summary>
        <label className="check-setting"><input type="checkbox" checked={rule.enabled} onChange={e=>change(type,{enabled:e.target.checked})}/> Allow {name.toLowerCase()} questions</label>
        <div className="form-grid">
          <label>Draw<input type="number" min={0} max={10} value={rule.draw} onChange={e=>{const draw=Math.min(10,Math.max(0,Math.trunc(Number(e.target.value))));change(type,{draw,pick:Math.min(draw,rule.pick)})}}/></label>
          <label>Pick<input type="number" min={0} max={rule.draw} value={rule.pick} onChange={e=>change(type,{pick:Math.min(rule.draw,Math.max(0,Math.trunc(Number(e.target.value))))})}/></label>
        </div>
        {type==='photo'&&<p className="micro left">Photo questions draw one extra card after a hunter enters a hider’s wander zone.</p>}
        {['matching','measuring','tentacles','photo'].includes(type)&&<>
          {rule.options.map((option,index)=><div className="task-box" key={option.id}>
            <label>Option name<input value={option.label} maxLength={80} onChange={e=>updateOption(type,index,{label:e.target.value})}/></label>
            {['measuring','tentacles'].includes(type)&&option.id!=='starting-location'&&<label>Map reference<select value={option.category||''} onChange={e=>updateOption(type,index,{category:e.target.value,reference:undefined})}><option value="">Manual answer</option>{referenceCategories.map(c=><option key={c} value={c}>{c.replaceAll('-',' ')}</option>)}</select></label>}
            <button type="button" className="danger-text" onClick={()=>change(type,{options:rule.options.filter((_,i)=>i!==index)})}>Remove option</button>
          </div>)}
          <button type="button" className="secondary" disabled={rule.options.length>=20} onClick={()=>change(type,{options:[...rule.options,{id:'custom-'+crypto.randomUUID(),label:'New option'}]})}>Add custom option</button>
        </>}
      </details>;
    })}
    <p className="micro left">Reward changes apply to new questions. Each question keeps the reward it was sent with.</p>
  </div>;
}

export function AskQuestion({game,call,busy,onDone}){
  const rules={...DEFAULT_QUESTION_RULES,...game.settings.questionRules};
  if(!game.settings.questionRules&&game.settings.radiusEnabled===false)rules.radius={...rules.radius,enabled:false};
  const enabled=Object.keys(names).filter(type=>rules[type]?.enabled);
  const draft=game.thermometerDraft;
  const [chosen,setChosen]=useState(draft?'thermometer':enabled[0]||'radius');
  const [selection,setSelection]=useState(''),[custom,setCustom]=useState(''),[value,setValue]=useState('');
  const [amount,setAmount]=useState('5'),[unit,setUnit]=useState('km'),[relation,setRelation]=useState('inside'),[walk,setWalk]=useState('100');
  const type=draft?'thermometer':enabled.includes(chosen)?chosen:enabled[0];
  const me=game.players.find(p=>p.id===game.meId);
  const lat=me?.pos?.lat,lng=me?.pos?.lng;
  const lookupKey=type==='tentacles'&&lat!=null?`${lat},${lng},${JSON.stringify(rules.tentacles.options)}`:'';
  const [tentacles,setTentacles]=useState(null),[lookupRetry,setLookupRetry]=useState(0);
  const callRef=useRef(call);
  callRef.current=call;
  useEffect(()=>{
    if(!lookupKey)return;
    let current=true;
    void callRef.current('tentacleOptions',{},true).then(result=>{
      if(current)setTentacles({key:lookupKey,available:result?.available??null});
    });
    return ()=>{current=false};
  },[lookupKey,lookupRetry]);
  if(!type)return <p>All question types are turned off in settings.</p>;
  const rule=rules[type],options=rule.options||[];
  const available=tentacles?.key===lookupKey?tentacles.available:undefined;
  const defaultOption=type==='tentacles'?options.find(option=>available?.includes(option.id)):options[0];
  const optionId=options.some(o=>o.id===selection)||selection==='custom'?selection:defaultOption?.id||'';
  const option=options.find(o=>o.id===optionId);
  const walked=me?.pos&&draft?.from?distance(me.pos,draft.from):0;
  const meters=Number(amount)*(unit==='km'?1000:1);
  const autoMatching=type==='matching'&&['quadrant','neighbourhood','bus-line'].includes(optionId);
  const neighbourhood=optionId==='neighbourhood'&&me?.pos?neighbourhoodAt(me.pos):null;
  const needValue=type==='matching'&&!autoMatching;
  const valid=type==='radius'?meters>=50&&meters<=100000:
    !!optionId&&(optionId!=='custom'||custom.trim())&&(!needValue||value.trim())&&
    (optionId!=='neighbourhood'||neighbourhood)&&(optionId!=='bus-line'||(me?.onTransit&&me.transitLine))&&
    (type!=='tentacles'||optionId==='custom'||available?.includes(optionId));
  async function send(){
    const data=type==='radius'?{type,relation,meters}:{type,optionId,custom:custom.trim(),hunterValue:value.trim()};
    if(await call('ask',data))onDone();
  }
  return <>
    <span className="modal-icon"><Radio size={26}/></span>
    <div className="eyebrow">NARROW THE FIELD</div>
    <h2>{draft?'Finish thermometer':'Ask a question'}<span>.</span></h2>
    <label>Question type<select value={type} disabled={!!draft} onChange={e=>{setChosen(e.target.value);setSelection('');setValue('');setCustom('')}}>{(draft?['thermometer']:enabled).map(id=><option key={id} value={id}>{names[id]}</option>)}</select></label>
    <p className="micro left">Reward: draw {rule.draw}, pick {rule.pick}{game.freeQuestions>0?' · next question is free':''}.</p>
    {type==='radius'&&<>
      <label>Are the hiders<select value={relation} onChange={e=>setRelation(e.target.value)}><option value="inside">Inside the radius</option><option value="outside">Outside the radius</option></select></label>
      <div className="form-grid"><label>Radius<input type="number" min={unit==='km'?.05:50} max={unit==='km'?100:100000} step="any" value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Units<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="km">Kilometres</option><option value="m">Metres</option></select></label></div>
      <p className="micro left">The circle is centered on your location when sent.</p>
    </>}
    {type==='thermometer'&&(draft?<>
      <p>Point A is saved. Walk at least <strong>{units(draft.meters)}</strong> from it, then record Point B.</p>
      <div className="question-preview">{units(walked)} from Point A</div>
      <button className="primary" disabled={busy||walked<draft.meters||!!game.pause} onClick={async()=>{if(await call('finishThermometer'))onDone()}}>Record Point B and send<ArrowUpRight size={17}/></button>
      <button className="secondary" disabled={busy||!!game.pause} onClick={()=>call('cancelThermometer')}>Cancel thermometer</button>
    </>:<>
      <p>Save Point A, travel the chosen distance, and save Point B. Hiders compare their distances to the two points.</p>
      <label>Minimum distance in metres<input type="number" min={10} max={50000} value={walk} onChange={e=>setWalk(e.target.value)}/></label>
      <button className="primary" disabled={busy||Number(walk)<10||Number(walk)>50000||!!game.pause} onClick={()=>call('beginThermometer',{meters:Number(walk)})}>Save Point A<MapPin size={17}/></button>
    </>)}
    {['matching','measuring','tentacles','photo'].includes(type)&&<>
      <label>{type==='photo'?'Photo subject':type==='matching'?'Compare':type==='measuring'?'Measure distance to':'Nearest place within 1 km'}
        <select value={optionId} onChange={e=>{setSelection(e.target.value);setValue('')}}>
          {!optionId&&<option value="" disabled>Choose an option</option>}
          {options.map(o=><option key={o.id} value={o.id} disabled={(type==='tentacles'&&!available?.includes(o.id))||(o.id==='bus-line'&&(!me?.onTransit||!me.transitLine))}>{o.label}{type==='tentacles'&&available&&!available.includes(o.id)?' · none nearby':''}</option>)}
          <option value="custom">Custom prompt</option>
        </select>
      </label>
      {type==='tentacles'&&available===null&&<p className="micro left" role="status">Could not check nearby landmarks. <button className="text-button" onClick={()=>{setTentacles(null);setLookupRetry(x=>x+1)}}>Retry</button></p>}
      {type==='tentacles'&&available?.length===0&&<p className="micro left" role="status">No mapped landmarks are within 1 km of your location. Choose a different question or write a custom prompt.</p>}
      {type==='tentacles'&&available===undefined&&<p className="micro left" role="status">{lookupKey?'Checking for landmarks within 1 km…':'Waiting for your GPS location.'}</p>}
      {type==='tentacles'&&option&&available&&!available.includes(option.id)&&<p className="micro left" role="alert">No mapped {option.label.toLowerCase()} locations are within 1 km of you.</p>}
      {optionId==='custom'&&<label>{type==='photo'?'Custom photo subject':'Custom prompt or place type'}<input maxLength={80} value={custom} onChange={e=>setCustom(e.target.value)}/></label>}
      {needValue&&<label>Your {option?.label.toLowerCase()||'answer'}<input value={value} maxLength={100} list={optionId==='street-type'?'street-types':undefined} placeholder={optionId==='bus-line'?'e.g. 99 B-Line':'Enter the value hiders should compare'} onChange={e=>setValue(e.target.value)}/></label>}
      {type==='matching'&&optionId==='bus-line'&&<p className="micro left">{me?.onTransit&&me.transitLine?`Your current transit line: ${me.transitLine}`:'Board transit and save your line on Field to ask this question.'}</p>}
      {optionId==='neighbourhood'&&<p className="micro left" role="status">{neighbourhood?`Your neighbourhood: ${neighbourhood.name}`:'You must be inside one of the five mapped neighbourhoods to ask this question.'}</p>}
      <datalist id="street-types">{suffixes.map(n=><option key={n} value={n}/>)}</datalist>
      <p className="micro left">{type==='photo'?'Ask for something hiders can photograph from where they are.':type==='matching'?'Hiders can compare your answer or reply in their own words.':type==='measuring'?'Mapped answers compare distances to the same reference points and narrow the field.':optionId==='custom'?'Hiders write their own answer within the 1 km circle.':'The circle is always 1 km. Hiders outside it can reply N/A.'}</p>
    </>}
    {type!=='thermometer'&&<button className="primary" disabled={busy||!valid||!!game.pause} onClick={send}>Send to hiders<ArrowUpRight size={18}/></button>}
  </>;
}

export function questionLabel(q){
  const type=q.type||'radius';
  return q.prompt||(type==='radius'?`${q.relation==='inside'?'Inside':'Outside'} ${units(q.meters)}?`:names[type]);
}

export function answerLabel(q,answer=q.answer){
  if(answer===null||answer===undefined)return 'Awaiting hiders';
  if(typeof answer==='boolean')return answer?'YES':'NO';
  if(q.type==='photo')return answer==='unknown'||answer.choice==='unknown'?'Unable to take photo':answer.external?'Photo shared outside Vanish':'Photo submitted';
  if(typeof answer==='object')return answer.choice==='custom'?answer.message:answer.choice==='unknown'?'Unsure / mixed':answer.choice;
  return q.geo?.features?.find(f=>f.id===answer)?.name||({outside:'N/A · outside 1 km',unknown:'Unsure / mixed',equal:'About the same'}[answer]??answer);
}

export function AnswerQuestion({question:q,game,now,busy,session,onAnswer,onVeto}){
  const type=q.type||'radius';
  const [custom,setCustom]=useState(''),[selection,setSelection]=useState(''),[note,setNote]=useState('');
  const [showThermometer,setShowThermometer]=useState(true);
  const [photo,setPhoto]=useState(null),[uploadingPhoto,setUploadingPhoto]=useState(false);
  function handlePhotoUpload(uploading){
    if(uploading)setPhoto(null);
    setUploadingPhoto(uploading);
  }
  const thermometerPanelId=useId();
  const showReference=type!=='thermometer'||showThermometer;
  const hiders=useMemo(()=>game.players.filter(p=>p.team==='hider'&&!p.caught).map(p=>({...p,anchor:undefined})),[game.players]);
  const questions=useMemo(()=>[q],[q]);
  const bundled=q.geo?.source?.startsWith('Vancouver HS /')&&type!=='tentacles'?myMaps[q.category]?.rows:undefined;
  const features=useMemo(()=>bundled?.map(([id,name,lat,lng])=>({id,name,lat,lng}))||q.geo?.features||[],[bundled,q.geo]);
  const preview=useMemo(()=>bundled?{...q,geo:{...q.geo,features}}:q,[q,bundled,features]);
  const quadrant=(p,c)=>`${p.lat>=c.lat?'North':'South'}${p.lng>=c.lng?'east':'west'}`;
  const choice=(answer,label)=> <button key={label} type="button" className="secondary" disabled={busy||!!game.pause} onClick={()=>onAnswer(answer,note.trim())}>{label}</button>;
  const comparisons=hiders.filter(p=>p.pos||q.optionId==='bus-line').map(p=>{
    if(q.optionId==='bus-line'){
      const routes=p.busLines||[];
      return routes.length?`${p.name}: nearest stop routes ${routes.join(', ')}`:`${p.name}: save nearest stop routes on Field.`;
    }
    const pos=p.pos,fresh=now-pos.at<30000;
    if(!fresh)return `${p.name}: last known location — refresh GPS to compare.`;
    if(pos.accuracy>250)return `${p.name}: GPS is too imprecise to compare. Use what you can verify nearby.`;
    if(type==='thermometer'&&q.from&&q.center){
      const a=distance(pos,q.from),b=distance(pos,q.center);
      const uncertainty=pos.accuracy*2+(q.fromAccuracy||0)+(q.centerAccuracy||0);
      return `${p.name}: ${units(a)} from A, ${units(b)} from B · ${Math.abs(a-b)<=uncertainty?'similar within GPS accuracy':b<a?'hotter':'colder'}`;
    }
    if(type==='matching'&&q.quadrantCenter)return `${p.name}: ${quadrant(pos,q.quadrantCenter)} quadrant`;
    const match=features.length?nearestFeature(pos,features):null;
    const nearest=match?`${match.feature.name} · ${units(match.distance)}`:'no mapped place available';
    if(type==='matching'&&q.neighbourhoodId)return `${p.name}: ${neighbourhoodAt(pos)?.name||'outside the five mapped neighbourhoods'}`;
    if(type==='tentacles'&&q.center){
      const gap=distance(pos,q.center);
      return gap>1000?`${p.name}: ${units(gap)} from the hunter · outside the 1 km circle`:
        `${p.name}: ${units(gap)} from the hunter · nearest mapped place: ${nearest}`;
    }
    if(type==='measuring'||features.length)return `${p.name}: ${nearest}`;
    return null;
  }).filter(Boolean);
  const extras=<>
    <label>Message to hunters (optional)<textarea rows={2} maxLength={300} value={note} onChange={event=>setNote(event.target.value)} /></label>
    {game.cards?.some(card=>card.id==='veto')&&<button type="button" className="secondary" disabled={busy||!!game.pause} onClick={onVeto}>Veto this question</button>}
  </>;
  if(type==='photo'){
    const inApp=game.settings.photoUploads!==false;
    const reward=photoReward(game,q.reward);
    return <>
      <div className="answer-question">{questionLabel(q)}</div>
      {!q.free&&reward.pick>0&&<p className="micro left">Reward · Draw {reward.draw}, pick {reward.pick}</p>}
      {inApp
        ? <ProofUpload session={session} questionId={q.id} onUploaded={setPhoto} onUploading={handlePhotoUpload}/>
        : <p>Share the photo with the hunters outside Vanish and add a note below.</p>}
      {extras}
      <div className="answer-buttons">
        {choice('unknown','Unable to take photo')}
        <button className="primary" disabled={busy||uploadingPhoto||!!game.pause||(inApp?!photo:!note.trim())}
          onClick={()=>onAnswer('photo',note.trim(),inApp?photo.id:undefined)}>Submit photo</button>
      </div>
    </>;
  }
  if(type==='radius'){
    const prompt=`${hiders.length===1?'Are you':'Are all hiders'} ${q.relation==='inside'?'within':'outside'} ${units(q.meters)} of ${q.askedName}’s question location?`;
    return <><div className="answer-question">{prompt}</div><QuestionRadius question={q} players={game.players} meId={game.meId} now={now}/>{extras}<div className="answer-buttons">{choice(false,'No')}{choice(true,'Yes')}</div></>;
  }
  return <>
    <div className="answer-question">{questionLabel(q)}</div>
    {type==='thermometer'&&q.center&&<button type="button" className="secondary" aria-expanded={showThermometer}
      aria-controls={thermometerPanelId} onClick={()=>setShowThermometer(visible=>!visible)}>
      {showThermometer?'Hide points A and B':'Show points A and B'}
    </button>}
    <div id={type==='thermometer'?thermometerPanelId:undefined} hidden={!showReference}>
    {q.center&&showReference&&<figure className="question-radius">
      <div className="question-radius-heading"><strong>{names[type]} reference</strong><span>{type==='tentacles'?'1 km circle':type==='thermometer'?'Point A → Point B':'Compare both teams'}</span></div>
      <div className="question-radius-map"><Map key={q.id} focusQuestion={preview} questions={questions} polygon={game.settings.polygon} players={hiders} meId={game.meId} now={now}/></div>
      <figcaption>Purple pins show hiders. {q.geo?.sourceUrl?<a href={q.geo.sourceUrl} target="_blank" rel="noreferrer">{q.geo.source}</a>:q.geo?.source||'Markers show the locations recorded when the question was sent.'}</figcaption>
      {q.geo?.source?.startsWith('TransLink GTFS')&&<p className="micro left">Route and arrival data used in this product or service is provided by permission of TransLink. TransLink assumes no responsibility for the accuracy or currency of the Data used in this product or service.</p>}
    </figure>}
    {showReference&&(q.hunterValue||Number.isFinite(q.hunterDistance)||comparisons.length>0)&&<div className="task-box">
      {q.hunterValue&&<strong>Hunter’s answer: {q.hunterValue}</strong>}
      {Number.isFinite(q.hunterDistance)&&<strong>Hunter’s distance: {units(q.hunterDistance)}</strong>}
      {comparisons.map(line=><p key={line}>{line}</p>)}
    </div>}
    </div>
    {(type==='measuring'||type==='tentacles')&&!q.geo?.complete&&<p className="micro left">{features.length?'Check the listed places and verify your answer on the ground.':'Use what you can verify on the ground.'} Unsure or mixed replies earn no cards.</p>}
    {extras}
    {type==='thermometer'&&<div className="answer-buttons">{choice('hotter','Hotter')}{choice('colder','Colder')}{choice('equal','About the same')}{choice('unknown','Unsure / mixed')}</div>}
    {type==='measuring'&&<div className="answer-buttons">{choice('closer','Closer')}{choice('farther','Farther')}{choice('equal','About the same')}{choice('unknown','Unsure / mixed')}</div>}
    {type==='matching'&&(q.quadrantCenter||q.neighbourhoodId)&&<p className="micro left">Choose Same if all uncaught hiders match, Different if none match, or Unsure / mixed if you’re split.</p>}
    {type==='matching'&&<div className="answer-buttons">{choice({choice:'same'},'Same')}{choice({choice:'different'},'Different')}{choice({choice:'unknown'},'Unsure / mixed')}</div>}
    {type==='tentacles'&&<>
      {!!features.length&&<label>Nearest mapped place<select value={selection} onChange={e=>setSelection(e.target.value)}><option value="">Choose a place</option>{features.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
      <div className="answer-buttons">{selection&&choice(selection,'Use selected place')}{choice('outside','N/A · outside 1 km')}{choice('unknown','Unsure / mixed')}</div>
    </>}
    {(type==='matching'||(type==='tentacles'&&q.manual))&&<><label>Custom reply<input value={custom} maxLength={200} onChange={e=>setCustom(e.target.value)} placeholder="Describe what you found"/></label>{custom.trim()&&choice({choice:'custom',message:custom.trim()},'Use custom reply')}</>}
  </>;
}
