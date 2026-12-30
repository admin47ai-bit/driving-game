import { CONFIG as C, FEATURES as F } from '../config.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export function rotate(v, q) {   // rotate vector v by quaternion q
  const tx = 2*(q.y*v.z - q.z*v.y), ty = 2*(q.z*v.x - q.x*v.z), tz = 2*(q.x*v.y - q.y*v.x);
  return { x: v.x + q.w*tx + q.y*tz - q.z*ty, y: v.y + q.w*ty + q.z*tx - q.x*tz, z: v.z + q.w*tz + q.x*ty - q.y*tx };
}
export function createCar({ RAPIER, world }) {
  const c = C.car, [hx, hy, hz] = c.half;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.9, 0).setCanSleep(false));
  world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setDensity(0), body);
  body.setAdditionalMassProperties(c.mass, { x:0, y:c.comHeight, z:0 },
    { x:c.inertia[0], y:c.inertia[1], z:c.inertia[2] }, { x:0, y:0, z:0, w:1 }, true);
  const ctl = world.createVehicleController(body);
  ctl.indexUpAxis = 1; ctl.setIndexForwardAxis = 2;
  // wheel order: front-left, front-right, rear-left, rear-right (+x is the car's left)
  for (const [x, z] of [[1,c.wheelbaseFront],[-1,c.wheelbaseFront],[1,c.wheelbaseRear],[-1,c.wheelbaseRear]])
    ctl.addWheel({ x: x*c.track/2, y: c.mountY, z }, { x:0, y:-1, z:0 }, { x:-1, y:0, z:0 }, C.suspension.rest, c.wheelRadius);

  const wheelSurfaces = new Array(4);
  const car = { body, ctl, gear: 1, rpm: C.engine.idle, steer: 0, speed: 0, shiftWait: 0 };

  car.reset = (groundHeight = 0) => {
    const p = body.translation(), f = rotate({ x:0, y:0, z:1 }, body.rotation()), yaw = Math.atan2(f.x, f.z);
    body.setTranslation({ x:p.x, y:groundHeight + 0.9, z:p.z }, true);
    body.setRotation({ x:0, y:Math.sin(yaw/2), z:0, w:Math.cos(yaw/2) }, true);
    body.setLinvel({ x:0, y:0, z:0 }, true); body.setAngvel({ x:0, y:0, z:0 }, true);
    car.gear = 1; car.steer = 0;
  };

  car.update = (input, dt, terrain) => {
    const e = C.engine, s = C.suspension, o = C.offroad, q = body.rotation(), v = body.linvel();
    const offroad = F.offroadHandling;
    const fwd = rotate({ x:0, y:0, z:1 }, q);
    const speed = car.speed = v.x*fwd.x + v.y*fwd.y + v.z*fwd.z;

    // S brakes while rolling forward and becomes the reverse accelerator once stopped (W mirrors it)
    let gas = input.throttle, brake = input.brake;
    if (car.gear > 0 && input.brake > 0 && speed < 0.5 && !input.throttle) car.gear = -1;
    if (car.gear < 0 && input.throttle > 0 && speed > -0.5) car.gear = 1;
    if (car.gear < 0) { gas = input.brake; brake = input.throttle; }
    car.load = gas;

    let ratio = (car.gear < 0 ? e.reverse : (!F.engineAndGears ? e.gears[1] : e.gears[car.gear - 1])) * e.final;
    const wheelRpm = Math.abs(speed) / (2*Math.PI*c.wheelRadius) * 60;
    car.shiftWait -= dt;
    if (car.gear > 0 && F.engineAndGears) {
      let to = car.gear;
      if (!F.automaticGearbox) to += (input.up ? 1 : 0) - (input.down ? 1 : 0);
      else if (car.shiftWait <= 0) {
        if (car.rpm > e.shiftUp && gas > 0) to++;
        else if (car.rpm < e.shiftDown) to--;
      }
      to = clamp(to, 1, e.gears.length);
      if (to !== car.gear) {
        car.gear = to; car.shiftWait = e.shiftDelay;
        ratio = e.gears[car.gear - 1] * e.final;
      }
    }
    // below about 2500 rpm the clutch slips, so the engine can rev while the car is slow
    car.rpm = clamp(Math.max(wheelRpm * ratio, e.idle + gas * 1700), e.idle, e.redline + 200);
    const torque = e.peakTorque * Math.max(0.3, 1 - ((car.rpm - e.peakRpm) / e.falloff) ** 2);
    const limited = wheelRpm * ratio >= e.redline;
    const drive = limited ? 0 : gas * torque * ratio * e.efficiency / c.wheelRadius * (car.gear < 0 ? -1 : 1);

    const amount = F.speedSensitiveSteering ? clamp(Math.abs(speed) / C.steering.fullEffectSpeed, 0, 1) : 0;
    const target = input.steer * (C.steering.maxAngle + (C.steering.highSpeedAngle - C.steering.maxAngle) * amount);
    car.steer += clamp(target - car.steer, -C.steering.rate*dt, C.steering.rate*dt);

    const hand = F.handbrake && input.handbrake;
    const engineBrake = F.engineAndGears && gas === 0 && Math.abs(speed) > 1 ? C.engine.engineBrake : 0;
    let rollingScale = 0, surfaceWheels = 0;
    for (let i = 0; i < 4; i++) {
      const contact = ctl.wheelIsInContact(i) ? ctl.wheelContactPoint(i) : null;
      const surface = contact && terrain ? terrain.surfaceAt(contact.x + terrain.origin.x, contact.z + terrain.origin.z) : null;
      wheelSurfaces[i] = surface;
      if (surface) { rollingScale += surface.rolling; surfaceWheels++; }
      const rear = i > 1, share = rear ? 1 - C.brakes.frontShare : C.brakes.frontShare;
      let stop = F.brakes ? brake * C.brakes.force * share / 2 : 0;
      if (rear) stop += engineBrake / 2 + (hand ? C.brakes.handbrakeForce / 2 : 0);
      if (gas === 0 && brake === 0 && Math.abs(speed) < 0.3) stop = 300;   // hold still
      const engine = rear && !hand && stop === 0 ? drive / 2 : 0;
      ctl.setWheelEngineForce(i, engine);
      ctl.setWheelBrake(i, stop * dt);                                     // Rapier takes brake as an impulse
      ctl.setWheelSteering(i, rear ? 0 : car.steer);
      ctl.setWheelFrictionSlip(i, C.terrain.grip * (surface?.grip ?? 1) * (offroad ? o.grip : 1) * (rear && hand ? C.tyre.handbrakeRearGrip : 1));
      ctl.setWheelSideFrictionStiffness(i, C.tyre.sideStiffness * (offroad ? o.sideStiffness : 1) * (rear && hand ? C.tyre.handbrakeRearSide : 1));
      const k = F.independentSuspension ? 1 : s.rigidStiffness / s.stiffness;
      const sink = surface?.sink ?? (surface?.name === 'sand' ? 0.72 : surface?.name === 'mud' ? 0.62 : 1);
      ctl.setWheelSuspensionStiffness(i, s.stiffness * k * sink * (offroad ? o.suspensionStiffness : 1));
      ctl.setWheelSuspensionCompression(i, s.compression * Math.sqrt(k) * (offroad ? o.suspensionCompression : 1));
      ctl.setWheelSuspensionRelaxation(i, s.relaxation * Math.sqrt(k) * (offroad ? o.suspensionRelaxation : 1));
      ctl.setWheelMaxSuspensionTravel(i, (offroad ? o.suspensionTravel : s.travel) + (surface?.travel ?? (surface?.name === 'sand' ? 0.08 : surface?.name === 'mud' ? 0.12 : 0)));
      ctl.setWheelMaxSuspensionForce(i, offroad ? o.maxSuspensionForce : s.maxForce);
    }

    const mag = Math.hypot(v.x, v.y, v.z);
    let grounded = 0;
    for (let i = 0; i < 4; i++) grounded += ctl.wheelIsInContact(i) ? 1 : 0;
    let resist = F.airDrag ? 0.5 * C.drag.airDensity * C.drag.cd * C.drag.area * mag : 0;   // N per (m/s)
    if (grounded && mag > 0.5) resist += C.drag.rolling * c.mass * 9.81 * (surfaceWheels ? rollingScale / surfaceWheels : 1) / mag;
    body.applyImpulse({ x:-v.x*resist*dt, y:0, z:-v.z*resist*dt }, true);

    // Rapier damps body roll heavily, so add part of the cornering roll moment back
    if (F.weightTransfer && grounded === 4) {
      const lateral = body.angvel().y * speed;                             // centripetal accel, + = turning left
      const t = c.mass * clamp(lateral, -10, 10) * s.rollMomentHeight * dt;
      body.applyTorqueImpulse({ x: fwd.x*t, y: fwd.y*t, z: fwd.z*t }, true);
    }
    car.surface = wheelSurfaces.find(Boolean)?.name ?? 'air';
    ctl.updateVehicle(dt);
  };
  return car;
}
