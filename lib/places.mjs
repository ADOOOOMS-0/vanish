import { distanceToFeature } from './questions.mjs';
import transit from './places-data.mjs';
import myMaps from './my-maps-data.mjs';
import busLines from './bus-lines.mjs';

const MAX_BYTES = 6800;
const MAX_FEATURES = 96;
const encoder = new TextEncoder();
const references = Object.fromEntries(Object.entries({...transit, ...myMaps}).map(([id, source]) => [
  id, {
    ...source,
    features: source.rows.map(([id, name, lat, lng]) => ({id, name, lat, lng})),
  },
]));

export function prepareQuestionGeo({type, optionId, category, center}) {
  const source = references[category || optionId];
  if (!source || !Number.isFinite(center?.lat) || !Number.isFinite(center?.lng)) {
    return {features:[], complete:false};
  }

  const ranked = source.features.map(feature => ({feature, distance:distanceToFeature(center, feature)}));
  const candidates = (type === 'tentacles' ? ranked.filter(item => item.distance <= 1000) : ranked)
    .sort((a, b) => a.distance - b.distance);
  if (type === "measuring" && source.rows.length <= 160) {
    return {features:candidates.map(item => item.feature), complete:true, source:source.name, sourceUrl:source.url};
  }
  if (type === "tentacles") return {features:candidates.map(item => item.feature),complete:candidates.length > 0,
    source:source.name,sourceUrl:source.url};

  let bytes = 2;
  const features = [];
  for (const {feature} of candidates) {
    const size = encoder.encode(JSON.stringify(feature)).length + 1;
    if (features.length >= MAX_FEATURES || bytes + size > MAX_BYTES) break;
    features.push(feature);
    bytes += size;
  }
  return {features, complete:features.length > 0 && features.length === candidates.length,
    source:source.name, sourceUrl:source.url};
}

export function busLineGeo(value) {
  const route = typeof value === 'string' ? value.trim().toUpperCase().match(/^(?:BUS |ROUTE )?([A-Z]?\d+[A-Z]?)(?:\b|$)/)?.[1] : null;
  const feedRoute = route && /^\d+$/.test(route) ? route.padStart(3,'0') : route;
  const key = feedRoute && Object.hasOwn(busLines, feedRoute) ? feedRoute : route;
  const paths = key && Object.hasOwn(busLines, key) ? busLines[key] : [];
  let remaining = 1400;
  const features = [];
  for (const path of paths) {
    if (path.length > remaining) continue;
    const [lat,lng]=path[0];
    features.push({id:`bus-${route}-${features.length}`,name:`TransLink ${route}`,lat,lng,path});
    remaining -= path.length;
  }
  return {features, complete:features.length === paths.length && features.length > 0,
    source:transit['bus-stop'].name, sourceUrl:transit['bus-stop'].url};
}

export function availableTentacleOptions(options, center) {
  return options.filter(option => {
    if (!option.category) return true; // Explicit manual prompts.
    const source = references[option.category];
    return source?.features.some(feature => distanceToFeature(center, feature) <= 1000);
  }).map(option => option.id);
}

const byId = new Map(Object.values(references).flatMap(source =>
  source.features.map(feature => [feature.id, feature])));

// Keep all in-range stops, including dense downtown intersections, without
// storing every stop's full name and coordinates on every question.
export function readRoom(body) {
  const room = JSON.parse(body);
  for (const question of room.questions) {
    const geo = question.geo;
    if (question.optionId === 'bus-line' && geo?.bundledBusLine) question.geo = {...busLineGeo(question.hunterValue),bundledBusLine:true};
    if (!geo?.featureIds) continue;
    const reported = geo.reportedFeature;
    geo.features = geo.featureIds.map(id => reported?.id === id ? reported : byId.get(id)).filter(Boolean);
  }
  return room;
}

export function writeRoom(room) {
  return JSON.stringify({...room,questions:room.questions.map(question => {
    const geo = question.geo;
    if (question.optionId === 'bus-line' && geo?.features?.length) return {...question,geo:{bundledBusLine:true}};
    if (!['tentacles','measuring'].includes(question.type) || !geo?.features?.length ||
        (!geo.featureIds && (!geo.source || references[question.category]?.name !== geo.source))) return question;
    const {features, ...stored} = geo;
    return {...question,geo:{...stored,featureIds:stored.featureIds ?? features.map(feature => feature.id),
      reportedFeature:features.find(feature => feature.id === question.answer)}};
  })});
}
