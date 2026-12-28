import RAPIER from 'rapier';
import { CONFIG as C } from '../config.js';
export async function createWorld() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = C.step;
  return { RAPIER, world };
}
