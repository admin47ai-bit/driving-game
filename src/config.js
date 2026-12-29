// Every tuning number lives here. Units: metres, kilograms, seconds.
export const FEATURES = { engineAndGears:true, automaticGearbox:true, brakes:true, handbrake:true,
  speedSensitiveSteering:true, weightTransfer:true, airDrag:true, independentSuspension:true,
  gamepad:true, cockpitCamera:false, speedometer:true, carModel:true, shadows:true,
  terrainStreaming:true, floatingOrigin:true, surfaceEffects:true, biomeProps:true, biomeEnvironment:true, biomeTerrain:true, visibleTrail:true, biomeTransitions:true, dayNightCycle:true, headlights:true, weatherEffects:true, weatherGrip:true, audioSystem:true, snowProceduralNoise:true, proceduralNormalMaps:true, materialRoughness:true, ambientOcclusion:true, hdriEnvironment:true };
export const CONFIG = {
  environment: { toneMappingExposure:0.9, sunIntensity:2.4, hemiIntensity:0.55, sunAzimuth:15, sunElevation:10, sunDistance:90, environmentIntensity:0.9, skyRadius:900, skyTint:0.28, nightSkyBrightness:0.35 },
  step: 1/120, maxStepsPerFrame: 8, maxPixelRatio: 1.5,
  terrain: { chunkSize:160, cells:20, loadRadius:2, seed:41721, rebaseDistance:320,
            hillAmplitude:7.5, trailWidth:7.5, trailStrength:0.98, biomeLength:1800, biomeBlend:100, snowNoiseBlend:1, snowNearRowStep:0.4, snowNearPointStep:0.15, snowFarRowStep:3.2, snowFarPointStep:1.6, snowPieceSize:40, snowNormalTile:2.5, roadNormalTileX:6.4, roadNormalTileZ:9.6, snowRoughness:0.8, trackRoughness:0.5, iceRoughness:0.08, rockRoughness:0.9, roadRoughness:0.9, grip:1.1,
            surfaces:{ grass:{grip:1.0,rolling:1.0}, sand:{grip:0.58,rolling:3.2}, ice:{grip:0.22,rolling:0.35}, mud:{grip:0.48,rolling:2.5}, rock:{grip:0.82,rolling:1.5} } },
  car: { mass: 1300, half: [0.9, 0.35, 2.1], comHeight: -0.3, inertia: [2000, 2300, 700],
         track: 1.66, wheelbaseFront: 1.35, wheelbaseRear: -1.35, mountY: -0.1, wheelRadius: 0.35 },
  suspension: { rest: 0.35, travel: 0.22, stiffness: 28, compression: 3.2, relaxation: 4.2, maxForce: 30000,
                rigidStiffness: 120, rollMomentHeight: 0.35 },
  tyre: { sideStiffness: 1.0, handbrakeRearGrip: 0.6, handbrakeRearSide: 0.4 },
  engine: { peakTorque: 260, peakRpm: 4200, falloff: 5500, idle: 850, redline: 6500, efficiency: 0.85,
            gears: [3.5, 2.1, 1.45, 1.1, 0.85], reverse: 3.2, final: 3.7, shiftUp: 5800, shiftDown: 2400,
            shiftDelay: 0.6, engineBrake: 600 },
  brakes: { force: 12000, frontShare: 0.62, handbrakeForce: 5000 },
  steering: { maxAngle: 0.58, highSpeedAngle: 0.09, fullEffectSpeed: 40, rate: 2.2 },
  drag: { airDensity: 1.22, cd: 0.32, area: 2.2, rolling: 0.015 },
  camera: { distance: 7, height: 2.6, stiffness: 6, cockpit: [0.35, 0.78, -0.25] },
};
