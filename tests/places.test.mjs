import assert from 'node:assert/strict';
import test from 'node:test';
import {availableTentacleOptions,busLineGeo,prepareQuestionGeo,readRoom,writeRoom} from '../lib/places.mjs';
import {distanceToFeature, nearestFeature} from '../lib/questions.mjs';

const downtown = {lat:49.282359, lng:-123.124019};
const shaughnessy = {lat:49.25, lng:-123.139};
const nest = {lat:49.26656, lng:-123.24984};
const localField = ({lat,lng}) => [
  [lat-.003,lng-.003], [lat+.003,lng-.003], [lat+.003,lng+.003], [lat-.003,lng+.003],
];

test('TransLink Tentacles references respect the exact one kilometre query', () => {
  const geo = prepareQuestionGeo({type:'tentacles', optionId:'bus-stop',
    polygon:localField(shaughnessy), center:shaughnessy});
  assert.equal(geo.complete,true);
  assert.ok(geo.features.length > 10);
  assert.ok(geo.features.every(feature => distanceToFeature(shaughnessy,feature) <= 1000));
  assert.match(nearestFeature(shaughnessy,geo.features).feature.name,/King Edward Ave/);
  assert.match(geo.source,/TransLink GTFS/);
});


test('dense downtown Tentacles includes every eligible bus stop and preserves a reported pin',()=>{
  const geo=prepareQuestionGeo({type:'tentacles',optionId:'bus-stop',center:downtown});
  assert.equal(geo.features.length,132);
  assert.equal(geo.complete,true);
  const stop=geo.features.find(feature=>feature.name.includes('#60269'));
  assert.deepEqual({lat:stop.lat,lng:stop.lng},downtown);
  const question={id:'dense',type:'tentacles',category:'bus-stop',geo,answer:stop.id};
  const serialized=writeRoom({questions:[question]});
  const stored=JSON.parse(serialized).questions[0];
  assert.equal(stored.geo.features,undefined);
  assert.equal(stored.geo.featureIds.length,132);
  assert.deepEqual(stored.geo.reportedFeature,stop);
  assert.deepEqual(readRoom(serialized).questions[0].geo.features,geo.features);
});

test('My Maps categories use the supplied pins and never fill gaps from other sources',()=>{
  const get=(optionId,center=nest,type='measuring')=>prepareQuestionGeo({type,optionId,center});
  for(const id of ['park','grocery','library','tennis','school','cafe','fast-food']){
    const geo=get(id);
    assert.ok(geo.features.length>0);
    assert.match(geo.source,/^Vancouver HS/);
    assert.ok(geo.features.every(feature=>feature.id.startsWith('mymaps-')));
  }
  for(const id of ['coast','gathering','gas','municipality','street-type']){
    assert.deepEqual(get(id).features,[]);
  }
  assert.deepEqual(get('fast-food',downtown,'tentacles').features,[]);
  const options=['bus-stop','fast-food','cafe','gathering'].map(id=>({id,category:id}));
  assert.deepEqual(availableTentacleOptions(options,downtown),['bus-stop']);
  assert.deepEqual(availableTentacleOptions(options,nest),['bus-stop','fast-food','cafe']);
  assert.deepEqual(availableTentacleOptions(options,{lat:49.58,lng:-123.55}),[]);
});

test('a bus-line clue uses bundled TransLink polylines and persists as a compact reference',()=>{
  for(const line of ['99 B-Line','R4','Route 25']){
    const geo=busLineGeo(line);
    assert.ok(geo.features.length>0);
    assert.ok(geo.features.every(f=>f.path.length>=2));
    assert.ok(geo.features.reduce((sum,f)=>sum+f.path.length,0)<=1400);
    const q={type:'matching',optionId:'bus-line',hunterValue:line,geo};
    const body=writeRoom({questions:[q]});
    assert.deepEqual(JSON.parse(body).questions[0].geo,{bundledBusLine:true});
    assert.deepEqual(readRoom(body).questions[0].geo.features,geo.features);
  }
  assert.deepEqual(busLineGeo('unknown').features,[]);
});

test('measuring public parks uses every supplied pin and survives storage round trips',()=>{
  const geo=prepareQuestionGeo({type:'measuring',optionId:'park',center:nest});
  assert.equal(geo.features.length,160);
  assert.equal(geo.complete,true);
  const q={type:'measuring',category:'park',answer:'closer',geo};
  const stored=writeRoom({questions:[q]});
  assert.equal(JSON.parse(stored).questions[0].geo.featureIds.length,160);
  assert.deepEqual(readRoom(stored).questions[0].geo.features,geo.features);
});
