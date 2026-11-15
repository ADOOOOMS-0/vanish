import assert from "node:assert/strict";
import test from "node:test";
import {act,newGame,view} from "../lib/game.mjs";
import {canUploadQuestionPhoto,distanceToFeature,getQuestionRules,nearestFeature} from "../lib/questions.mjs";
import {clueChangesField} from "../lib/map-geometry.mjs";

const start = 1_800_000_000_000;
const huntAt = start + 60000;
const center = {lat:49.26,lng:-123.12};
const goodFix = {...center,accuracy:5};

function hunt(hunterFix=goodFix) {
  const game = newGame("ABC234","host","Hunter",start);
  for (const token of ["hider-a","hider-b"]) {
    const id = act(game,token,"join",{name:token},start);
    act(game,"host","team",{playerId:id,team:"hider"},start);
  }
  act(game,"host","settings",{hideMinutes:1},start);
  for (const p of game.players) act(game,p.token,"location",goodFix,start);
  act(game,"host","start",{},start);
  for (const p of game.players) act(game,p.token,"location",p.token==="host"?hunterFix:goodFix,huntAt - 1000);
  act(game,"host","poll",{},huntAt);
  return game;
}

const outsideFix = {...goodFix,lat:49.28};
function photoReply(game, question, media = {}, time = huntAt) {
  const hider = game.players.find(p=>p.token==="hider-a");
  act(game,"hider-a","answer",{
    id:question.id,answer:"photo",confirmed:true,
    media:{id:crypto.randomUUID(),mime:"image/jpeg",ownerId:hider.id,questionId:question.id,...media},
  },time);
}

test("Photo questions support custom subjects, private uploads and a single confirmed answer",()=>{
  const game = hunt(outsideFix);
  act(game,"host","ask",{type:"photo",custom:"A cloud above you"},huntAt);
  const [q] = game.questions;
  const [,hider] = game.players;
  assert.match(q.prompt,/A cloud above you/);
  assert.equal(q.center,undefined);
  assert.deepEqual(q.reward,{draw:1,pick:1});
  assert.ok(canUploadQuestionPhoto(game,hider,q.id));
  assert.equal(canUploadQuestionPhoto(game,game.players[0],q.id),false);
  assert.equal(canUploadQuestionPhoto(game,hider,"wrong-question"),false);
  assert.throws(()=>photoReply(game,q,{ownerId:"someone else"}),/Upload your own photo/);
  assert.throws(()=>photoReply(game,q,{questionId:"wrong-question"}),/Upload your own photo/);
  assert.throws(()=>photoReply(game,q,{mime:"video/mp4"}),/Upload your own photo/);
  photoReply(game,q);
  assert.equal(canUploadQuestionPhoto(game,hider,q.id),false);
  assert.equal(view(game,"host",huntAt).questions[0].answer.media.questionId,q.id);
  assert.equal(game.draws[0].options.length,1);
  assert.equal(game.draws[0].pickCount,1);
  assert.equal(clueChangesField(q),false);
  assert.throws(()=>act(game,"hider-b","answer",{id:q.id,answer:"unknown",confirmed:true},huntAt),/another hider/);
});

test("Photo questions grant an extra draw if a hunter enters a wander zone before the photo reply",()=>{
  const game = hunt(outsideFix);
  act(game,"host","ask",{type:"photo",optionId:"ground"},huntAt);
  act(game,"host","location",goodFix,huntAt+1000);
  assert.ok(game.players[1].radiusEntered);
  act(game,"host","location",outsideFix,huntAt+2000);
  photoReply(game,game.questions[0],{},huntAt+2000);
  assert.equal(game.draws[0].options.length,2);
  assert.equal(game.draws[0].pickCount,1);
  assert.equal(view(game,"host",huntAt+2000).questions[0].reward.draw,1);
});

test("Photo questions accept outside sharing when uploads are disabled and no reward when unable to answer",()=>{
  const game = hunt(outsideFix);
  game.settings.photoUploads = false;
  act(game,"host","ask",{type:"photo",optionId:"sky"},huntAt);
  const q = game.questions[0];
  assert.equal(canUploadQuestionPhoto(game,game.players[1],q.id),false);
  assert.throws(()=>photoReply(game,q),/add a note/);
  act(game,"hider-a","answer",{id:q.id,answer:"photo",note:"Shared in our group chat",confirmed:true},huntAt);
  assert.deepEqual(q.answer,{choice:"photo",external:true});
  assert.equal(game.draws.length,1);
  act(game,"host","ask",{type:"photo",optionId:"surroundings"},huntAt);
  act(game,"hider-a","answer",{id:game.questions[1].id,answer:"unknown",confirmed:true},huntAt);
  assert.equal(game.draws.length,1);
});

test("matching snapshots its reward, keeps a single response and allows multiple picks", () => {
  const game = hunt();
  act(game,"host","ask",{type:"matching",optionId:"quadrant"},huntAt);
  const question = game.questions[0];
  assert.deepEqual(question.reward,{draw:2,pick:2});
  assert.match(question.hunterValue,/^(NE|NW|SE|SW)$/);
  assert.throws(() => act(game,"hider-a","questionSettings",{questionRules:{matching:{draw:3,pick:1}}},huntAt),/Only the host/);
  act(game,"host","questionSettings",{questionRules:{matching:{draw:4,pick:1}}},huntAt);
  assert.equal(view(game,"host",huntAt).settings.questionRules.matching.draw,4);
  assert.equal(view(game,"host",huntAt).settings.questionRules.matching.options.length,4);
  act(game,"hider-a","answer",{id:question.id,answer:{choice:"custom",message:"Different quadrant"},note:"Optional detail",confirmed:true},huntAt);
  assert.throws(() => act(game,"hider-b","answer",{id:question.id,answer:{choice:"same"},confirmed:true},huntAt),/another hider/);
  assert.deepEqual(question.answer,{choice:"custom",message:"Different quadrant"});
  assert.equal(view(game,"host",huntAt).questions[0].answerNote,"Optional detail");
  assert.equal(game.draws.length,1);
  const draw = game.draws[0];
  assert.equal(draw.options.length,2);
  assert.equal(draw.pickCount,2);
  const owner = game.players.find(p => p.id === draw.playerId).token;
  assert.deepEqual(view(game,owner,huntAt).draws[0].options[0],{instanceId:draw.options[0].instanceId});
  assert.equal(view(game,"host",huntAt).draws,undefined);
  act(game,owner,"reveal",{id:draw.id},huntAt);
  act(game,owner,"reveal",{id:draw.id},huntAt);
  assert.throws(() => act(game,owner,"pick",{id:draw.id,indices:[0,0]},huntAt),/exactly 2/);
  act(game,owner,"pick",{id:draw.id,indices:[0,1]},huntAt);
  assert.deepEqual(draw.chosen,[0,1]);
  assert.equal(game.cards.length,2);
});

test("thermometer records two separate GPS points and keeps its unfinished start private", () => {
  const game = hunt();
  act(game,"host","beginThermometer",{meters:100},huntAt);
  assert.deepEqual(view(game,"host",huntAt).thermometerDraft.from,center);
  assert.equal(view(game,"hider-a",huntAt).thermometerDraft,null);
  assert.throws(() => act(game,"host","finishThermometer",{},huntAt),/Move at least 100/);
  const finish = {...goodFix,lat:49.262};
  act(game,"host","location",finish,huntAt+1000);
  act(game,"host","finishThermometer",{},huntAt+1000);
  const question = game.questions[0];
  assert.deepEqual(question.from,center);
  assert.deepEqual(question.center,{lat:finish.lat,lng:finish.lng});
  assert.equal(view(game,"host",huntAt+1000).thermometerDraft,null);
  act(game,"hider-a","answer",{id:question.id,answer:"colder",confirmed:true},huntAt+1000);
  assert.equal(game.draws[0].options.length,2);
  assert.equal(game.draws[0].pickCount,1);
});

test("measuring saves the comparison and uses the recorded round start", () => {
  const game = hunt();
  act(game,"host","location",{...goodFix,lat:49.262},huntAt+1000);
  act(game,"host","ask",{type:"measuring",optionId:"starting-location"},huntAt+1000);
  const question = game.questions[0];
  assert.ok(question.hunterDistance > 200);
  assert.equal(question.geo.complete,true);
  assert.deepEqual(question.reward,{draw:3,pick:2});
  assert.deepEqual(question.geo.features[0],{id:"starting-location",name:"Round starting location",...center});
  act(game,"hider-a","answer",{id:question.id,answer:"closer",confirmed:true},huntAt+1000);
  assert.equal(game.draws[0].pickCount,2);
});

test("tentacles uses a fixed one-kilometre area and a specific mapped answer", () => {
  const game = hunt();
  const features = [
    {id:"near",name:"Nearby stop",lat:49.262,lng:-123.12},
    {id:"far",name:"Faraway stop",lat:49.28,lng:-123.12},
  ];
  act(game,"host","ask",{type:"tentacles",optionId:"bus-stop",meters:3000,geo:{features,complete:true}},huntAt);
  const question = game.questions[0];
  assert.equal(question.meters,1000);
  assert.deepEqual(question.geo.features,[features[0]]);
  assert.throws(() => act(game,"hider-a","answer",{id:question.id,answer:"far",confirmed:true},huntAt),/listed place/);
  assert.throws(()=>act(game,"hider-a","answer",{id:question.id,answer:{choice:"custom",message:"Temporary stop"},confirmed:true},huntAt),/listed place/);
  act(game,"hider-a","answer",{id:question.id,answer:"near",confirmed:true},huntAt);
  assert.deepEqual(view(game,"host",huntAt).questions[0].geo.features,[features[0]]);
  assert.equal(game.draws[0].options.length,4);
  assert.equal(game.draws[0].pickCount,2);
});

test("nearest landmark uses the line and area geometry rather than its label position", () => {
  const shoreline = {id:"shore",name:"Shore",lat:49.264,lng:-123.14,path:[[49.261,-123.14],[49.261,-123.10]]};
  assert.ok(Math.abs(distanceToFeature(center,shoreline) - 111) < 2);
  const area = {id:"area",name:"Area",lat:49.264,lng:-123.14,area:true,path:[[49.259,-123.121],[49.261,-123.121],[49.261,-123.119],[49.259,-123.119],[49.259,-123.121]]};
  assert.deepEqual(nearestFeature(center,[shoreline,area]),{feature:area,distance:0});
});


test("Tentacles rejects absent landmarks and accepts an explicit custom prompt", () => {
  const game = hunt();
  assert.throws(()=>act(game,"host","ask",{type:"tentacles",optionId:"bus-stop"},huntAt),/No mapped landmarks.*1 km/);
  assert.throws(()=>act(game,"host","ask",{type:"tentacles",optionId:"gas"},huntAt),/Choose a question option/);
  act(game,"host","ask",{type:"tentacles",optionId:"custom",custom:"gathering place"},huntAt);
  const q=game.questions[0];
  assert.equal(q.manual,true);
  act(game,"hider-a","answer",{id:q.id,answer:{choice:"custom",message:"A plaza"},confirmed:true},huntAt);
  assert.deepEqual(q.answer,{choice:"custom",message:"A plaza"});
});

test("Unsure and mixed answers close the question without offering cards",()=>{
  const game=hunt();
  for(const [type,optionId,answer] of [
    ['matching','quadrant',{choice:'unknown'}], ['measuring','library','unknown'], ['tentacles','bus-stop','unknown'],
  ]){
    act(game,'host','ask',{type,optionId,geo:{features:[{id:'stop',name:'Stop',...center}],complete:true}},huntAt);
    const question=game.questions.at(-1);
    act(game,'hider-a','answer',{id:question.id,answer,confirmed:true},huntAt);
    assert.deepEqual(question.answer,answer);
    assert.equal(game.draws.length,0);
  }
});

test("older room options migrate and a neighbourhood is determined by the hunter's recorded GPS",()=>{
  const game=hunt();
  game.settings.questionRules.matching.options=[{id:'municipality',label:'Municipality',category:'municipality'}];
  game.settings.questionRules.tentacles.options=[{id:'gas',label:'Gas station',category:'gas'}];
  assert.deepEqual(getQuestionRules(game).matching.options.map(x=>x.id),['neighbourhood']);
  assert.deepEqual(getQuestionRules(game).tentacles.options.map(x=>x.id),['cafe']);
  assert.throws(()=>act(game,'host','ask',{type:'matching',optionId:'neighbourhood'},huntAt),/five mapped neighbourhoods/);
  act(game,'host','location',{lat:49.263,lng:-123.199,accuracy:20},huntAt);
  act(game,'host','ask',{type:'matching',optionId:'neighbourhood',hunterValue:'Kitsilano'},huntAt);
  assert.equal(game.questions[0].hunterValue,'West Point Grey');
  assert.equal(game.questions[0].neighbourhoodId,'west-point-grey');
});


test('Tentacles N/A awards the configured draw exactly once and preserves its geometry',()=>{
  const game=hunt();
  act(game,'host','ask',{type:'tentacles',optionId:'bus-stop',geo:{complete:true,features:[
    {id:'west',name:'West stop',lat:49.26,lng:-123.122},
    {id:'east',name:'East stop',lat:49.26,lng:-123.118},
  ]}},huntAt);
  const question=game.questions[0];
  act(game,'hider-a','answer',{id:question.id,answer:'outside',confirmed:true},huntAt);
  assert.equal(game.draws.length,1);
  assert.equal(game.draws[0].options.length,4);
  assert.equal(game.draws[0].pickCount,2);
  assert.throws(()=>act(game,'hider-b','answer',{id:question.id,answer:'outside',confirmed:true},huntAt),/already/);
  assert.equal(game.draws.length,1);
  assert.equal(view(game,'host',huntAt).questions[0].geo.features.length,2);
});
