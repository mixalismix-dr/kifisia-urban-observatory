// Athens Transit paths are [lat, lon]. MapLibre uses [lon, lat].
export const validPoint = ([x,y] = []) => Number.isFinite(x) && Number.isFinite(y)
  && x > 22 && x < 25 && y > 37 && y < 39;
export const pathPoints = path => (Array.isArray(path) ? path : [])
  .filter(Array.isArray).map(([lat,lon]) => [lon,lat]).filter(validPoint);
export const distance = (a,b) => Math.hypot((b[0]-a[0])*87700,(b[1]-a[1])*111000);
export const mix = (a,b,t) => a.map((v,i) => v+(b[i]-v)*t);
export const turn = (a,b,t) => a + ((b-a+540)%360-180)*t;

export function vehiclePose(vehicle, now) {
  const { position:p, motion:m } = vehicle;
  const age = Math.max(0,now-p.at);
  const fixed = { coordinate:[p.lon,p.lat], bearing:p.bearing ?? 0, speed:null };
  if (m?.speed === 0 || vehicle.at_terminus) return {...fixed,speed:0};
  if (!m?.path?.length) return fixed;
  const path = pathPoints(m.path);
  if (!path.length || distance(fixed.coordinate,path[0]) > 120) return fixed;
  let speed = m.speed;
  let metres;
  if (m.knots?.length) {
    // M1 repeats distances during station dwell. Never advance past the final knot.
    path.push(...pathPoints(m.path_beyond));
    const i = m.knots.findIndex(([,at]) => at > now);
    if (i === 0) return fixed;
    if (i === -1) {
      metres = m.knots.at(-1)[0];
      speed = null;
    } else {
      const [s,t] = m.knots[i-1], [end,until] = m.knots[i];
      speed = (end-s)/(until-t);
      metres = s + speed*(now-t);
    }
  } else {
    if (!Number.isFinite(speed) || speed <= 0) return fixed;
    // Limit extrapolation to the current segment and never cross an unconfirmed stop.
    metres = speed*Math.min(age,90);
    if (age > 90) speed = null;
  }
  if (!Number.isFinite(metres) || metres < 0 || speed > 45) return fixed;
  let bearing = fixed.bearing;
  for (let i=1; i<path.length; i++) {
    const a=path[i-1], b=path[i], segment=distance(a,b);
    if (!segment) continue;
    bearing = (Math.atan2((b[0]-a[0])*87700,(b[1]-a[1])*111000)*180/Math.PI+360)%360;
    if (metres <= segment) return { coordinate:mix(a,b,metres/segment), bearing, speed };
    metres -= segment;
  }
  return { coordinate:path.at(-1), bearing, speed:null };
}
