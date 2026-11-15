import {distanceToFeature} from './questions.mjs';
import {NEIGHBOURHOODS, neighbourhoodAt} from './neighbourhoods.mjs';

const MAX_MAP_EDITS = 60;
const MAX_POLYGON_POINTS = 60;
const METRES_PER_DEGREE = Math.PI * 6371000 / 180;
/** @typedef {[number,number]} MapPoint */
/** @typedef {{lat:number,lng:number}} MapCoordinates */
/** @typedef {{mode:'exclude'|'retain', circles?:{center:MapCoordinates, meters:number, outline?:MapPoint[]}[], polygons?:MapPoint[][]}} ClueRegion */

function requireEdit(valid, message) {
  if (!valid) throw new Error(message);
}

function cross(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsIntersect(a, b, c, d) {
  function onSegment(point, first, last) {
    return point.every((coordinate, axis) => coordinate >= Math.min(first[axis], last[axis]) &&
      coordinate <= Math.max(first[axis], last[axis]));
  }
  const [abc, abd, cda, cdb] = [cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)];
  return (abc * abd < 0 && cda * cdb < 0) ||
    (abc === 0 && onSegment(c, a, b)) || (abd === 0 && onSegment(d, a, b)) ||
    (cda === 0 && onSegment(a, c, d)) || (cdb === 0 && onSegment(b, c, d));
}

function validatePolygon(polygon) {
  requireEdit(Array.isArray(polygon) && polygon.length >= 3 && polygon.length <= MAX_POLYGON_POINTS,
    'Tap 3–60 points to outline the area.');
  requireEdit(polygon.every(point => Array.isArray(point) && point.length === 2 &&
    point.every(Number.isFinite) && point[0] >= 49 && point[0] <= 49.6 &&
    point[1] >= -123.6 && point[1] <= -122.5), 'Keep map edits in the Vancouver region.');
  requireEdit(new Set(polygon.map(point => point.join(','))).size === polygon.length,
    'Each point must be in a different location.');
  const first = polygon[0];
  let area = 0;
  for (let index = 0; index < polygon.length; index++) {
    const next = (index + 1) % polygon.length;
    area += cross(first, polygon[index], polygon[next]);
    for (let other = index + 2; other < polygon.length; other++) {
      const afterOther = (other + 1) % polygon.length;
      if (afterOther === index) continue;
      requireEdit(!segmentsIntersect(polygon[index], polygon[next], polygon[other], polygon[afterOther]),
        'Outline the area without crossing its edges.');
    }
  }
  requireEdit(Math.abs(area) > 1e-12, 'The points must enclose an area.');
}

export function mapEditAction(game, player, action, data, now) {
  if (action !== 'mapEdit') return false;
  requireEdit(player.team === 'hunter' && !player.spectatorRequested, 'Only hunters can edit the search map.');
  requireEdit(['hiding', 'seeking'].includes(game.phase) && !game.pause, 'Edit the map during an active round.');
  requireEdit(!game.effects?.some(effect => effect.typeId === 'tourist' && !effect.done && effect.until > now),
    'Tourist Trap has locked the map.');

  if (data.questionId !== undefined) {
    const question = game.questions.find(item => item.id === data.questionId && item.answer != null &&
      !item.retired && !item.vetoed);
    requireEdit(question && typeof data.enabled === 'boolean', 'Choose an answered clue and whether to apply it.');
    question.mapDisabled = !data.enabled;
    return true;
  }

  const edits = game.mapEdits ||= [];
  if (data.undoId !== undefined) {
    requireEdit(typeof data.undoId === 'string', 'Choose a map marking to remove.');
    game.mapEdits = edits.filter(edit => edit.id !== data.undoId);
    return true;
  }

  const { id, mode, polygon } = data;
  requireEdit(typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id), 'Open a new map edit before saving.');
  requireEdit(mode === 'exclude' || mode === 'restore', 'Choose whether to exclude or restore the area.');
  validatePolygon(polygon);
  const existing = edits.find(edit => edit.id === id);
  if (existing) {
    requireEdit(existing.mode === mode && JSON.stringify(existing.polygon) === JSON.stringify(polygon),
      'That map edit was already saved. Draw a new area to make another change.');
    return true;
  }
  requireEdit(edits.length < MAX_MAP_EDITS, 'Remove an existing marking before adding another.');
  edits.push({ id, mode, polygon, by: player.name, at: now });
  return true;
}

export function fieldBounds(polygon) {
  if (!polygon?.length) return null;
  const latitudes = polygon.map(([lat]) => lat), longitudes = polygon.map(([, lng]) => lng);
  return { south: Math.min(...latitudes), north: Math.max(...latitudes),
    west: Math.min(...longitudes), east: Math.max(...longitudes) };
}

/** @returns {MapPoint[][]} */
function possibleExclusions(bounds, classify) {
  const polygons = [];
  const cells = [{ ...bounds, depth: 0 }];
  let inspected = 0;
  while (cells.length && inspected++ < 12000) {
    const { south, north, west, east, depth } = cells.pop();
    const lat = (south + north) / 2, lng = (west + east) / 2;
    // Traveling along a meridian and then a parallel bounds the distance to any point in the cell.
    const radius = METRES_PER_DEGREE * ((north - south) / 2 +
      (east - west) / 2 * Math.cos(Math.min(Math.abs(south), Math.abs(north)) * Math.PI / 180));
    const result = classify({ lat, lng }, radius);
    if (result === 'excluded') {
      polygons.push([[south, west], [north, west], [north, east], [south, east]]);
    } else if (result === 'uncertain' && depth < 8 && radius > 20) {
      for (const [bottom, top] of [[south, lat], [lat, north]]) {
        for (const [left, right] of [[west, lng], [lng, east]]) {
          cells.push({ south: bottom, north: top, west: left, east: right, depth: depth + 1 });
        }
      }
    }
  }
  return polygons;
}

/** @returns {ClueRegion} */
function circleRegion(mode, center, meters) {
  return { mode, circles: [{ center, meters }] };
}

export function clueChangesField(question) {
  if (question.answer == null || question.vetoed || question.retired) return false;
  switch (question.type || 'radius') {
    case 'radius':
      return typeof question.answer === 'boolean';
    case 'thermometer':
      return ['hotter', 'colder'].includes(question.answer);
    case 'tentacles':
      return !!question.center && (question.answer === 'outside' || !!clueLandmark(question));
    case 'measuring':
      return ['closer', 'farther'].includes(question.answer) &&
        Number.isFinite(question.hunterDistance) && question.hunterDistance >= 0 &&
        question.geo?.complete === true && question.geo.features?.length > 0 &&
        question.geo.features.every(feature => !feature.path?.length);
    case 'matching':
      return !!(question.quadrantCenter || question.neighbourhoodId) &&
        ['same', 'different'].includes(question.answer?.choice);
    default:
      return false;
  }
}

export function clueLandmark(question) {
  if (question.type !== 'tentacles' || question.vetoed || question.retired ||
      typeof question.answer !== 'string') return undefined;
  return question.geo?.features?.find(feature => feature.id === question.answer);
}

function clipHalfPlane(polygon, side) {
  const clipped = [];
  for (let index = 0; index < polygon.length; index++) {
    const current = polygon[index], next = polygon[(index + 1) % polygon.length];
    const start = side(current), end = side(next);
    if (start >= 0) clipped.push(current);
    if ((start < 0 && end > 0) || (start > 0 && end < 0)) {
      const fraction = start / (start - end);
      clipped.push([current[0] + (next[0] - current[0]) * fraction,
        current[1] + (next[1] - current[1]) * fraction]);
    }
  }
  return clipped;
}

// Work in local metres, with longitude shortened by cos(latitude).
// This keeps the cut perpendicular in the Vancouver map rather than in degrees.
function bisectorSide(a, b) {
  const midLat = (a.lat + b.lat) / 2, midLng = (a.lng + b.lng) / 2;
  const eastScale = Math.cos(midLat * Math.PI / 180) ** 2;
  return ([lat, lng]) => (lat - midLat) * (b.lat - a.lat) +
    (lng - midLng) * (b.lng - a.lng) * eastScale;
}

function boxPolygon({south, west, north, east}) {
  return [[south,west],[north,west],[north,east],[south,east]];
}

/** @returns {ClueRegion[]} */
function tentacleRegions(question) {
  if (question.answer === 'outside') return [circleRegion('exclude', question.center, 1000)];

  const landmark = clueLandmark(question);
  if (!landmark) return [];
  // The possible area is inside the radar and on the reported pin's side of
  // each perpendicular bisector. Equal-distance points remain eligible.
  let region = circleOutline(question.center, 1000, true);
  for (const other of question.geo.features) {
    if (other.id === landmark.id) continue;
    region = clipHalfPlane(region, bisectorSide(other, landmark));
    if (region.length < 3) break;
  }
  return [{mode:'retain', polygons:region.length >= 3 ? [region] : []}];
}

/** @returns {ClueRegion[]} */
export function buildClueRegions(question, polygon) {
  if (!clueChangesField(question) || question.mapDisabled) return [];
  const { type = 'radius', center, answer, relation, meters, from, quadrantCenter, neighbourhoodId } = question;
  if (type === 'radius') {
    return center ? [circleRegion((relation === 'inside' ? answer : !answer) ? 'retain' : 'exclude', center, meters)] : [];
  }
  if (type === 'tentacles') return tentacleRegions(question);
  if (type === 'measuring') {
    return [{mode:answer === 'closer' ? 'retain' : 'exclude',
      circles:question.geo.features.map(center => ({center, meters:question.hunterDistance}))}];
  }
  const bounds = fieldBounds(polygon);
  if (!bounds) return [];
  if (type === 'thermometer') {
    if (!from || !center || (from.lat === center.lat && from.lng === center.lng)) return [];
    const side = bisectorSide(from, center);
    const excluded = clipHalfPlane(boxPolygon(bounds), answer === 'colder' ? side : point => -side(point));
    return excluded.length >= 3 ? [{mode:'exclude',polygons:[excluded]}] : [];
  }

  const same = answer.choice === 'same';
  if (quadrantCenter && /^[NS][EW]$/.test(question.hunterValue)) {
    const [vertical, horizontal] = question.hunterValue;
    const south = vertical === 'S' ? bounds.south : Math.max(bounds.south, quadrantCenter.lat);
    const north = vertical === 'N' ? bounds.north : Math.min(bounds.north, quadrantCenter.lat);
    const west = horizontal === 'W' ? bounds.west : Math.max(bounds.west, quadrantCenter.lng);
    const east = horizontal === 'E' ? bounds.east : Math.min(bounds.east, quadrantCenter.lng);
    return [{mode:same ? 'retain' : 'exclude',
      polygons:south < north && west < east ? [[[south,west],[north,west],[north,east],[south,east]]] : []}];
  }

  const regionIndex = NEIGHBOURHOODS.findIndex(region => region.id === neighbourhoodId);
  if (regionIndex < 0) return [];
  // Only this region and higher-priority overlaps can change membership.
  const edges = NEIGHBOURHOODS.slice(0, regionIndex + 1).flatMap(region =>
    region.polygons.flatMap(polygon => polygon.map(path => ({path, ...fieldBounds(path)}))));
  const polygons = possibleExclusions(bounds, (point, radius) => {
    const margin = radius * 1.05 + 1;
    const latDelta = margin / METRES_PER_DEGREE;
    const lngDelta = latDelta / Math.cos((Math.abs(point.lat) + latDelta) * Math.PI / 180);
    if (edges.some(edge => point.lat + latDelta >= edge.south && point.lat - latDelta <= edge.north &&
        point.lng + lngDelta >= edge.west && point.lng - lngDelta <= edge.east &&
        distanceToFeature(point, edge) <= margin)) return 'uncertain';
    const inside = neighbourhoodAt(point)?.id === neighbourhoodId;
    return inside === same ? 'retained' : 'excluded';
  });
  return [{mode:'exclude',polygons}];
}

/** @returns {MapPoint[]} */
export function circleOutline(center, metres, retain) {
  const steps = 72;
  const distance = (retain ? metres / Math.cos(Math.PI / steps) + 1 : metres) / 6371000;
  const radians = Math.PI / 180;
  const latitude = center.lat * radians, longitude = center.lng * radians;
  return Array.from({ length: steps }, (_, index) => {
    const bearing = index * 2 * Math.PI / steps;
    const lat = Math.asin(Math.sin(latitude) * Math.cos(distance) +
      Math.cos(latitude) * Math.sin(distance) * Math.cos(bearing));
    const lng = longitude + Math.atan2(Math.sin(bearing) * Math.sin(distance) * Math.cos(latitude),
      Math.cos(distance) - Math.sin(latitude) * Math.sin(lat));
    return [lat / radians, lng / radians];
  });
}

export function fieldMaskMarkup({ prefix, field, clues, edits, width, height, project }) {
  const rect = color => `<rect width="${width}" height="${height}" fill="${color}"/>`;
  const polygonPath = polygon => polygon.map((point, index) => {
    const { x, y } = project(point);
    return `${index ? 'L' : 'M'}${x} ${y}`;
  }).join('') + 'Z';
  const path = (d, fill = 'black') => `<path d="${d}" fill="${fill}"/>`;
  const mask = (id, contents) => `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">${contents}</mask>`;
  const clip = (id, contents) => `<clipPath id="${id}">${contents}</clipPath>`;
  const starting = `${prefix}-start`, remaining = `${prefix}-remaining`, excluded = `${prefix}-excluded`;
  let definitions = clip(starting, path(polygonPath(field)));
  const layers = [];
  clues.forEach((region, index) => {
    const polygons = region.polygons || [];
    if (region.mode === 'exclude' && !polygons.length && !region.circles?.length) return;
    const id = `${prefix}-clue-${index}`;
    const shape = [...polygons, ...(region.circles || []).map(circle => circle.outline ||
      circleOutline(circle.center, circle.meters, region.mode === 'retain'))].map(polygonPath).join('');
    const retain = region.mode === 'retain';
    definitions += retain ? clip(id, path(shape)) : mask(id, rect('white') + path(shape));
    layers.push(retain ? `<g clip-path="url(#${id})">` : `<g mask="url(#${id})">`);
  });
  const render = (outside, inside) => rect(outside) + `<g clip-path="url(#${starting})">` +
    layers.join('') + rect(inside) + '</g>'.repeat(layers.length) +
    edits.map(edit => path(polygonPath(edit.polygon), edit.mode === 'restore' ? inside : outside)).join('') +
    '</g>';
  definitions += mask(remaining, render('black', 'white')) + mask(excluded, render('white', 'black'));
  definitions += `<pattern id="${prefix}-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0V9" stroke="#253e39" stroke-width="2"/></pattern>`;
  let boundary = '';
  if (layers.length || edits.length) {
    // Grow the final remaining mask by two screen pixels, then keep only
    // the strip inside the crossed-out field. Restorations follow the same edge.
    const expand = `${prefix}-expand-boundary`;
    definitions += `<filter id="${expand}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><feMorphology operator="dilate" radius="2"/></filter>`;
    boundary = `<g clip-path="url(#${starting})" mask="url(#${excluded})" opacity=".9"><g filter="url(#${expand})"><g mask="url(#${remaining})">${rect('#203d34')}</g></g></g>`;
  }
  return `<defs>${definitions}</defs><rect width="${width}" height="${height}" fill="#253e39" opacity=".22" mask="url(#${excluded})"/><g clip-path="url(#${starting})"><rect width="${width}" height="${height}" fill="url(#${prefix}-hatch)" opacity=".14" mask="url(#${excluded})"/></g><rect width="${width}" height="${height}" fill="#51ad89" opacity=".14" mask="url(#${remaining})"/>${boundary}`;
}
