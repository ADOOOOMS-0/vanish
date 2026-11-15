import NEIGHBOURHOODS from './neighbourhood-data.mjs';

export { NEIGHBOURHOODS };

export function insidePath(point, path) {
  let inside = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const [latA, lngA] = path[i], [latB, lngB] = path[j];
    if ((latA > point.lat) !== (latB > point.lat) &&
      point.lng < (lngB - lngA) * (point.lat - latA) / (latB - latA) + lngA) inside = !inside;
  }
  return inside;
}

export function neighbourhoodAt(point) {
  return NEIGHBOURHOODS.find(region => region.polygons.some(([outer, ...holes]) =>
    insidePath(point, outer) && !holes.some(hole => insidePath(point, hole))));
}
