'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {ChevronUp,LocateFixed,MapPin,Pencil,Route,Users,X} from 'lucide-react';
import {LOCATION_STALE_MS} from '../lib/game.mjs';
import {buildClueRegions,circleOutline,clueChangesField,clueLandmark,fieldBounds,fieldMaskMarkup} from '../lib/map-geometry.mjs';
import {nearestFeature,QUESTION_LABELS} from '../lib/questions.mjs';
import {NEIGHBOURHOODS} from '../lib/neighbourhoods.mjs';
import './map-controls.css';

declare global {interface Window { L:any }}

type Point = [number,number];
type Coordinates = {lat:number; lng:number};
type Fix = Coordinates & {at:number; accuracy:number};
type Player = {
  id:string; name:string; team:string; online:boolean; caught:boolean;
  pos?:Fix; anchor?:Coordinates; wanderMeters?:number;
};
type MapEdit = {id:string; mode:'exclude'|'restore'; polygon:Point[]; by?:string};
type Feature = Coordinates & {id:string; name:string; path?:Point[]};
type Question = {
  id:string; type?:keyof typeof QUESTION_LABELS; label?:string; center?:Coordinates;
  from?:Coordinates; quadrantCenter?:Coordinates; neighbourhoodId?:string; hunterDistance?:number; meters?:number; relation?:string;
  answer?:unknown; vetoed?:boolean; retired?:boolean; mapDisabled?:boolean;
  geo?:{features:Feature[]};
};
type ReturnRoute = {
  returnTarget?:Coordinates; returnPosition?:Fix; ready?:boolean; distanceMeters?:number;
};
type MapProps = {
  polygon?:Point[]; players?:Player[]; questions?:Question[];
  oldAnchors?:(Coordinates & {name:string})[]; wander?:number;
  selecting?:boolean; onPoint?:(point:Point)=>void; fitKey?:number; locateKey?:number;
  meId?:string; now?:number; showLocations?:boolean; timeZone?:string;
  focusQuestion?:Question; clueFocus?:{id:string; key:number}; thermometerDraft?:{from:Coordinates};
  showThermometerPoints?:boolean;
  canEdit?:boolean; mapEditBusy?:boolean; mapEdits?:MapEdit[];
  onMapEdit?:(data:object)=>Promise<unknown>; mapPaused?:boolean; returnRoute?:ReturnRoute|null;
};

const EMPTY:never[]=[];
const coords=(point:Coordinates):Point=>[point.lat,point.lng];

function locationAge(at:number,now:number){
  const seconds=Math.max(0,Math.floor((now-at)/1000));
  if(seconds<10)return 'just now';
  if(seconds<60)return `${seconds} seconds ago`;
  const minutes=Math.floor(seconds/60);
  if(minutes<60)return `${minutes} minute${minutes===1?'':'s'} ago`;
  const hours=Math.floor(minutes/60);
  return `${hours} hour${hours===1?'':'s'} ago`;
}

let loading:Promise<any>|null=null;
function load(){
  if(window.L)return Promise.resolve(window.L);
  if(!loading)loading=new Promise((resolve,reject)=>{
    const css=document.createElement('link');
    css.rel='stylesheet';
    css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    const script=document.createElement('script');
    script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.onload=()=>resolve(window.L);
    script.onerror=()=>{
      loading=null;
      reject(new Error('Map library could not load. Check your connection.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

function bindLabel(layer:any,label:string,options?:object){
  const text=document.createElement('span');
  text.textContent=label;
  return layer.bindTooltip(text,options);
}

function drawNeighbourhood(L:any,layer:any,selected:string,answer?:unknown){
  const region=NEIGHBOURHOODS.find(item=>item.id===selected);
  if(!region)return;
  const style={fill:false,interactive:false,lineJoin:'round'};
  L.polygon(region.polygons,{...style,color:'#fff',weight:8,opacity:.95}).addTo(layer);
  const rejected=(answer as {choice?:string}|null)?.choice==='different';
  return bindLabel(L.polygon(region.polygons,{color:rejected?'#774d3f':region.color,weight:4,
    fillColor:rejected?'#774d3f':region.color,fillOpacity:rejected ? .23 : .12,
    lineJoin:'round'}),region.name,{permanent:true,direction:'center',className:'question-radius-label'}).addTo(layer);
}

function drawThermometer(L:any,layer:any,from:Coordinates,to?:Coordinates){
  const points=[coords(from)];
  if(to){
    points.push(coords(to));
    L.polyline(points,{color:'#9b621c',weight:3,dashArray:'6 5',interactive:false}).addTo(layer);
  }
  points.forEach((point,index)=>bindLabel(L.circleMarker(point,{radius:5,color:'#875514',fillColor:'#fff',fillOpacity:1}),
    index?'B · Finish':'A · Start',{permanent:true,direction:'top',className:'question-radius-label'}).addTo(layer));
  return points;
}

function drawQuestionPreview(L:any,layer:any,question:Question,polygon:Point[]|undefined,players:Player[]){
  const bounds=L.latLngBounds([]);
  const addPoint=(point:Coordinates,label:string,color='#875514')=>{
    const location=coords(point);
    bounds.extend(location);
    return bindLabel(L.circleMarker(location,{radius:5,color,fillColor:'#fff',fillOpacity:1}),label,
      {permanent:true,direction:'top'}).addTo(layer);
  };
  if(question.type==='thermometer'&&question.from&&question.center){
    bounds.extend(drawThermometer(L,layer,question.from,question.center));
  }else if(question.center){
    const center=coords(question.center);
    const radius=question.type==='tentacles'?1000:!question.type||question.type==='radius'?question.meters:undefined;
    if(radius){
      const circle=L.circle(center,{radius,color:'#a56b1d',weight:2,fillOpacity:.13}).addTo(layer);
      bounds.extend(circle.getBounds());
      if(question.type!=='tentacles'){
        const length=radius>=1000?`${radius/1000} km`:`${radius} m`;
        const line=L.polyline([center,[question.center.lat,circle.getBounds().getEast()]],{color:'#875514',weight:2,dashArray:'4 4'});
        bindLabel(line,`${length} radius`,{permanent:true,direction:'top',className:'question-radius-label'}).addTo(layer);
      }
    }
    addPoint(question.center,'Hunter');
  }

  if(question.neighbourhoodId){
    const region=drawNeighbourhood(L,layer,question.neighbourhoodId,question.answer);
    if(region)bounds.extend(region.getBounds());
  }
  const quadrants=question.quadrantCenter;
  if(quadrants){
    const field=fieldBounds(polygon)||{
      south:quadrants.lat-.018,north:quadrants.lat+.018,west:quadrants.lng-.028,east:quadrants.lng+.028,
    };
    bounds.extend([[field.south,field.west],[field.north,field.east]]);
    const style={color:'#356e7a',weight:2,dashArray:'6 4'};
    L.polyline([[field.south,quadrants.lng],[field.north,quadrants.lng]],style).addTo(layer);
    L.polyline([[quadrants.lat,field.west],[quadrants.lat,field.east]],style).addTo(layer);
    for(const [vertical,latitude] of [['N',field.north],['S',field.south]] as const){
      for(const [horizontal,longitude] of [['W',field.west],['E',field.east]] as const){
        const location:Point=[(latitude+quadrants.lat)/2,(longitude+quadrants.lng)/2];
        bindLabel(L.circleMarker(location,{radius:0,interactive:false}),vertical+horizontal,
          {permanent:true,direction:'center',className:'map-quadrant-label'}).addTo(layer);
      }
    }
  }

  const features=question.geo?.features||[];
  const participantPoints=[question.center,...players.map(player=>player.pos)].filter(Boolean) as Coordinates[];
  const nearestIds=new Set(participantPoints.map(point=>nearestFeature(point,features)?.feature.id));
  for(const feature of features){
    if(feature.path?.length){
      const busLine=question.type==='matching'&&question.label&&question.geo?.features[0]?.id.startsWith('bus-');
      if(busLine)L.polyline(feature.path,{color:'#fff',weight:8,interactive:false}).addTo(layer);
      const line=bindLabel(L.polyline(feature.path,{color:'#126a91',weight:busLine?5:3}),feature.name,{sticky:true}).addTo(layer);
      if(busLine)bounds.extend(line.getBounds());
    }else{
      const highlighted=nearestIds.has(feature.id);
      bindLabel(L.circleMarker(coords(feature),{radius:highlighted?6:4,color:'#28647a',weight:2,
        fillColor:highlighted?'#d0f0fb':'#f1f9fa',fillOpacity:1}),feature.name).addTo(layer);
      if(highlighted||question.type==='tentacles')bounds.extend(coords(feature));
    }
  }
  for(const player of players)if(player.pos)bounds.extend(coords(player.pos));
  return bounds;
}

function clueLabel(question:Question){
  const type=QUESTION_LABELS[question.type||'radius'];
  if(question.label)return `${type} · ${question.label}`;
  return question.meters?`${type} · ${question.meters} m`:type;
}

export default function Map({
  polygon,players=EMPTY,questions=EMPTY,oldAnchors=EMPTY,wander=200,selecting=false,onPoint,fitKey=0,
  locateKey=0,meId,now=Date.now(),showLocations,timeZone,focusQuestion,canEdit,mapEditBusy,
  mapEdits=EMPTY,onMapEdit,mapPaused,returnRoute,clueFocus,thermometerDraft,showThermometerPoints=true,
}:MapProps){
  const element=useRef<HTMLDivElement>(null);
  const map=useRef<any>(null),layer=useRef<any>(null),previewBounds=useRef<any>(null);
  const clueCache=useRef<{
    field:string;
    entries:Record<string,{key:string;regions:ReturnType<typeof buildClueRegions>}>;
  }>({field:'',entries:{}});
  const id=useId().replace(/[^a-zA-Z0-9_-]/g,'');
  const latest=useRef({polygon,questions,mapEdits,focusQuestion});
  const click=useRef(onPoint);
  const [ready,setReady]=useState(false),[error,setError]=useState('');
  const [locationsOpen,setLocationsOpen]=useState(false),[selectedId,setSelectedId]=useState<string|null>(null);
  const [editsOpen,setEditsOpen]=useState(false),[draft,setDraft]=useState<MapEdit|null>(null);
  const [returnOpen,setReturnOpen]=useState(false);
  const editEnabled=!!canEdit&&!selecting&&!!onMapEdit;
  const activeDraft=editEnabled?draft:null;
  const editing=selecting||!!onPoint||!!activeDraft;
  const returnTarget=returnRoute?.returnTarget;
  const guiding=returnOpen&&!!returnTarget;
  const located=players.filter((player):player is Player & {pos:Fix}=>!!player.pos);
  const staleIds=mapPaused?'':located.filter(player=>now-player.pos.at>=LOCATION_STALE_MS).map(player=>player.id).join(',');
  const ordered=selectedId?[...located.filter(player=>player.id===selectedId),...located.filter(player=>player.id!==selectedId)]:located;

  latest.current={polygon,questions,mapEdits,focusQuestion};
  click.current=onPoint??(activeDraft?(point)=>{
    setDraft(previous=>previous&&previous.polygon.length<60?
      {...previous,id:crypto.randomUUID(),polygon:[...previous.polygon,point]}:previous);
  }:undefined);

  useEffect(()=>{
    if(!editEnabled){setDraft(null);setEditsOpen(false);}
  },[editEnabled]);
  useEffect(()=>{if(!returnTarget)setReturnOpen(false)},[!!returnTarget]);

  function fitReturn(){
    if(!map.current||!returnTarget)return;
    const bounds=window.L.latLngBounds([coords(returnTarget)]);
    if(returnRoute?.returnPosition)bounds.extend(coords(returnRoute.returnPosition));
    map.current.fitBounds(bounds,{padding:[35,35],maxZoom:17,animate:false});
  }

  function showReturnGuide(){
    setReturnOpen(true);
    setLocationsOpen(false);
    fitReturn();
  }

  useEffect(()=>{
    let cancelled=false;
    let observer:ResizeObserver|undefined;
    let animationFrame=0;
    void load().then(L=>{
      if(cancelled||!element.current)return;
      const m=L.map(element.current,{zoomControl:false,attributionControl:true,minZoom:focusQuestion?6:10,maxZoom:19})
        .setView([49.267,-123.12],12);
      map.current=m;
      const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(m);
      tiles.on('tileerror',()=>setError('Map tiles unavailable. Game syncing is still active.'));
      tiles.on('tileload',()=>setError(''));
      L.control.zoom({position:'bottomright'}).addTo(m);
      L.control.scale({position:'bottomleft',imperial:false}).addTo(m);
      layer.current=L.layerGroup().addTo(m);

      const pane=m.createPane('fieldMask');
      pane.style.zIndex='350';
      pane.style.pointerEvents='none';
      const mask=document.createElementNS('http://www.w3.org/2000/svg','svg');
      mask.style.position='absolute';
      mask.style.overflow='visible';
      pane.append(mask);
      let previousDraw='';
      function draw(){
        const data=latest.current;
        if(data.focusQuestion||!data.polygon?.length){
          mask.innerHTML='';
          previousDraw='';
          return;
        }
        const field=data.polygon;
        const size=m.getSize();
        L.DomUtil.setPosition(mask,m.containerPointToLayerPoint([0,0]));
        const fieldKey=JSON.stringify(field);
        const active=data.questions.filter(question=>clueChangesField(question)&&!question.mapDisabled);
        const keys=active.map(question=>JSON.stringify([question.id,question.answer,question.hunterDistance]));
        const anchor=m.latLngToContainerPoint(field[0]);
        const drawKey=JSON.stringify([fieldKey,keys,data.mapEdits,size.x,size.y,anchor.x,anchor.y,m.getZoom()]);
        if(drawKey===previousDraw)return;
        previousDraw=drawKey;
        mask.setAttribute('width',size.x);
        mask.setAttribute('height',size.y);
        const cached=clueCache.current.field===fieldKey?clueCache.current.entries:{};
        const entries=Object.fromEntries(active.map((question,index)=>{
          const key=keys[index];
          if(cached[question.id]?.key===key)return [question.id,cached[question.id]];
          const regions=buildClueRegions(question,field).map(region=>({
            ...region,circles:region.circles?.map(circle=>({...circle,
              outline:circleOutline(circle.center,circle.meters,region.mode==='retain'),
            })),
          }));
          return [question.id,{key,regions}];
        }));
        clueCache.current={field:fieldKey,entries};
        const clues=active.flatMap(question=>entries[question.id].regions);
        mask.innerHTML=fieldMaskMarkup({prefix:`field-${id}`,field,clues,
          edits:data.mapEdits,width:size.x,height:size.y,project:(point:Point)=>m.latLngToContainerPoint(point)});
      }
      const scheduleDraw=()=>{
        if(!animationFrame)animationFrame=requestAnimationFrame(()=>{
          animationFrame=0;
          draw();
        });
      };
      m.on('moveend zoomend resize',scheduleDraw);
      m.on('click',(event:any)=>click.current?.([event.latlng.lat,event.latlng.lng]));
      observer=new ResizeObserver(()=>{m.invalidateSize();scheduleDraw()});
      observer.observe(element.current);
      setReady(true);
      draw();
    }).catch(reason=>{if(!cancelled)setError(reason.message)});
    return ()=>{
      cancelled=true;
      observer?.disconnect();
      cancelAnimationFrame(animationFrame);
      if(map.current){map.current.remove();map.current=null;}
    };
  },[]);

  useEffect(()=>{
    if(!ready||!map.current)return;
    const L=window.L,m=map.current,l=layer.current;
    l.clearLayers();
    previewBounds.current=null;
    if(polygon&&polygon.length>=2)L.polygon(polygon,{color:'#26866e',weight:2,dashArray:selecting?'6 6':undefined,fill:false}).addTo(l);
    if(selecting)polygon?.forEach(point=>L.circleMarker(point,{radius:5,color:'#174b3f',fillColor:'#cbf285',fillOpacity:1}).addTo(l));
    if(focusQuestion){
      previewBounds.current=drawQuestionPreview(L,l,focusQuestion,polygon,players);
    }else{
      const focused=questions.find(question=>question.id===clueFocus?.id);
      const current=questions.filter(question=>!question.vetoed&&!question.retired);
      const open=current.find(question=>question.answer==null);
      const neighbourhood=open||focused||current.at(-1);
      if(!editing&&neighbourhood?.neighbourhoodId)drawNeighbourhood(L,l,neighbourhood.neighbourhoodId,neighbourhood.mapDisabled?undefined:neighbourhood.answer);
      const focusedThermometer=focused?.type==='thermometer'&&focused.from&&focused.center?focused:null;
      const thermometer=focusedThermometer||current.findLast(q=>q.type==='thermometer'&&q.from&&q.center);
      const tentacles=focused?.type==='tentacles'?focused:current.findLast(q=>clueLandmark(q));
      if(showThermometerPoints){
        if(thermometerDraft?.from&&!focusedThermometer)drawThermometer(L,l,thermometerDraft.from);
        else if(thermometer?.from&&thermometer.center)drawThermometer(L,l,thermometer.from,thermometer.center);
      }
      const landmark=tentacles&&clueLandmark(tentacles);
      if(landmark)bindLabel(L.circleMarker(coords(landmark),{radius:8,color:'#24647b',weight:3,fillColor:'#d7f4fa',fillOpacity:1}),
        landmark.name,{permanent:true,direction:'top',className:'question-radius-label'}).addTo(l);
      for(const question of questions){
        const type=question.type||'radius';
        if(question.vetoed||question.retired||question.mapDisabled||!question.center||!question.meters||
          (type!=='radius'&&type!=='tentacles'))continue;
        const inside=question.relation==='inside'?question.answer:!question.answer;
        L.circle(coords(question.center),{radius:question.meters,color:question.answer==null?'#a56b1d':type==='tentacles'?(question.answer==='outside'?'#cc744e':'#a56b1d'):inside?'#2e846d':'#cc744e',
          weight:2,fill:false,dashArray:question.answer==null?'7 6':'4 5'}).addTo(l);
      }
      for(const edit of mapEdits){
        L.polygon(edit.polygon,{color:edit.mode==='restore'?'#26866e':'#936240',weight:2,dashArray:'5 5',
          fill:false,interactive:false}).addTo(l);
      }
    }
    if(activeDraft){
      const color=activeDraft.mode==='restore'?'#26866e':'#b7543d';
      if(activeDraft.polygon.length>=3)L.polygon(activeDraft.polygon,{color,weight:3,fillOpacity:.1,interactive:false}).addTo(l);
      else if(activeDraft.polygon.length===2)L.polyline(activeDraft.polygon,{color,weight:3,interactive:false}).addTo(l);
      for(const point of activeDraft.polygon)L.circleMarker(point,{radius:5,color,fillColor:'#fff',fillOpacity:1,interactive:false}).addTo(l);
    }
    for(const anchor of oldAnchors)bindLabel(L.circleMarker(coords(anchor),{radius:9,color:'#b55c39',dashArray:'3 3'}),
      `Old hiding zone: ${anchor.name}`).addTo(l);
    const stale=new Set(staleIds.split(','));
    for(const player of located){
      const {pos}=player;
      if(player.anchor)L.circle(coords(player.anchor),{radius:player.wanderMeters??wander,color:'#8c64b0',weight:2,
        fillColor:'#b6a1d5',fillOpacity:.15}).addTo(l);
      const mine=player.id===meId,lastKnown=stale.has(player.id);
      const name=player.name.slice(0,1).replace(/[<>"&]/g,'');
      const marker=L.marker(coords(pos),{
        interactive:!editing,keyboard:!editing,title:mine&&returnTarget?'Show my return guide':player.name,
        icon:L.divIcon({className:'player-marker',html:`<span class="map-person ${player.team==='hider'?'map-hider':''} ${mine?'map-me':''} ${lastKnown?'map-stale':''}">${name}</span>${lastKnown?'<span class="map-stale-label">Last known</span>':''}`,
          iconSize:[34,34],iconAnchor:[17,17]}),
      });
      bindLabel(marker,`${player.name}${mine?' · You':''}${player.caught?' · Caught':''}`).addTo(l);
      if(!editing)marker.on('click',()=>{
        if(mine&&returnTarget)showReturnGuide();
        else if(showLocations){setSelectedId(player.id);setLocationsOpen(true);}
      });
    }
    if(guiding&&returnTarget){
      const target=coords(returnTarget),position=returnRoute?.returnPosition;
      L.circle(target,{radius:100,color:'#2b769c',weight:2,fillOpacity:.16,interactive:false}).addTo(l);
      if(position){
        const current=coords(position);
        L.polyline([current,target],{color:'#1d6896',weight:3,dashArray:'8 6',interactive:false}).addTo(l);
        bindLabel(L.circleMarker(current,{radius:7,color:'#ffffff',fillColor:'#2676a3',fillOpacity:1}),
          'Your current location',{permanent:true,direction:'top'}).addTo(l);
      }
    }
    m.fire('moveend');
  },[ready,polygon,players,questions,oldAnchors,wander,selecting,meId,staleIds,focusQuestion,mapEdits,activeDraft,guiding,returnRoute,clueFocus,thermometerDraft,showThermometerPoints,editing]);

  useEffect(()=>{
    if(!ready||!focusQuestion)return;
    const m=map.current;
    const fit=()=>{if(previewBounds.current?.isValid())m.fitBounds(previewBounds.current,{padding:[25,25],maxZoom:17,animate:false})};
    fit();
    m.on('resize',fit);
    return ()=>{m.off('resize',fit)};
  },[ready,focusQuestion?.id]);
  useEffect(()=>{if(ready&&polygon&&polygon.length>=3&&!focusQuestion)map.current.fitBounds(polygon,{padding:[35,35],maxZoom:14})},
    [ready,fitKey]);
  useEffect(()=>{if(ready&&returnTarget&&!polygon?.length)fitReturn()},[ready,!!returnTarget]);
  useEffect(()=>{
    if(!ready||!locateKey)return;
    const player=players.find(item=>item.id===meId);
    if(player?.pos)map.current.setView(coords(player.pos),15);
  },[locateKey,ready]);

  useEffect(()=>{
    if(!ready||!clueFocus)return;
    const q=questions.find(question=>question.id===clueFocus.id);
    if(!q)return;
    const landmark=clueLandmark(q);
    const region=NEIGHBOURHOODS.find(item=>item.id===q.neighbourhoodId);
    if(region)map.current.fitBounds(window.L.polygon(region.polygons).getBounds(),{padding:[35,35],maxZoom:15});
    else if(landmark)map.current.setView(coords(landmark),16);
    else if(showThermometerPoints&&q.type==='thermometer'&&q.from&&q.center)
      map.current.fitBounds([coords(q.from),coords(q.center)],{padding:[55,55],maxZoom:16});
  },[ready,clueFocus]);

  const editClues=questions.filter(clueChangesField);
  const returnDirections=returnTarget?`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${encodeURIComponent(coords(returnTarget).join(','))}`:null;
  return <div className={`map ${editing?'selecting':showLocations?'map-with-locations':''}`}>
    <div ref={element} className="map-surface"/>
    {!ready&&!error&&<div className="map-loading">Opening the playing field…</div>}
    {error&&<div className="map-error">{error}</div>}
    {editEnabled&&<button type="button" className="map-edit-toggle" aria-label="Edit search map"
      aria-expanded={editsOpen||!!activeDraft} onClick={()=>{setDraft(null);setEditsOpen(!editsOpen&&!activeDraft)}}>
      <Pencil size={16}/><span>Map edits</span>
    </button>}
    {editEnabled&&editsOpen&&!activeDraft&&<section className="map-edit-panel" aria-label="Map edits">
      <div className="map-edit-heading"><strong>Map edits</strong><button type="button" aria-label="Close map edits" onClick={()=>setEditsOpen(false)}><X size={16}/></button></div>
      <div className="map-edit-buttons">
        {(['exclude','restore'] as const).map(mode=><button type="button" key={mode} disabled={mapEditBusy} onClick={()=>{
          setDraft({id:crypto.randomUUID(),mode,polygon:[]});
          setEditsOpen(false);
        }}>{mode==='exclude'?'Exclude area':'Restore area'}</button>)}
      </div>
      {(mapEdits.length>0||editClues.length>0)&&<ul className="map-edit-history">
        {[...mapEdits].reverse().map(edit=><li key={edit.id}><span>{edit.mode==='restore'?'Restored':'Excluded'}{edit.by?` · ${edit.by}`:''}</span>
          <button type="button" disabled={mapEditBusy} onClick={()=>void onMapEdit?.({undoId:edit.id})}>Undo</button></li>)}
        {[...editClues].reverse().map(question=><li key={question.id}><span>{clueLabel(question)}</span>
          <button type="button" disabled={mapEditBusy} onClick={()=>void onMapEdit?.({questionId:question.id,enabled:!!question.mapDisabled})}>
            {question.mapDisabled?'Apply clue':'Undo clue'}
          </button></li>)}
      </ul>}
    </section>}
    {activeDraft&&<section className="map-edit-panel" aria-label="Draw map edit">
      <div className="map-edit-heading"><strong>{activeDraft.mode==='restore'?'Restore an area':'Exclude an area'}</strong></div>
      <p>Tap the corners of the area on the map. {activeDraft.polygon.length} of 60 points.</p>
      <div className="map-edit-buttons">
        <button type="button" disabled={mapEditBusy||!activeDraft.polygon.length} onClick={()=>setDraft({...activeDraft,id:crypto.randomUUID(),polygon:activeDraft.polygon.slice(0,-1)})}>Undo point</button>
        <button type="button" disabled={mapEditBusy} onClick={()=>setDraft(null)}>Cancel</button>
        <button type="button" className="map-edit-save" disabled={mapEditBusy||activeDraft.polygon.length<3} onClick={async()=>{
          if(await onMapEdit?.(activeDraft))setDraft(null);
        }}>Save area</button>
      </div>
    </section>}
    {returnTarget&&<section className="map-edit-panel map-return-panel" aria-label="Return to your paused position">
      <div className="map-edit-heading"><strong><Route size={16}/>Return to your paused position</strong>
        {guiding&&<button type="button" aria-label="Close return guide" onClick={()=>setReturnOpen(false)}><X size={16}/></button>}
      </div>
      {guiding?<><p>{returnRoute?.ready?'You are within the 100 m return area.':returnRoute?.distanceMeters!=null?
        `${Math.round(returnRoute.distanceMeters)} m from your paused position.`:'Waiting for your current location.'}</p>
        {returnDirections&&<a href={returnDirections} target="_blank" rel="noreferrer"><MapPin size={15}/>Open walking directions</a>}
      </>:<button type="button" onClick={showReturnGuide}>Show return guide</button>}
    </section>}
    {showLocations&&!editing&&!editsOpen&&!returnTarget&&<section className="location-sheet" aria-label="Player locations">
      <button className="location-toggle" type="button" aria-expanded={locationsOpen} aria-controls={`location-list-${id}`}
        onClick={()=>{setSelectedId(null);setLocationsOpen(open=>!open)}}>
        <Users size={16}/><strong>Player locations</strong>
        <span className="location-count">{located.length} on map</span>
        <ChevronUp size={16} className={locationsOpen?'location-chevron open':'location-chevron'}/>
      </button>
      <div className="location-list" id={`location-list-${id}`} hidden={!locationsOpen}>
        {ordered.length===0&&<p>No visible locations have synced yet.</p>}
        {ordered.map(player=>{
          const {pos}=player;
          const stale=!mapPaused&&now-pos.at>=LOCATION_STALE_MS;
          return <article key={player.id} className={`location-row${selectedId===player.id?' selected':''}`}>
            <span aria-hidden="true" className={`location-avatar${player.team==='hider'?' hider':''}`}>{player.name.slice(0,1).toUpperCase()}</span>
            <div className="location-details">
              <strong>{player.name}{player.id===meId?' (you)':''}</strong>
              <span className="location-team">{player.team==='unassigned'?'Awaiting team':player.team}{player.caught?' · Caught':player.online?' · Online':' · Offline'}</span>
              <small className={stale?'location-stale-text':''}>{mapPaused?'Paused location':`${stale?'Last known':'Updated'} · ${locationAge(pos.at,now)}`}</small>
              <small>Synced {new Date(pos.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit',timeZone})} · ±{Math.round(pos.accuracy)} m</small>
            </div>
            <button type="button" className="location-center" aria-label={`Center map on ${player.name}`} title={`Center map on ${player.name}`}
              disabled={!ready} onClick={()=>map.current?.setView(coords(pos),Math.max(15,map.current.getZoom()))}><LocateFixed size={16}/></button>
          </article>;
        })}
      </div>
    </section>}
  </div>;
}
