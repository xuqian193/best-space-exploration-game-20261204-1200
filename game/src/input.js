// Keyboard + mouse input. Tracks held keys, click positions and one-shot
// key presses (consumed by the game loop each frame).
export function createInput() {
  return {
    up: false, down: false, left: false, right: false,
    mouse: { x: 0, y: 0, clicked: false, cx: 0, cy: 0 },
    pressed: new Set(), // keys pressed since last consume
    anyKey: false,
  };
}

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

export function attachInput(input, canvas) {
  const down = (e) => {
    if (e.code === 'Tab') e.preventDefault();
    const dir = KEYMAP[e.code];
    if (dir) { input[dir] = true; e.preventDefault(); }
    if (!e.repeat) {
      input.pressed.add(e.code);
      input.anyKey = true;
    }
  };
  const up = (e) => {
    const dir = KEYMAP[e.code];
    if (dir) input[dir] = false;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    input.mouse.x = ((e.clientX - r.left) / r.width) * 1280;
    input.mouse.y = ((e.clientY - r.top) / r.height) * 720;
  });
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    input.mouse.x = ((e.clientX - r.left) / r.width) * 1280;
    input.mouse.y = ((e.clientY - r.top) / r.height) * 720;
    input.mouse.clicked = true;
    input.mouse.cx = input.mouse.x;
    input.mouse.cy = input.mouse.y;
  });
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
  };
}

// Was this key pressed since the last frame? Consumes it.
export function wasPressed(input, code) {
  if (input.pressed.has(code)) {
    input.pressed.delete(code);
    return true;
  }
  return false;
}

export function consumeClick(input) {
  if (input.mouse.clicked) {
    input.mouse.clicked = false;
    return { x: input.mouse.cx, y: input.mouse.cy };
  }
  return null;
}

export function endFrame(input) {
  input.pressed.clear();
  input.mouse.clicked = false;
  input.anyKey = false;
}
