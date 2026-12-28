const clamp01 = v => Math.max(0, Math.min(1, v));

export function createAudioSystem() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return { update(){}, dispose(){} };
  const context = new Audio();
  const master = context.createGain();
  master.gain.value = 0.42;
  master.connect(context.destination);

  const engineFilter = context.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 520;
  const engineGain = context.createGain();
  engineGain.gain.value = 0;
  engineFilter.connect(engineGain).connect(master);
  const engine = context.createOscillator();
  engine.type = 'sawtooth';
  engine.frequency.value = 28;
  engine.connect(engineFilter);
  const engineHarmonic = context.createOscillator();
  const harmonicGain = context.createGain();
  engineHarmonic.type = 'triangle';
  engineHarmonic.frequency.value = 56;
  harmonicGain.gain.value = 0.16;
  engineHarmonic.connect(harmonicGain).connect(engineFilter);
  engine.start();
  engineHarmonic.start();

  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  function noiseChannel(type, frequency, q = 0.7) {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(master);
    source.start();
    return { source, filter, gain };
  }
  const tires = noiseChannel('bandpass', 950, 0.8);
  const wind = noiseChannel('lowpass', 520);
  const weather = noiseChannel('bandpass', 1500, 0.35);
  let unlocked = false, disposed = false;
  const unlock = () => {
    if (unlocked || disposed) return;
    unlocked = true;
    context.resume().catch(() => { unlocked = false; });
  };
  window.addEventListener('pointerdown', unlock, { passive:true });
  window.addEventListener('keydown', unlock);
  const smooth = (param, value, time = 0.045) => {
    param.setTargetAtTime(value, context.currentTime, time);
  };

  function update(car, weatherState, enabled = true, weatherEnabled = true) {
    if (disposed || !unlocked) return;
    const active = enabled ? 1 : 0;
    const speed = Math.abs(car.speed);
    const rpm = Math.max(700, car.rpm || 850);
    const throttleLoad = 0.035 + clamp01(car.load ?? 0) * 0.24 + clamp01((rpm - 850) / 5000) * 0.08;
    const engineHz = Math.max(24, Math.min(230, rpm / 30));
    smooth(engine.frequency, engineHz);
    smooth(engineHarmonic.frequency, engineHz * 2);
    smooth(engineFilter.frequency, 380 + rpm * 0.105);
    smooth(engineGain.gain, active * (0.035 + throttleLoad) * (0.72 + clamp01(speed / 18) * 0.28));

    const moving = clamp01(speed / 3.5);
    const roughness = car.surface === 'rock' ? 0.58 : car.surface === 'sand' ? 0.42 :
      car.surface === 'mud' ? 0.34 : car.surface === 'grass' ? 0.2 :
      car.surface === 'ice' ? 0.12 : 0.08;
    smooth(tires.filter.frequency, car.surface === 'ice' ? 1450 : 780 + roughness * 900);
    smooth(tires.gain.gain, active * moving * roughness * clamp01(speed / 16) * 0.12);
    smooth(wind.filter.frequency, 260 + Math.min(speed, 55) * 13);
    smooth(wind.gain.gain, active * clamp01(speed / 42) * 0.105);

    const type = weatherState?.type || 'clear';
    const weatherGain = type === 'rain' ? 0.075 : type === 'snow' ? 0.026 :
      type === 'sandstorm' ? 0.09 : 0;
    const weatherHz = type === 'rain' ? 2300 : type === 'snow' ? 1050 : 420;
    smooth(weather.filter.frequency, weatherHz);
    smooth(weather.gain.gain, active * (weatherEnabled ? weatherGain : 0));
  }

  return {
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      engine.stop(); engineHarmonic.stop();
      for (const channel of [tires, wind, weather]) channel.source.stop();
      context.close();
    }
  };
}
