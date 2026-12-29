const keys = new Set(), pressed = new Set();
addEventListener('keydown', e => {
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (!e.repeat) pressed.add(e.code);
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const prev = [];
export function readInput(useGamepad, layout = 'wasd') {
  const k = (...c) => c.some(x => keys.has(x)) ? 1 : 0, hit = c => pressed.has(c);
  const codes = layout === 'arrows'
    ? { forward:'ArrowUp', back:'ArrowDown', left:'ArrowLeft', right:'ArrowRight' }
    : { forward:'KeyW', back:'KeyS', left:'KeyA', right:'KeyD' };
  const i = { throttle:k(codes.forward), brake:k(codes.back),
    steer:k(codes.left)-k(codes.right), handbrake:!!k('Space'),
    reset:hit('KeyR'), camera:hit('KeyC'), biomeTransition:hit('KeyB'), nextWeather:hit('KeyV'), advanceTime:hit('KeyT'), up:hit('KeyE'), down:hit('KeyQ') };
  const pads = useGamepad ? navigator.getGamepads?.() : null;
  let p = null;
  if (pads) for (let n=0;n<pads.length;n++) if (pads[n]?.mapping === 'standard') { p=pads[n]; break; }
  if (p) {
    const x = p.axes[0], b = n => p.buttons[n]?.value ?? 0, edge = n => b(n) > 0.5 && !prev[n];
    if (Math.abs(x) > 0.12) i.steer = -Math.sign(x) * (Math.abs(x) - 0.12) / 0.88;
    i.throttle = Math.max(i.throttle, b(7)); i.brake = Math.max(i.brake, b(6));
    i.handbrake ||= b(0) > 0.5;
    i.camera ||= edge(3); i.reset ||= edge(8); i.down ||= edge(4); i.up ||= edge(5);
    p.buttons.forEach((v, n) => prev[n] = v.value > 0.5);
  }
  pressed.clear();
  return i;
}
