import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,act,view,distance,inPolygon,FIELDS,QUESTION_GPS_ACCURACY,CATCH_GPS_ACCURACY} from '../lib/game.mjs';
const t=1_800_000_000_000;
function lobby(){
  const g=newGame('ABC234','host-token','Host',t);
  act(g,'hunter-token','join',{name:'Hunter'},t);
  act(g,'hider-a-token','join',{name:'Hider A'},t);
  act(g,'hider-b-token','join',{name:'Hider B'},t);
  ['hunter','hider','hider'].forEach((team,i)=>act(g,'host-token','team',{playerId:g.players[i+1].id,team},t));
  act(g,'host-token','settings',{hideMinutes:1,wanderMeters:100},t);
  g.players.forEach((p,i)=>act(g,p.token,'location',{lat:49.26,lng:i<2?-123.15:-123.12,accuracy:5},t));
  return g;
}
function seeking(){const g=lobby();act(g,'host-token','start',{},t);g.players.forEach(p=>act(g,p.token,'location',{...p.pos},t+59000));act(g,'host-token','poll',{},t+60000);return g;}
test('rooms allow larger teams up to twenty people and still start with fresh GPS',()=>{
  const g=lobby();
  for(let i=4;i<20;i++){
    const token='extra-'+i;
    const id=act(g,token,'join',{name:'Player '+i},t);
    act(g,'host-token','team',{playerId:id,team:i%2?'hider':'hunter'},t);
    act(g,token,'location',{lat:49.26,lng:-123.12,accuracy:5},t);
  }
  assert.equal(g.players.length,20);
  assert.throws(()=>act(g,'too-many','join',{},t),/20 people/);
  act(g,'host-token','start',{},t);
  assert.equal(g.phase,'hiding');
  assert.ok(g.players.filter(p=>p.team==='hider').length>2);
});
test('only the host can cancel any open phase, with confirmation and no added score',()=>{
  for(const phase of ['lobby','hiding','seeking']){
    const game=phase==='seeking'?seeking():lobby();
    if(phase==='hiding')act(game,'host-token','start',{},t);
    const now=phase==='seeking'?t+61000:t+1000;
    game.scores.push({round:0,duration:120000});
    assert.throws(()=>act(game,'hunter-token','cancelGame',{confirmed:true},now),/Only the host/);
    assert.throws(()=>act(game,'host-token','cancelGame',{},now),/Confirm/);
    assert.equal(game.phase,phase);
    act(game,'host-token','cancelGame',{confirmed:true},now);
    const snapshot=view(game,'hider-a-token',now+100000);
    assert.equal(snapshot.phase,'cancelled');
    assert.equal(snapshot.endAt,now);
    assert.equal(snapshot.scores.length,1);
    const position=game.players[0].pos;
    act(game,'host-token','location',{lat:49.28,lng:-123.14,accuracy:5},now+1000);
    assert.deepEqual(game.players[0].pos,position);
    assert.throws(()=>act(game,'host-token','start',{},now+1000),/start a lobby/);
    assert.equal(view(game,'host-token',now).hostLog.at(-1).type,'cancel');
    act(game,'host-token','nextRound',{},now+1000);
    assert.equal(game.phase,'lobby');
    assert.equal(game.scores.length,1);
    assert.ok(game.players.every(player=>!player.pos));
  }
});
test('host can play as a hider and only the host can assign roles',()=>{
  const g=lobby();
  assert.throws(()=>act(g,'host-token','team',{playerId:g.hostId,team:'spectator'},t),/playing team/);
  act(g,'host-token','team',{playerId:g.hostId,team:'hider'},t);
  assert.equal(view(g,'host-token',t).players[0].team,'hider');
  assert.throws(()=>act(g,'hunter-token','settings',{},t),/Only the host/);
  assert.throws(()=>act(g,'hider-a-token','team',{playerId:g.players[1].id,team:'hider'},t),/Only the host/);
  act(g,'host-token','start',{},t);
  assert.equal(g.phase,'hiding');
  assert.equal(view(g,'hunter-token',t).players[0].pos,undefined);
});
test('round pause freezes the timer and public positions until all players return',()=>{
  const game=lobby();
  act(game,'host-token','team',{playerId:game.hostId,team:'hider'},t);
  act(game,'host-token','start',{},t);
  const pauseAt=t+10000;
  const resumeAt=t+70000;
  const targets=game.players.map(player=>({...player.pos}));
  assert.throws(()=>act(game,'hunter-token','pause',{},pauseAt),/Only the host/);
  act(game,'host-token','pause',{},pauseAt);
  act(game,'hunter-token','location',{...targets[1],lat:49.27},pauseAt+1000);
  act(game,'host-token','poll',{},resumeAt);
  const paused=view(game,'hunter-token',resumeAt);
  assert.equal(paused.phase,'hiding');
  assert.equal(paused.adjustedTime,0);
  assert.deepEqual(paused.players[1].pos,targets[1]);
  assert.equal(paused.players[0].pos,undefined);
  assert.equal(paused.pause.returnPosition,undefined);

  act(game,'host-token','resume',{},resumeAt);
  assert.equal(view(game,'hunter-token',resumeAt).pause.returning,true);
  act(game,'hunter-token','location',{...targets[1],lat:49.27},resumeAt+1000);
  for(const index of [0,2,3])act(game,game.players[index].token,'location',targets[index],resumeAt+1000);
  const returning=view(game,'hunter-token',resumeAt+1000);
  assert.equal(returning.pause.readyCount,3);
  assert.equal(returning.pause.ready,false);
  assert.equal(returning.pause.returnPosition.lat,49.27);
  assert.deepEqual(returning.players[1].pos,targets[1]);
  assert.equal(view(game,'hider-a-token',resumeAt+1000).pause.returnPosition.lat,targets[2].lat);

  act(game,'hunter-token','location',targets[1],resumeAt+2000);
  const resumed=view(game,'hunter-token',resumeAt+2000);
  assert.equal(resumed.pause,null);
  assert.equal(resumed.phase,'hiding');
  assert.equal(resumed.adjustedTime,0);
  assert.equal(resumed.hideEndsAt,t+122000);
});
test('two and three players can start with a player on each team',()=>{
  for(const count of [2,3]){
    const g=lobby();g.players=count===2?[g.players[0],g.players[2]]:g.players.slice(0,3);
    act(g,'host-token','start',{},t);assert.equal(g.phase,'hiding');
  }
});
test('solo, all-hunter and unassigned lobbies cannot start',()=>{
  const g=lobby();g.players=g.players.slice(0,2);
  assert.throws(()=>act(g,'host-token','start',{},t),/at least one/);
  g.players[1].team='unassigned';assert.throws(()=>act(g,'host-token','start',{},t),/Assign every/);
  g.players=g.players.slice(0,1);assert.throws(()=>act(g,'host-token','start',{},t),/at least one/);
});
test('a single hider can receive cards and their catch completes the round',()=>{
  const g=lobby();g.players=[g.players[0],g.players[2]];act(g,'host-token','start',{},t);
  g.players.forEach(p=>act(g,p.token,'location',{...p.pos},t+59000));
  act(g,'host-token','ask',{meters:5000,relation:'inside'},t+60000);
  act(g,'hider-a-token','answer',{id:g.questions[0].id,answer:true,confirmed:true},t+60000);
  assert.equal(g.draws[0].playerId,g.players[1].id);
  act(g,'host-token','location',{...g.players[1].pos},t+61000);
  act(g,'host-token','caught',{confirmed:true},t+61000);
  assert.equal(g.phase,'finished');assert.equal(g.scores.length,1);assert.deepEqual(g.scores[0].hiders,['Hider A']);
});
test('capacity, start prerequisites, stale and inaccurate GPS are enforced',()=>{
  const g=lobby();
  assert.throws(()=>act(g,'host-token','start',{},t+31000),/needs GPS/);
  g.players[2].pos.accuracy=70;assert.throws(()=>act(g,'host-token','start',{},t),/needs GPS/);
  g.players[2].pos.accuracy=5;g.players[2].pos.lat=50;assert.throws(()=>act(g,'host-token','start',{},t),/inside the starting field/);
});
test('hiding end anchors each hider using the last position and persists transition',()=>{
  const g=seeking();assert.equal(g.phase,'seeking');assert.equal(g.players[2].anchor.lng,-123.12);
  const anchor=structuredClone(g.players[2].anchor);act(g,'hider-a-token','location',{lat:49.261,lng:-123.12,accuracy:5},t+61000);assert.deepEqual(g.players[2].anchor,anchor);
});
test('hunter projection omits hider positions, anchors, freeze flags, cards and host log',()=>{
  const g=seeking();g.players[2].frozenAt=t;g.cards.push({name:'secret'});const v=view(g,'host-token',t+60000);
  assert.equal(v.players[2].pos,undefined);assert.equal(v.players[2].anchor,undefined);assert.equal(v.players[2].frozenAt,undefined);
  assert.equal(v.cards,undefined);assert.equal(v.draws,undefined);assert.equal(v.hostLog,undefined);assert.ok(v.players[0].pos);
  assert.equal(JSON.stringify(v).includes('host-token'),false);
  const h=view(g,'hider-a-token',t+60000);assert.ok(h.players[3].pos);assert.equal(h.cards[0].name,'secret');
});
test('freeze happens at 500m, stays frozen, and is hidden from hunters',()=>{
  const g=seeking();act(g,'host-token','location',{lat:49.26,lng:-123.125,accuracy:5},t+61000);assert.ok(g.players[2].frozenAt);
  act(g,'host-token','location',{lat:49.26,lng:-123.15,accuracy:5},t+62000);assert.ok(g.players[2].frozenAt);
  assert.equal(view(g,'host-token',t+62000).players[2].frozenAt,undefined);assert.equal(view(g,'host-token',t+62000).events.length,0);
});
test('boundary warning contains no coordinates, triggers once per excursion, and is logged',()=>{
  const g=seeking();act(g,'hider-a-token','location',{lat:49.263,lng:-123.12,accuracy:5},t+61000);assert.equal(g.events.length,1);
  act(g,'hider-a-token','poll',{},t+62000);assert.equal(g.events.length,1);assert.equal('lat' in g.events[0],false);
  assert.ok(g.hostLog.some(e=>e.type==='boundary'));
});
test('radius uses asking hunter position, requires confirmed answer, awards exactly one draw',()=>{
  const g=seeking();act(g,'host-token','ask',{meters:5000,relation:'inside'},t+61000);const q=g.questions[0];assert.equal(q.center.lng,-123.15);
  assert.throws(()=>act(g,'hunter-token','ask',{meters:1000,relation:'outside'},t+61000),/current question/);
  assert.throws(()=>act(g,'hider-a-token','answer',{id:q.id,answer:true},t+62000),/Confirm/);
  assert.ok(view(g,'host-token',t+61000).notices.every(notice=>notice.title!=='Radius question sent'));
  const competingReply={id:q.id,answer:false,confirmed:true};
  act(g,'hider-a-token','answer',{id:q.id,answer:true,confirmed:true},t+62000);assert.equal(g.draws.length,1);
  assert.throws(()=>act(g,'hider-b-token','answer',competingReply,t+62000),/already been answered by another hider/);
  assert.equal(view(g,'hider-b-token',t+62000).questions[0].answer,true);
  assert.equal(view(g,'host-token',t+62000).notices.at(-1).title,'Question answered');
  assert.ok(view(g,'hider-a-token',t+62000).notices.every(notice=>notice.title!=='Question answered'));
  assert.equal(g.draws.length,1);
  act(g,'hunter-token','editAnswer',{id:q.id,answer:false,confirmed:true},t+63000);assert.equal(q.answer,false);assert.equal(q.history.length,1);assert.equal(g.draws.length,1);
});
test('only hunters can save, undo, or disable search map markings',()=>{
  const g=seeking(),now=t+61000;
  const mark={id:crypto.randomUUID(),mode:'exclude',polygon:[[49.25,-123.14],[49.26,-123.14],[49.25,-123.13]]};
  assert.throws(()=>act(g,'hider-a-token','mapEdit',mark,now),/Only hunters/);
  act(g,'hunter-token','mapEdit',mark,now);
  act(g,'hunter-token','mapEdit',mark,now);
  assert.equal(view(g,'host-token',now).mapEdits.length,1);
  assert.deepEqual(view(g,'hider-b-token',now).mapEdits[0].polygon,mark.polygon);
  assert.throws(()=>act(g,'hider-b-token','mapEdit',{undoId:mark.id},now),/Only hunters/);
  act(g,'host-token','mapEdit',{undoId:mark.id},now);
  assert.deepEqual(view(g,'hunter-token',now).mapEdits,[]);

  act(g,'host-token','ask',{meters:5000,relation:'inside'},now);
  const questionId=g.questions[0].id;
  act(g,'hider-a-token','answer',{id:questionId,answer:true,confirmed:true},now);
  assert.throws(()=>act(g,'hider-a-token','mapEdit',{questionId,enabled:false},now),/Only hunters/);
  act(g,'hunter-token','mapEdit',{questionId,enabled:false},now);
  assert.equal(view(g,'host-token',now).questions[0].mapDisabled,true);
  act(g,'hunter-token','mapEdit',{questionId,enabled:true},now);
  assert.equal(view(g,'host-token',now).questions[0].mapDisabled,false);
});
test('radius questions accept coarser indoor GPS without relaxing catches or freshness',()=>{
  const g=seeking(),now=t+61000;
  const ask={meters:5000,relation:'inside'};
  act(g,'host-token','location',{lat:49.26,lng:-123.15,accuracy:QUESTION_GPS_ACCURACY+1},now);
  assert.throws(()=>act(g,'host-token','ask',ask,now),/accuracy of 250 m/);
  act(g,'host-token','location',{lat:49.26,lng:-123.15,accuracy:QUESTION_GPS_ACCURACY},now);
  assert.throws(()=>act(g,'host-token','caught',{confirmed:true},now),/fresh, accurate GPS/);
  assert.throws(()=>act(g,'host-token','ask',ask,now+30000),/last 30 seconds/);
  act(g,'host-token','location',{lat:49.26,lng:-123.15,accuracy:QUESTION_GPS_ACCURACY},now+30000);
  act(g,'host-token','ask',ask,now+30000);
  assert.deepEqual(g.questions[0].center,{lat:49.26,lng:-123.15});
});
test('the last location sync survives lost GPS and follows map visibility',()=>{
  const g=seeking(),now=t+180000;
  act(g,'host-token','poll',{},now);
  const hunterView=view(g,'host-token',now);
  assert.equal(hunterView.players[0].gpsReady,false);
  assert.equal(hunterView.players[0].pos.at,t+59000);
  assert.equal(hunterView.players[2].pos,undefined);
  assert.equal(view(g,'hider-b-token',now).players[2].pos.at,t+59000);
});
test('selected hider alone reveals one at a time and chooses exactly one shared card',()=>{
  const g=seeking();act(g,'host-token','ask',{meters:5000,relation:'inside'},t+61000);act(g,'hider-a-token','answer',{id:g.questions[0].id,answer:true,confirmed:true},t+62000);
  const d=g.draws[0],owner=g.players.find(p=>p.id===d.playerId),other=g.players.find(p=>p.team==='hider'&&p.id!==owner.id);
  assert.equal(view(g,owner.token,t+62000).draws[0].options[0].name,undefined);
  assert.throws(()=>act(g,other.token,'reveal',{id:d.id},t+63000),/belongs/);
  assert.throws(()=>act(g,owner.token,'pick',{id:d.id,index:1},t+63000),/Reveal all/);
  for(let i=0;i<3;i++)act(g,owner.token,'reveal',{id:d.id},t+63000);
  act(g,owner.token,'pick',{id:d.id,index:1},t+63000);assert.equal(g.cards.length,1);
  assert.deepEqual(view(g,owner.token,t+63000).cards,view(g,other.token,t+63000).cards);
  assert.throws(()=>act(g,owner.token,'pick',{id:d.id,index:0},t+63000),/already complete/);
});
test('catch records separation at any distance and rejects stale GPS and stops only after both hiders are caught',()=>{
  const g=seeking();assert.throws(()=>act(g,'host-token','caught',{confirmed:true},t+61000),/Choose an uncaught hider/);
  act(g,'hider-b-token','location',{lat:49.263,lng:-123.12,accuracy:5},t+61000);
  act(g,'host-token','caught',{confirmed:true,playerId:g.players[2].id},t+61000);assert.match(view(g,'host-token',t+61000).hostLog.at(-1).text,/approximately 2,177 m/);assert.equal(g.phase,'seeking');assert.equal(g.players[2].caught,t+61000);assert.equal(g.scores.length,0);
  assert.throws(()=>act(g,'host-token','caught',{confirmed:true},t+100000),/fresh/);
  act(g,'host-token','location',{lat:49.263,lng:-123.12,accuracy:5},t+101000);act(g,'hider-b-token','location',{lat:49.263,lng:-123.12,accuracy:5},t+101000);
  act(g,'host-token','caught',{confirmed:true},t+101000);assert.equal(g.phase,'finished');assert.equal(g.scores.length,1);assert.equal(g.scores[0].duration,41000);
  assert.ok(view(g,'host-token',t+101000).hostLog);assert.equal(view(g,'hunter-token',t+101000).hostLog,undefined);
  act(g,'host-token','nextRound',{},t+102000);assert.equal(g.phase,'lobby');assert.equal(g.round,2);assert.equal(g.scores.length,1);assert.equal(g.players[2].caught,undefined);
});
test('catch allows 100 m GPS uncertainty for each player while enforcing freshness',()=>{
  for(const failure of ['none','hunter-accuracy','hider-accuracy','stale']){
    const g=seeking(),now=t+61000;
    act(g,'host-token','location',{lat:49.26,lng:-123.12,accuracy:failure==='hunter-accuracy'?101:CATCH_GPS_ACCURACY},now);
    act(g,'hider-a-token','location',{lat:49.26,lng:-123.12,accuracy:failure==='hider-accuracy'?101:CATCH_GPS_ACCURACY},now);
    // Keep the other hider farther away so each check concerns one candidate.
    act(g,'hider-b-token','location',{lat:49.27,lng:-123.12,accuracy:5},now);
    if(failure==='none'){
      act(g,'host-token','caught',{confirmed:true,playerId:g.players[2].id},now);
      assert.equal(g.players[2].caught,now);
      assert.equal(g.players[3].caught,undefined);
    }else{
      const catchAt=failure==='stale'?now+30000:now;
      assert.throws(()=>act(g,'host-token','caught',{confirmed:true,playerId:g.players[2].id},catchAt),/fresh/);
      assert.equal(g.players[2].caught,undefined);
    }
  }
});
test('disabled radius and empty deck are honored',()=>{
  const g=lobby();act(g,'host-token','settings',{hideMinutes:1,deck:[],radiusEnabled:false},t);act(g,'host-token','start',{},t);act(g,'host-token','poll',{},t+60000);
  assert.throws(()=>act(g,'host-token','ask',{meters:5000,relation:'inside'},t+60000),/disabled/);
});
test('distance and boundary calculations match known Vancouver geometry',()=>{
  assert.ok(distance({lat:49.26,lng:-123.12},{lat:49.261,lng:-123.12})>110);
  assert.ok(distance({lat:49.26,lng:-123.12},{lat:49.261,lng:-123.12})<112);
  assert.ok(inPolygon({lat:49.26,lng:-123.12},FIELDS.vancouver.polygon));assert.equal(inPolygon({lat:50,lng:-123.12},FIELDS.vancouver.polygon),false);
});

test('hunt time starts at zero, pauses, and applies bonuses to hunt time only',()=>{
  const g=seeking();
  assert.equal(view(g,'host-token',t+60000).adjustedTime,0);
  g.flatBonus=300000;
  g.percentBonuses=[10];
  act(g,'host-token','pause',{},t+70000);
  assert.equal(view(g,'host-token',t+90000).adjustedTime,341000);
  act(g,'host-token','forceResume',{},t+100000);
  assert.equal(view(g,'host-token',t+100000).adjustedTime,341000);
  assert.equal(view(g,'host-token',t+110000).adjustedTime,352000);
});

test('location sharing is host-only and alerts everyone else, including during a pause',()=>{
  const g=seeking(),now=t+61000;
  const pendingId=act(g,'pending-token','join',{spectator:true},now);
  const spectatorId=act(g,'spectator-token','join',{spectator:true},now);
  act(g,'host-token','team',{playerId:spectatorId,team:'spectator'},now);
  assert.equal(g.players.find(p=>p.id===pendingId).team,'unassigned');
  assert.throws(()=>act(g,'hunter-token','shareLocations',{enabled:true},now),/Only the host/);
  act(g,'host-token','pause',{},now);
  act(g,'host-token','shareLocations',{enabled:true},now);
  const hunter=view(g,'hunter-token',now);
  assert.equal(hunter.shareLocations,true);
  assert.deepEqual(hunter.players[2].pos,g.players[2].pos);
  assert.equal(hunter.players[2].anchor,undefined);
  assert.equal(hunter.cards,undefined);
  assert.equal(view(g,'pending-token',now).players[2].pos,undefined);
  for(const token of ['hunter-token','hider-a-token','hider-b-token','spectator-token','pending-token']){
    assert.equal(view(g,token,now).notices.at(-1).title,'All player locations shared');
  }
  assert.equal(view(g,'host-token',now).notices.length,0);
  act(g,'host-token','shareLocations',{enabled:true},now);
  assert.equal(view(g,'hunter-token',now).notices.filter(n=>n.kind==='locationSharing').length,1);
  act(g,'host-token','shareLocations',{enabled:false},now);
  assert.equal(view(g,'hunter-token',now).players[2].pos,undefined);
  assert.equal(view(g,'hunter-token',now).notices.at(-1).title,'Hider locations private again');
});

test('ownership transfer and room bans apply immediately and temporary bans expire',()=>{
  const g=lobby(), now=t+1000;
  const [host,newHost,target]=g.players;
  assert.throws(()=>act(g,newHost.token,'transferHost',{playerId:target.id},now),/Only the host/);
  act(g,host.token,'transferHost',{playerId:newHost.id},now);
  assert.equal(view(g,host.token,now).hostId,newHost.id);
  assert.throws(()=>act(g,host.token,'ban',{playerId:target.id,minutes:15},now),/Only the host/);
  act(g,newHost.token,'ban',{playerId:target.id,minutes:15},now);
  assert.throws(()=>act(g,target.token,'join',{},now+1),/banned/);
  assert.throws(()=>act(g,target.token,'poll',{},now+1),/banned/);
  assert.equal('token' in view(g,newHost.token,now).bans[0],false);
  act(g,target.token,'join',{},now+15*60000);
  const rejoined=g.players.find(p=>p.token===target.token);
  act(g,newHost.token,'ban',{playerId:rejoined.id,minutes:null},now+15*60000);
  assert.throws(()=>act(g,target.token,'join',{},now+100000000),/banned/);
  act(g,newHost.token,'unban',{playerId:rejoined.id},now+100000001);
  assert.ok(act(g,target.token,'join',{},now+100000002));
});

test('paused newcomers need a team and fresh GPS before entering the current hunt',()=>{
  const g=seeking(),now=t+61000;
  assert.throws(()=>act(g,'new','join',{},now),/pause/);
  act(g,'host-token','pause',{},now);
  const id=act(g,'new','join',{name:'New player'},now);
  assert.equal(view(g,'new',now).players.find(p=>p.id===id).pausedJoin,true);
  assert.throws(()=>act(g,'host-token','team',{playerId:id,team:'hider'},now),/fresh GPS/);
  act(g,'new','location',{lat:49.26,lng:-123.15,accuracy:5},now+100);
  act(g,'host-token','team',{playerId:id,team:'hider'},now+100);
  assert.equal(view(g,'new',now+100).players.find(p=>p.id===id).anchor.lat,49.26);
  assert.equal(view(g,'host-token',now+100).players.find(p=>p.id===id).pos,undefined);
  act(g,'host-token','forceResume',{},now+200);
  assert.equal(g.players.find(p=>p.id===id).team,'hider');
});


test('hosts can change live roles, transferring pending hider work and removing stale map state',()=>{
  const g=seeking(), now=t+61000, [host,hunter,hider,other]=g.players;
  hider.anchor={...hider.pos};
  hider.frozenAt=t+60000;
  hider.freezePoint={...hider.pos};
  g.draws.push({id:'test',playerId:hider.id,options:[],chosen:null});
  g.obligations.push({id:'payment',playerId:hider.id,done:false});
  g.cast={id:'cast',playerId:hider.id,phase:'cost'};
  assert.throws(()=>act(g,hunter.token,'team',{playerId:hider.id,team:'hunter'},now),/Only the host/);
  act(g,host.token,'team',{playerId:hider.id,team:'hunter'},now);
  assert.equal(hider.team,'hunter');
  assert.equal(hider.anchor,undefined);
  assert.equal(hider.frozenAt,undefined);
  assert.equal(view(g,hider.token,now).cards,undefined);
  assert.ok(view(g,host.token,now).players.find(p=>p.id===hider.id).pos);
  assert.equal(g.draws[0].playerId,other.id);
  assert.equal(g.obligations[0].playerId,other.id);
  assert.equal(g.cast.playerId,other.id);
  assert.throws(()=>act(g,host.token,'team',{playerId:other.id,team:'spectator'},now),/uncaught hider/);
  act(g,host.token,'team',{playerId:hunter.id,team:'hider'},now);
  assert.deepEqual(hunter.anchor,hunter.pos);
  assert.equal(view(g,host.token,now).players.find(p=>p.id===hunter.id).pos,undefined);
  act(g,host.token,'pause',{},now);
  act(g,host.token,'team',{playerId:hider.id,team:'spectator'},now);
  assert.equal(g.pause.targets[hider.id],undefined);
  assert.equal(hider.pos,undefined);
  act(g,host.token,'team',{playerId:hider.id,team:'hunter'},now);
  assert.equal(view(g,hider.token,now).cards,undefined);
  act(g,host.token,'forceResume',{},now+1000);
  act(g,hider.token,'location',{lat:49.26,lng:-123.15,accuracy:6},now+1001);
  assert.equal(view(g,host.token,now+1001).players.find(p=>p.id===hider.id).pos.accuracy,6);
});

test('a two-player live round can swap both teams atomically and keep the same host',()=>{
  const g=seeking(),now=t+61000;
  const [hunter,,hider]=g.players;
  g.players=[hunter,hider];
  assert.throws(()=>act(g,hunter.token,'team',{playerId:hider.id,team:'hunter'},now),/Swap teams/);
  act(g,hunter.token,'swapTeams',{playerId:hunter.id,otherId:hider.id},now);
  assert.equal(g.hostId,hunter.id);
  assert.equal(hunter.team,'hider');
  assert.equal(hider.team,'hunter');
  assert.equal(view(g,hider.token,now).players.find(p=>p.id===hunter.id).pos,undefined);
  assert.equal(g.phase,'seeking');
});

test('a zero-minute head start begins the hunt in the start response',()=>{
  const game=lobby(), now=t+1000;
  act(game,'host-token','settings',{hideMinutes:0},now);
  assert.equal(game.settings.hideMinutes,0);
  act(game,'host-token','start',{},now);
  assert.equal(game.phase,'seeking');
  assert.equal(game.hideEndsAt,now);
  assert.equal(view(game,'host-token',now).adjustedTime,0);
  const hider=game.players.find(player=>player.team==='hider');
  assert.deepEqual(hider.anchor,hider.pos);
  assert.ok(view(game,hider.token,now).notices.some(notice=>notice.text==='The hunt has begun.'));
  act(game,'host-token','ask',{meters:300,relation:'inside'},now);
  assert.equal(game.questions.length,1);
});
