import RAPIER from 'rapier';
import { CONFIG as C } from '../config.js';
export async function createWorld() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = C.step;
  const h = C.terrain.groundSize / 2;
  world.createCollider(RAPIER.ColliderDesc.cuboid(h, 1, h).setTranslation(0, -1, 0));
  return { RAPIER, world };
}
