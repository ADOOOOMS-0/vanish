export const FIELDS = {
  downtown: { name: 'Downtown & Stanley Park', polygon: [[49.316,-123.151],[49.301,-123.117],[49.287,-123.099],[49.272,-123.103],[49.269,-123.132],[49.283,-123.149],[49.297,-123.158],[49.308,-123.162]] },
  vancouver: { name: 'Vancouver', polygon: [[49.316,-123.151],[49.301,-123.117],[49.293,-123.066],[49.294,-123.023],[49.207,-123.023],[49.201,-123.112],[49.215,-123.205],[49.244,-123.224],[49.278,-123.217],[49.277,-123.151],[49.298,-123.158],[49.308,-123.162]] },
  metro: { name: 'Greater Vancouver', polygon: [[49.375,-123.285],[49.374,-122.906],[49.187,-122.904],[49.140,-123.205],[49.250,-123.300]] },
};
export {DECK} from './cards.mjs';
import {DECK,totalTime,CARD_TYPES,CARD_BY_ID,enabledCardTypes} from './cards.mjs';
import {pauseAction,pauseLocation,pauseView} from './pause.mjs';
import {mapEditAction} from './map-geometry.mjs';
import {actionNotice,notify} from './notifications.mjs';
import {initCards,tickCards,cardAct,askBlocked,questionAsked,questionAnswered} from './card-engine.mjs';
import {geoDistance,getQuestionRules,normalizeQuestionRules,questionAction,hideQuestionLocations} from './questions.mjs';
export const distance=geoDistance;
export const huntElapsed=(game, now=Date.now()) => game.hideEndsAt == null ? 0 :
  Math.max(0, (game.endAt ?? game.pause?.startedAt ?? now) - game.hideEndsAt);
export function inPolygon(pos, polygon) {
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [yi,xi]=polygon[i], [yj,xj]=polygon[j];
    if(((yi>pos.lat)!==(yj>pos.lat))&&(pos.lng<(xj-xi)*(pos.lat-yi)/(yj-yi)+xi)) inside=!inside;
  }
  return inside;
}
const need=(ok,message)=>{if(!ok)throw new Error(message)};
const uid=()=>crypto.randomUUID();
export const LOCATION_STALE_MS=30000;
export const QUESTION_GPS_ACCURACY=250;
export const CATCH_GPS_ACCURACY=100;
const fresh=(p,now,accuracy=50)=>p?.pos&&now-p.pos.at<LOCATION_STALE_MS&&p.pos.accuracy<=accuracy;
export function settings(input={}) {
  const field=input.field || 'vancouver';
  const polygon=field==='custom'? input.polygon : FIELDS[field]?.polygon;
  need(Array.isArray(polygon)&&polygon.length>=3&&polygon.length<=60,'Choose a field with 3–60 boundary points.');
  need(polygon.every(p=>Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=49.0&&p[0]<=49.6&&p[1]>=-123.6&&p[1]<=-122.5),'Keep the field in the Vancouver region.');
  const hideMinutes=Number(input.hideMinutes??30), wanderMeters=Number(input.wanderMeters??200),gpsAccuracy=Number(input.gpsAccuracy??50);
  need(Number.isFinite(gpsAccuracy)&&gpsAccuracy>=5&&gpsAccuracy<=5000,'Starting GPS accuracy must be 5–5,000 metres.');
  need(Number.isFinite(hideMinutes)&&hideMinutes>=0&&hideMinutes<=180,'Hiding time must be 0–180 minutes.');
  need(Number.isFinite(wanderMeters)&&wanderMeters>=0&&wanderMeters<=5000,'Wander radius must be 0–5,000 metres.');
  const deck=Array.isArray(input.deck)?input.deck:['time','curse','wild'];
  need(deck.length<=3&&deck.every(x=>DECK.some(c=>c.id===x)),'Choose available card types.');
  const cardTypes=enabledCardTypes(Array.isArray(input.cardTypes)?[...new Set(input.cardTypes)]:undefined);
  need(cardTypes.every(id=>Object.hasOwn(CARD_BY_ID,id)),'Choose available action cards.');
  const cardQuantities={};
  for(const [id,count] of Object.entries(input.cardQuantities||{})){
    need(Object.hasOwn(CARD_BY_ID,id)&&Number.isInteger(count)&&count>=0&&count<=30,'Use whole card quantities from 0 to 30.');
    cardQuantities[id]=count;
  }
  need(CARD_TYPES.reduce((sum,c)=>sum+(cardTypes.includes(c.id)&&deck.includes(c.category)?cardQuantities[c.id]??c.count:0),0)<=300,'Use up to 300 cards in one deck.');
  const questionRules=normalizeQuestionRules(input.questionRules,input.radiusEnabled);
  return {field,fieldName:field==='custom'?'Custom playing field':FIELDS[field].name,polygon,hideMinutes,wanderMeters,gpsAccuracy,radiusEnabled:questionRules.radius.enabled,questionRules,deck:[...new Set(deck)],cardTypes,cardQuantities,photoUploads:input.photoUploads!==false};
}
export function newGame(code, token, name, now=Date.now()) {
  const id=uid();
  return {code,hostId:id,createdAt:now,phase:'lobby',round:1,settings:settings(),players:[{id,token,name:cleanName(name)||'Player 1',team:'hunter',joinedAt:now,lastSeen:now}],questions:[],cards:[],draws:[],events:[],hostLog:[],scores:[],startAt:null,hideEndsAt:null,endAt:null};
}
export function cleanName(name){return typeof name==='string'? name.trim().slice(0,24):'';}
function log(g,type,text,now){g.hostLog.push({id:uid(),type,text,at:now});g.hostLog=g.hostLog.slice(-500);}
export function tick(g,now=Date.now()) {
  if(g.pause)return;
  tickCards(g,now);
  if(g.phase==='hiding'&&now>=g.hideEndsAt){
    g.phase='seeking';
    for(const p of g.players.filter(p=>p.team==='hider')){
      p.anchor=p.pos?{...p.pos}:null;
      if(!fresh(p,g.hideEndsAt))log(g,'gps',`${p.name}'s zone anchor used their last location. GPS was stale or imprecise at hiding end.`,now);
    }
    log(g,'phase',g.settings.hideMinutes===0?'The hunt started with no head start.':'Hiding time ended. The hunt began.',g.hideEndsAt);
  }
  if(g.phase!=='seeking'||(g.move&&!g.move.done))return;
  const hunters=g.players.filter(p=>p.team==='hunter');
  for(const hunter of hunters){
    if(!hunter.onTransit||!fresh(hunter,now,100))continue;
    if(inPolygon(hunter.pos,g.settings.polygon))hunter.transitWasInside=true;
    else if(hunter.transitWasInside)hunter.transitLeftField=true;
  }
  for(const p of g.players.filter(p=>p.team==='hider'&&!p.caught)){
    const inside=!!p.anchor&&hunters.some(h=>fresh(h,now,100)&&distance(h.pos,p.anchor)<=(p.wanderMeters??g.settings.wanderMeters));
    if(inside&&!p.hunterInsideRadius){
      p.radiusEntered=true;
      notify(g,['hider'],'Hunter in a hiding radius',`A hunter entered ${p.name}’s hiding radius. MOVE is now unavailable.`,now,'field');
    }
    p.hunterInsideRadius=inside;
    if(!fresh(p,now))continue;
    if(!p.anchor){p.anchor={...p.pos};log(g,'gps',`${p.name}'s zone was anchored late because their location was unavailable.`,now);}
    const outside=distance(p.pos,p.anchor)>(p.wanderMeters??g.settings.wanderMeters)+Math.max(10,p.pos.accuracy);
    if(outside&&!p.outside){
      const e={id:uid(),at:now,text:`${p.name} left their wandering zone.`};
      g.events.push(e);log(g,'boundary',e.text,now);
    }
    p.outside=outside;
    if(!p.frozenAt&&hunters.some(h=>fresh(h,now)&&distance(h.pos,p.pos)<=500)){
      p.frozenAt=now;p.freezePoint={...p.pos};
      log(g,'freeze',`${p.name} was frozen.`,now);
    }
    const freezeOutside=p.frozenAt&&distance(p.pos,p.freezePoint)>Math.max(20,p.pos.accuracy);
    if(freezeOutside&&!p.freezeOutside){log(g,'freeze-movement',`${p.name} moved after being frozen.`,now);}
    p.freezeOutside=freezeOutside;
    const fieldOutside=!inPolygon(p.pos,g.settings.polygon);
    if(fieldOutside&&!p.fieldOutside){const e={id:uid(),at:now,text:`${p.name} left the starting playing field.`};g.events.push(e);log(g,'field',e.text,now);}
    p.fieldOutside=fieldOutside;
  }
}
const playingTeam = team => team === 'hunter' || team === 'hider';

function updateLiveRoles(g, changes, now) {
  const roles = g.players.map(player => ({player, team:changes.get(player.id) ?? player.team}));
  need(roles.some(({team})=>team==='hunter') &&
    roles.some(({player,team})=>team==='hider'&&(player.team!=='hider'||!player.caught)),
    'Keep at least one hunter and one uncaught hider. Use Swap teams to exchange the last player on a team.');

  for (const {player,team} of roles) {
    if (!changes.has(player.id) || player.team === team) continue;
    const previous=player.team;
    const pausedNewcomer=g.pause&&player.pausedJoin&&previous==='unassigned';
    if(pausedNewcomer&&playingTeam(team)){
      need(fresh(player,now,g.settings.gpsAccuracy),'The new player needs fresh GPS that meets the starting accuracy setting.');
      need(inPolygon(player.pos,g.settings.polygon),'The new player must be inside the playing field.');
    }
    player.team=team;
    player.spectatorRequested=false;
    delete player.pausedJoin;
    // Role-specific state must never follow a player onto their new team.
    for(const key of ['anchor','frozenAt','freezePoint','caught','outside','freezeOutside','fieldOutside','wanderMeters','onTransit','transitLine','transitWasInside','transitLeftField','busLines','radiusEntered','hunterInsideRadius'])delete player[key];
    if(g.thermometers)delete g.thermometers[player.id];
    if(g.pause&&!playingTeam(team)){
      delete g.pause.targets[player.id];
      delete g.pause.fixes[player.id];
    }else if(g.pause&&pausedNewcomer&&playingTeam(team)){
      g.pause.targets[player.id]={lat:player.pos.lat,lng:player.pos.lng};
      g.pause.fixes[player.id]=player.pos;
    }
    if(!playingTeam(previous)||!playingTeam(team)) {
      if(!pausedNewcomer)delete player.pos;
    }
    if(team==='hider'&&g.phase==='seeking'&&(!g.move||g.move.done)&&fresh(player,now,g.settings.gpsAccuracy)){
      player.anchor={...player.pos};
    }
    log(g,'role',`${player.name} changed from ${previous} to ${team}.`,now);
  }

  const hider = g.players.find(player=>player.team==='hider'&&!player.caught);
  const eligible = id => g.players.some(player=>player.id===id&&player.team==='hider'&&!player.caught);
  for(const draw of g.draws)if(draw.chosen===null&&!eligible(draw.playerId))draw.playerId=hider.id;
  for(const task of g.obligations)if(!task.done&&!eligible(task.playerId))task.playerId=hider.id;
  if(g.cast&&!eligible(g.cast.playerId)) {
    if(g.cast.phase==='cost')g.cast.playerId=hider.id;
    // A submitted proof still belongs to its original uploader and can be reviewed.
  }
}

export function act(g,token,action,data={},now=Date.now()) {
  if(action==='poll'||action==='location')return applyAction(g,token,action,data,now);
  const previousPlayer=g.players.find(p=>p.token===token);
  if(action==='ackNotices'){
    need(previousPlayer,'Player session not found.');
    need(Number.isInteger(data.through)&&data.through>=0,'Invalid alert acknowledgment.');
    previousPlayer.noticeRead=Math.max(previousPlayer.noticeRead||0,Math.min(data.through,g.noticeSequence||0));
    return;
  }
  const before={
    card:g.cards?.find(c=>c.instanceId===(action==='beginCast'?data.cardId:g.cast?.cardInstanceId)),
    effect:g.effects?.find(e=>e.id===data.effectId),
    effectIds:(g.effects||[]).map(e=>e.id),
    over:g.cards?.length>(g.handLimit??5),
  };
  const result=applyAction(g,token,action,data,now);
  const player=g.players.find(p=>p.token===token);
  if(action==='start')g.notices=(g.notices||[]).filter(n=>n.kind==='locationSharing');
  if(action==='nextRound')g.notices=[];
  if(player)actionNotice(g,player,action,data,before,now);
  if(!before.over&&g.cards?.length>(g.handLimit??5))
    notify(g,['hider'],'Hand limit exceeded',`Your shared hand has ${g.cards.length} cards and ${g.handLimit??5} slots. Use or discard cards before keeping another reward.`,now);
  return result;
}
function applyAction(g,token,action,data={},now=Date.now()) {
  const bans=g.bans||[];
  if(bans.some(b=>b.token===token&&(b.until===null||b.until>now)))throw new Error('This session is banned from the room.');
  if(action==='join'){
    const old=g.players.find(p=>p.token===token);if(old)return old.id;
    const spectator=data.spectator===true;
    need(g.phase==='lobby'||!!g.pause||spectator,'Join as a spectator or wait for the host to pause the game.');need(g.players.length<20,'This room is full (20 people).');
    const id=uid();g.players.push({id,token,name:cleanName(data.name)||`Player ${g.players.length+1}`,team:'unassigned',spectatorRequested:spectator,pausedJoin:!!g.pause&&!spectator,joinedAt:now,lastSeen:now});return id;
  }
  const p=g.players.find(p=>p.token===token);need(p,'Your player session was not found. Rejoin the room.');
  p.lastSeen=now;tick(g,now);
  const host=p.id===g.hostId;
  if(action==='poll')return;
  if(pauseAction(g,p,action,now,{distance,log}))return;
  if(action==='transferHost'){
    need(host,'Only the host can transfer ownership.');
    const target=g.players.find(x=>x.id===data.playerId);
    need(target&&target.id!==p.id&&['hunter','hider'].includes(target.team)&&!target.spectatorRequested,'Choose another active player as host.');
    g.hostId=target.id;
    log(g,'host',`${p.name} transferred ownership to ${target.name}.`,now);
    notify(g,['hunter','hider','spectator','unassigned'],'Host changed',`${target.name} is now hosting.`,now,'field',{excludeId:p.id});
    return;
  }
  if(action==='unban'){
    need(host,'Only the host can lift bans.');
    g.bans=bans.filter(b=>b.id!==data.playerId);
    return;
  }
  if(action==='ban'){
    need(host,'Only the host can ban players.');
    const target=g.players.find(x=>x.id===data.playerId);
    need(target&&target.id!==p.id,'Choose another player to ban.');
    const minutes=data.minutes;
    need(minutes===null||(Number.isInteger(minutes)&&minutes>=1&&minutes<=10080),'Use 1–10,080 minutes or a permanent room ban.');
    g.bans=[...bans.filter(b=>b.until===null||b.until>now),{id:target.id,token:target.token,name:target.name,until:minutes===null?null:now+minutes*60000}];
    g.players=g.players.filter(x=>x.id!==target.id);
    const remaining=g.players.filter(x=>x.team==='hider'&&!x.caught);
    if(g.cast?.playerId===target.id&&g.cast.phase==='cost')g.cast=null;
    for(const task of [...g.draws,...g.obligations]){
      if(task.playerId!==target.id)continue;
      if(remaining.length)task.playerId=remaining[0].id;
      else if(task.options && task.chosen===null){g.discard.push(...task.options);task.chosen=[];}
      else if(!task.options)task.done=true;
    }
    if(g.thermometers)delete g.thermometers[target.id];
    log(g,'ban',`${target.name} was banned ${minutes===null?'for the life of this room':`for ${minutes} min`}.`,now);
    if(['hiding','seeking'].includes(g.phase)&&(!remaining.length||!g.players.some(x=>x.team==='hunter'))){
      g.phase='cancelled';g.endAt=g.pause?.startedAt??now;delete g.pause;
      log(g,'cancel','The round ended without a score after a ban left no hunters or no uncaught hiders.',now);
      notify(g,['hunter','hider','spectator'],'Round cancelled','A team no longer has players who can continue.',now,'field');
    }
    return;
  }
  if(action==='hiderBusLines'){
    need(p.team==='hider'&&g.phase==='seeking'&&p.anchor,'Set your nearest stop routes after your hiding radius is anchored.');
    const lines=data.lines;
    need(Array.isArray(lines)&&lines.length<=2&&lines.every(line=>typeof line==='string'&&/^[A-Z0-9][A-Z0-9 -]{0,23}$/.test(line)),'Enter up to two routes.');
    p.busLines=[...new Set(lines)];
    return;
  }
  if(action==='safetyMap'){
    need(playingTeam(p.team)&&['hiding','seeking'].includes(g.phase),'Only players in an active round can use the safety map.');
    for(const effect of g.effects)if(effect.typeId==='tourist')effect.done=true;
    if(!g.shareLocations){
      g.shareLocations=true;
      log(g,'locations',`${p.name} shared all player locations for safety.`,now);
      notify(g,['hunter','hider','spectator'],'Safety map enabled',`${p.name} shared all player locations for safety.`,now,'field');
    }
    return;
  }
  if(action==='shareLocations'){
    need(host,'Only the host can change location sharing.');
    need(['lobby','hiding','seeking'].includes(g.phase),'Location sharing is available before or during a round.');
    need(typeof data.enabled==='boolean','Choose whether to share everyone’s location.');
    if(data.enabled===!!g.shareLocations)return;
    g.shareLocations=data.enabled;
    if(data.enabled)for(const effect of g.effects)if(effect.typeId==='tourist')effect.done=true;
    const title=data.enabled?'All player locations shared':'Hider locations private again';
    const message=data.enabled
      ? `${p.name} turned on location sharing. Everyone on a playing team can see all player pins.`
      : `${p.name} turned off location sharing. Hider pins are hidden from hunters.`;
    log(g,'locations',message,now);
    notify(g,['hunter','hider','spectator','unassigned'],title,message,now,'field',{excludeId:p.id,kind:'locationSharing'});
    return;
  }
  if(action==='cancelGame'){
    need(host,'Only the host can cancel the game.');
    need(['lobby','hiding','seeking'].includes(g.phase),'This round has already ended.');
    need(data.confirmed===true,'Confirm the cancellation.');
    g.phase='cancelled';
    g.endAt=g.pause?.startedAt??now;
    delete g.pause;
    g.cast=null;
    for(const effect of g.effects)effect.done=true;
    for(const obligation of g.obligations)obligation.done=true;
    if(g.move)g.move.done=true;
    log(g,'cancel',`${p.name} cancelled the round. No score was recorded.`,now);
    return;
  }
  if(action==='rename'){need(cleanName(data.name),'Enter a player name.');p.name=cleanName(data.name);return;}
  if(action==='location'){
    const {lat,lng,accuracy}=data;
    need(Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180&&Number.isFinite(accuracy)&&accuracy>=0&&accuracy<=100000,'Invalid location.');
    if(g.pause){
      if(p.pausedJoin&&p.team==='unassigned')p.pos={lat,lng,accuracy,at:now};
      else pauseLocation(g,p,{lat,lng,accuracy,at:now},{distance,log});
      return;
    }
    if(!['finished','cancelled'].includes(g.phase)&&p.team!=='spectator'&&!p.spectatorRequested&&now>=(p.pos?.at??-Infinity))p.pos={lat,lng,accuracy,at:now};
    tick(g,now);return;
  }
  if(action==='settings'){need(host&&g.phase==='lobby','Only the host can change settings before a round.');g.settings=settings(data);return;}
  if(action==='questionSettings'){
    need(host&&['lobby','hiding','seeking'].includes(g.phase),'Only the host can change question settings for an active round.');
    const current=getQuestionRules(g);
    const update=Object.fromEntries(Object.entries(current).map(([type,rule])=>[type,{...rule,...data.questionRules?.[type]}]));
    g.settings.questionRules=normalizeQuestionRules(update);
    g.settings.radiusEnabled=g.settings.questionRules.radius.enabled;
    return;
  }
  if(action==='team'||action==='swapTeams'){
    need(host,'Only the host can assign roles.');
    const target=g.players.find(x=>x.id===data.playerId);need(target,'Player not found.');
    const live=['hiding','seeking'].includes(g.phase);
    if(action==='swapTeams'){
      const other=g.players.find(x=>x.id===data.otherId);
      need(live&&other&&playingTeam(target.team)&&playingTeam(other.team)&&target.team!==other.team,
        'Choose two active players on opposing teams.');
      updateLiveRoles(g,new Map([[target.id,other.team],[other.id,target.team]]),now);
      return;
    }
    need(target.id!==g.hostId||playingTeam(data.team),'The host must stay on a playing team.');
    need(['hider','hunter','unassigned','spectator'].includes(data.team),'Choose a role.');
    if(live){
      need(data.team!=='unassigned','Choose Hunter, Hider or Spectator during a round.');
      if(target.spectatorRequested){
        need(data.team==='spectator','Approve the spectator first.');
      }
      if(target.team===data.team&&!target.spectatorRequested)return;
      updateLiveRoles(g,new Map([[target.id,data.team]]),now);
      return;
    }
    need(g.phase==='lobby'||(target.spectatorRequested&&data.team==='spectator'),'Set up the next round before changing teams.');
    target.team=data.team;target.spectatorRequested=false;delete target.pausedJoin;return;
  }
  if(action==='remove'){
    need(host,'Only the host can remove players.');const removing=g.players.find(p=>p.id===data.playerId);need(g.phase==='lobby'||removing?.spectatorRequested||removing?.team==='spectator','Active players cannot be removed during a round.');need(data.playerId!==g.hostId,'The host must stay in the room.');g.players=g.players.filter(x=>x.id!==data.playerId);return;
  }
  if(action==='start'){
    need(host&&g.phase==='lobby','Only the host can start a lobby.');
    const players=g.players.filter(p=>p.team!=='spectator'&&!p.spectatorRequested);
    need(players.some(x=>x.team==='hunter')&&players.some(x=>x.team==='hider')&&players.every(x=>['hunter','hider'].includes(x.team)),'Assign every joined player to a team, with at least one hunter and one hider.');
    need(players.every(x=>fresh(x,now,g.settings.gpsAccuracy??50)),`Every active player needs GPS from the last 30 seconds, accurate to ${g.settings.gpsAccuracy??50} m or better.`);
    need(players.every(x=>inPolygon(x.pos,g.settings.polygon)),'All players must be inside the starting field.');
    initCards(g,true);g.phase='hiding';g.startAt=now;g.hideEndsAt=now+g.settings.hideMinutes*60000;
    g.roundStart={lat:p.pos.lat,lng:p.pos.lng};
    log(g,'start',`Round ${g.round} started.`,now);
    if(g.settings.hideMinutes===0)tick(g,now);
    return;
  }
  need(['hunter','hider'].includes(p.team)&&!p.spectatorRequested,'Spectators and unassigned players have read-only access.');
  need(!g.pause,'The round is paused. Return to your marked location to resume play.');
  if(mapEditAction(g,p,action,data,now))return;
  if(cardAct(g,p,action,data,now,{distance,fresh,log,inField:pos=>inPolygon(pos,g.settings.polygon)})){
    if(action==='endMove')tick(g,now);
    return;
  }
  if(questionAction(g,p,action,data,now,{fresh,gpsAccuracy:QUESTION_GPS_ACCURACY,askBlocked,questionAsked,questionAnswered,log}))return;
  if(action==='reveal'||action==='pick'){
    need(p.team==='hider'&&g.phase==='seeking','Only hiders can draw during the hunt.');const d=g.draws.find(d=>d.id===data.id);need(d&&d.playerId===p.id&&d.chosen===null,'This draw belongs to the selected hider or is already complete.');
    if(action==='reveal'){need(d.revealed<d.options.length,'All cards have been revealed.');d.revealed++;return;}
    need(g.cards.length<=g.handLimit,'Use or discard cards to resolve the hand limit before keeping another reward.');
    need(d.revealed===d.options.length,'Reveal all cards first.');
    const pickCount=d.pickCount??1;
    const picks=data.indices??[data.index];
    need(Array.isArray(picks)&&picks.length===pickCount&&new Set(picks).size===pickCount
      &&picks.every(i=>Number.isInteger(i)&&i>=0&&i<d.options.length),`Choose exactly ${pickCount} of the offered cards.`);
    d.chosen=pickCount===1?picks[0]:picks;
    g.discard.push(...d.options.filter((c,i)=>!picks.includes(i)));
    g.cards.push(...picks.map(i=>({...d.options[i],drawId:d.id,pickedBy:p.name,at:now})));
    return;
  }
  if(action==='caught'){
    need(!g.move||g.move.done,'Seekers are frozen during MOVE.');need(p.team==='hunter'&&g.phase==='seeking','Hunters can confirm a catch during the hunt.');need(data.confirmed===true,'Confirm the catch.');need(fresh(p,now,CATCH_GPS_ACCURACY),`A fresh, accurate GPS fix within ${CATCH_GPS_ACCURACY} m uncertainty is needed to confirm a catch.`);
    const eligible=g.players.filter(x=>x.team==='hider'&&!x.caught);
    const target=data.playerId?eligible.find(x=>x.id===data.playerId):eligible.length===1?eligible[0]:null;
    need(target,'Choose an uncaught hider.');
    need(fresh(target,now,CATCH_GPS_ACCURACY),'The chosen hider needs fresh GPS to record the catch distance.');
    const metres=Math.round(distance(p.pos,target.pos));
    target.caught=now;
    log(g,'caught',`${p.name} caught ${target.name} from approximately ${metres.toLocaleString('en-CA')} m away.`,now);
    if(g.players.filter(x=>x.team==='hider').every(x=>x.caught)){
      g.phase='finished';g.endAt=now;g.scores.push({id:uid(),round:g.round,hiders:g.players.filter(x=>x.team==='hider').map(x=>x.name),hunters:g.players.filter(x=>x.team==='hunter').map(x=>x.name),duration:totalTime(g,huntElapsed(g,now)),rawDuration:huntElapsed(g,now),flatBonus:g.flatBonus,percentBonuses:g.percentBonuses,seekDuration:huntElapsed(g,now),field:g.settings.fieldName,at:now});
    }return;
  }
  if(action==='nextRound'){
    need(host&&['finished','cancelled'].includes(g.phase),'Only the host can set up the next round after the current round ends.');
    if(g.phase==='cancelled')for(const player of g.players)delete player.pos;
    g.phase='lobby';g.round++;g.startAt=null;g.hideEndsAt=null;g.endAt=null;g.questions=[];g.draws=[];g.cards=[];g.events=[];g.hostLog=[];initCards(g,true);
    g.thermometers={};g.roundStart=null;g.mapEdits=[];delete g.pause;delete g.shareLocations;
    g.players.forEach(x=>{for(const k of ['anchor','frozenAt','freezePoint','caught','outside','freezeOutside','fieldOutside','wanderMeters','onTransit','transitLine','transitWasInside','transitLeftField','busLines','radiusEntered','hunterInsideRadius'])delete x[k]});return;
  }
  throw new Error('Unknown game action.');
}
export function view(g,token,now=Date.now()) {
  const me=g.players.find(p=>p.token===token);need(me,'Player session not found.');initCards(g);
  const hider=me.team==='hider',spectator=me.team==='spectator',privateAccess=hider||spectator,host=me.id===g.hostId;
  const playNow=g.pause?.startedAt??now;
  const mapLockedUntil=me.team==='hunter'&&!g.shareLocations?Math.max(0,...g.effects.filter(e=>e.typeId==='tourist'&&!e.done&&e.until>playNow).map(e=>e.until)):0;
  const notices=(g.notices||[]).filter(n=>n.core&&n.seq>(me.noticeRead||0)&&(me.id!==n.excludeId||hider&&n.teams.includes('hider'))&&(spectator||n.teams.includes(me.team)&&(hider||!n.onlyId||n.onlyId===me.id)));
  const projectedSettings={...g.settings,cardTypes:enabledCardTypes(g.settings.cardTypes),questionRules:getQuestionRules(g)};
  const finalScore=g.phase==='finished'?g.scores.findLast(score=>score.round===g.round):null;
  return {notices,shareLocations:!!g.shareLocations,pause:pauseView(g,me,now,distance),mapEdits:mapLockedUntil?[]:g.mapEdits||[],code:g.code,phase:g.phase,round:g.round,hostId:g.hostId,meId:me.id,serverNow:now,startAt:g.startAt,hideEndsAt:g.hideEndsAt,endAt:g.endAt,settings:mapLockedUntil?{...projectedSettings,polygon:[]}:projectedSettings,scores:g.scores,
    players:g.players.map(p=>{
      const visible=!mapLockedUntil&&(spectator||p.team==='hunter'||p.id===me.id||(hider&&p.team==='hider')||(g.shareLocations&&me.team==='hunter'&&!me.spectatorRequested&&p.team==='hider'));
      return {id:p.id,name:p.name,team:p.team,spectatorRequested:!!p.spectatorRequested,pausedJoin:!!p.pausedJoin,online:now-p.lastSeen<20000,gpsReady:!!fresh(p,playNow,g.phase==='lobby'?(g.settings.gpsAccuracy??50):50),caught:!!p.caught,onTransit:!!p.onTransit,...(p.id===me.id?{transitLine:p.transitLine,transitLeftField:!!p.transitLeftField}:{}),...(visible?{pos:p.pos}:{}),...(privateAccess&&p.team==='hider'?{anchor:p.anchor,wanderMeters:p.wanderMeters??g.settings.wanderMeters,frozenAt:p.frozenAt,outside:p.outside,busLines:p.busLines,radiusEntered:!!p.radiusEntered}:{})};
    }),
    questions:mapLockedUntil?g.questions.map(hideQuestionLocations):g.questions.map(q=>{
      if(q.optionId==='bus-line'&&q.geo&&(q.answer!=null||q.vetoed||q.retired))return {...q,geo:{...q.geo,features:[]}};
      if(q.type!=='tentacles'||!q.geo)return q;
      const {featureIds,reportedFeature,...geo}=q.geo;
      return {...q,geo};
    }),
    thermometerDraft:!mapLockedUntil&&me.team==='hunter'?g.thermometers?.[me.id]??null:null,
    events:!hider?g.events.slice(-50):[],effects:g.effects,dice:g.dice.filter(d=>spectator||d.team===me.team||d.team==='hunter').slice(-30),freeQuestions:g.freeQuestions,move:mapLockedUntil&&g.move?{...g.move,oldAnchors:[]}:g.move,mapLockedUntil,
    adjustedTime:finalScore?.duration??totalTime(g,huntElapsed(g,now)),flatBonus:g.flatBonus,percentBonuses:g.percentBonuses,questionBlock:me.team==='hunter'?(g.pause?'The round is paused.':askBlocked(g,playNow)):null,
    ...(privateAccess?{handLimit:g.handLimit,cards:g.cards,discard:g.discard,pileCount:g.pile.length,cast:g.cast,obligations:g.obligations,draws:g.draws.map(d=>({...d,options:d.options.map((c,i)=>spectator||i<d.revealed?c:{instanceId:c.instanceId})}))}:{}),
    ...(me.team==='hunter'&&g.cast?.phase==='review'?{costReview:{id:g.cast.id,word:g.cast.input.word,media:g.cast.input.media,externalProof:g.cast.input.externalProof,puzzle:g.cast.input.dailyAlreadySolved?'First unlimited Wordle':'Daily Wordle'}}:{}),
    ...(host?{bans:(g.bans||[]).filter(b=>b.until===null||b.until>now).map(({id,name,until})=>({id,name,until}))}:{}),
    ...(spectator||(host&&(['finished','cancelled'].includes(g.phase)||g.hostLog.some(e=>e.type==='caught')))?{hostLog:host&&['hiding','seeking','lobby'].includes(g.phase)&&!spectator?g.hostLog.filter(e=>e.type==='caught'):g.hostLog}:{}),
  };
}
