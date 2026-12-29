import GUI from 'lil-gui';
import { FEATURES } from '../config.js';
const $ = id => document.getElementById(id);
export function createHud() {
  const gui = new GUI({ title: 'Debug' });
  for (const k of Object.keys(FEATURES))
    gui.add(FEATURES, k).name(k.replace(/[A-Z]/g, m => ' ' + m.toLowerCase())).listen()
       .onFinishChange(() => document.activeElement.blur());
  gui.close();
  let frames = 0, since = performance.now();
  return { update(car, biomeName, transition, weatherState, units = 'kmh') {
    frames++;
    const now = performance.now();
    if (now - since > 500) { $('fps').textContent = Math.round(frames * 1000 / (now - since)) + ' FPS'; frames = 0; since = now; }
    $('dash').style.display = FEATURES.speedometer ? '' : 'none';
    const speed = Math.abs(car.speed) * (units === 'mph' ? 2.236936 : 3.6);
    $('speed').textContent = Math.round(speed);
    $('speed-unit').textContent = units === 'mph' ? 'mph' : 'km/h';
    $('gear').textContent = `${car.gear < 0 ? 'R' : 'Gear ' + car.gear}, ${Math.round(car.rpm/100)*100} rpm`;
    $('surface').textContent = car.surface || 'air';
    $('biome').textContent = biomeName || '';
    const progress=$('biome-transition');
    if(progress) progress.textContent = transition?.active ? `TRANSITION ${transition.fromName.toUpperCase()} → ${transition.toName.toUpperCase()} ${Math.round(transition.blend*100)}%` : transition ? `NEXT BIOME IN ${Math.ceil(transition.remaining)}s` : '';
    const weather=$('weather'); if(weatherState&&weather) weather.textContent=`${weatherState.time} · ${weatherState.type.toUpperCase()}${weatherState.headlights?' · HEADLIGHTS':''}`;
  } };
}
