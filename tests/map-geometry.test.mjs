import assert from 'node:assert/strict';
import test from 'node:test';
import {buildClueRegions,circleOutline,clueLandmark,fieldMaskMarkup,mapEditAction} from '../lib/map-geometry.mjs';
import {geoDistance} from '../lib/questions.mjs';
import {insidePath,neighbourhoodAt} from '../lib/neighbourhoods.mjs';

const center = {lat:49.26,lng:-123.12};
const field = [[49.25,-123.14],[49.27,-123.14],[49.27,-123.10],[49.25,-123.10]];
const marking = {
  id:'11111111-2222-4333-8444-555555555555',mode:'exclude',
  polygon:[[49.251,-123.135],[49.257,-123.135],[49.257,-123.128]],
};

test('hunter markings can be retried, restored, undone, and gated by the map lock',()=>{
  const hunter={team:'hunter',name:'Hunter'}, hider={team:'hider'};
  const game={phase:'seeking',questions:[{id:'clue',answer:true}],effects:[]};
  assert.throws(()=>mapEditAction(game,hider,'mapEdit',marking,1000),/Only hunters/);
  assert.equal(mapEditAction(game,hunter,'mapEdit',marking,1000),true);
  mapEditAction(game,hunter,'mapEdit',marking,1000);
  assert.equal(game.mapEdits.length,1);
  assert.throws(()=>mapEditAction(game,hunter,'mapEdit',{...marking,mode:'restore'},1000),/already saved/);
  assert.throws(()=>mapEditAction(game,hunter,'mapEdit',{...marking,polygon:[field[0],field[2],field[1],field[3]]},1000),/crossing/);
  mapEditAction(game,hunter,'mapEdit',{questionId:'clue',enabled:false},1000);
  assert.equal(game.questions[0].mapDisabled,true);
  game.effects.push({typeId:'tourist',until:1001});
  assert.throws(()=>mapEditAction(game,hunter,'mapEdit',{undoId:marking.id},1000),/locked/);
  mapEditAction(game,hunter,'mapEdit',{undoId:marking.id},1001);
  assert.deepEqual(game.mapEdits,[]);
});

test('map restorations override earlier clues but stay clipped to the starting field',()=>{
  const markup=fieldMaskMarkup({
    prefix:'test-map',field,clues:[{mode:'retain',polygons:[field]}],
    edits:[marking,{...marking,mode:'restore'}],width:400,height:400,
    project:([lat,lng])=>({x:lng,y:lat}),
  });
  const remaining=markup.slice(markup.indexOf('<mask id="test-map-remaining"'),markup.indexOf('<mask id="test-map-excluded"'));
  assert.match(remaining,/<g clip-path="url\(#test-map-start\)"><g clip-path="url\(#test-map-clue-0\)".*<\/g><path [^>]*fill="black"\/><path [^>]*fill="white"\/><\/g><\/mask>$/);
});


test('thermometer cuts at the perpendicular midpoint even when GPS and wander margins are large',()=>{
  const from={lat:49.26,lng:-123.121}, to={lat:49.26,lng:-123.119};
  const question={type:'thermometer',from,center:to,answer:'colder',fromAccuracy:200,centerAccuracy:200,wanderRadius:1000};
  const [colder]=buildClueRegions(question,field);
  const [hotter]=buildClueRegions({...question,answer:'hotter'},field);
  assert.equal(colder.mode,'exclude');
  assert.equal(hotter.mode,'exclude');
  assert.ok(insidePath(to,colder.polygons[0]));
  assert.ok(!insidePath(from,colder.polygons[0]));
  assert.ok(insidePath(from,hotter.polygons[0]));
  assert.ok(!insidePath(to,hotter.polygons[0]));
  assert.equal(colder.polygons[0].filter(point=>Math.abs(point[1]+123.12)<1e-10).length,2);
  assert.deepEqual(buildClueRegions({...question,center:from},field),[]);
  const diagonal={...question,from:{lat:49.255,lng:-123.127},center:{lat:49.267,lng:-123.113}};
  const [cut]=buildClueRegions(diagonal,field);
  assert.ok(insidePath(diagonal.center,cut.polygons[0]));
  assert.ok(!insidePath(diagonal.from,cut.polygons[0]));
  for(const answer of ['equal','unknown'])assert.deepEqual(buildClueRegions({...question,answer},field),[]);
});

test('quadrant and neighbourhood answers retain or remove only the relevant area',()=>{
  const q={type:'matching',quadrantCenter:center,hunterValue:'NE',answer:{choice:'same'}};
  const [quadrant]=buildClueRegions(q,field);
  assert.deepEqual(quadrant,{mode:'retain',polygons:[[[49.26,-123.12],[49.27,-123.12],[49.27,-123.10],[49.26,-123.10]]]});
  assert.deepEqual(buildClueRegions({...q,answer:{choice:'different'}},field),[{...quadrant,mode:'exclude'}]);
  const west={lat:49.263,lng:-123.199}, kit={lat:49.263,lng:-123.155};
  const local=[[49.25,-123.22],[49.275,-123.22],[49.275,-123.145],[49.25,-123.145]];
  assert.equal(neighbourhoodAt(west)?.name,'West Point Grey');
  assert.equal(neighbourhoodAt(kit)?.name,'Kitsilano');
  const match={type:'matching',neighbourhoodId:'west-point-grey',answer:{choice:'same'}};
  const [same]=buildClueRegions(match,local),[different]=buildClueRegions({...match,answer:{choice:'different'}},local);
  assert.ok(same.polygons.some(cell=>insidePath(kit,cell)));
  assert.ok(different.polygons.some(cell=>insidePath(west,cell)));
  assert.ok(!same.polygons.some(cell=>insidePath(west,cell)));
  assert.ok(!different.polygons.some(cell=>insidePath(kit,cell)));
  assert.deepEqual(buildClueRegions({...match,answer:{choice:'custom',message:'Near the border'}},local),[]);
});

test('Tentacles rules out the 1 km circle on N/A and retains the named pin’s nearest area',()=>{
  const stop={id:'stop',name:'Burrard St (#60269)',...center,lng:center.lng-.004};
  const other={id:'other',lat:center.lat,lng:center.lng+.004};
  const q={type:'tentacles',center,answer:'stop',geo:{features:[stop,other],complete:true}};
  assert.deepEqual(clueLandmark(q),stop);
  const [inside]=buildClueRegions(q,field);
  assert.equal(inside.mode,'retain');
  assert.ok(insidePath(stop,inside.polygons[0]));
  assert.ok(!insidePath(other,inside.polygons[0]));
  assert.ok(!insidePath({lat:center.lat+.0092,lng:stop.lng},inside.polygons[0]));
  assert.deepEqual(buildClueRegions({...q,answer:'outside'},field),[{mode:'exclude',circles:[{center,meters:1000}]}]);
  for(const answer of ['unknown',{choice:'custom',message:'Temporary stop'}]){
    assert.equal(clueLandmark({...q,answer}),undefined);
    assert.deepEqual(buildClueRegions({...q,answer},field),[]);
  }
  for(const [lat,lng] of circleOutline(center,1000,false))assert.ok(Math.abs(geoDistance(center,{lat,lng})-1000)<.001);
});

test('Measuring uses a union of circles around every mapped pin',()=>{
  const features=[{id:'school',...center},{id:'other',lat:center.lat+.003,lng:center.lng}];
  const q={type:'measuring',answer:'closer',hunterDistance:100,geo:{features,complete:true}};
  const circles=features.map(center=>({center,meters:100}));
  assert.deepEqual(buildClueRegions(q,field),[{mode:'retain',circles}]);
  assert.deepEqual(buildClueRegions({...q,answer:'farther'},field),[{mode:'exclude',circles}]);
  assert.deepEqual(buildClueRegions({...q,geo:{...q.geo,complete:false}},field),[]);
  assert.deepEqual(buildClueRegions({...q,answer:'unknown'},field),[]);
  assert.deepEqual(buildClueRegions({...q,mapDisabled:true},field),[]);
});

test('the field boundary follows the final mask and stays within the starting field',()=>{
  const options={prefix:'outline',field,clues:[],edits:[],width:400,height:400,
    project:([lat,lng])=>({x:lng,y:lat})};
  assert.doesNotMatch(fieldMaskMarkup(options),/feMorphology/);
  const markup=fieldMaskMarkup({...options,edits:[marking]});
  assert.match(markup,/<feMorphology operator="dilate" radius="2"\/>/);
  assert.match(markup,/<g clip-path="url\(#outline-start\)" mask="url\(#outline-excluded\)" opacity=".9"><g filter="url\(#outline-expand-boundary\)"><g mask="url\(#outline-remaining\)">/);
});
