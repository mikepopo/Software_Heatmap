(() => {
  'use strict';

  const panel = document.getElementById('forest-walk');
  const launch = document.getElementById('forest-walk-open');
  const canvas = panel.querySelector('canvas');
  const content = panel.closest('.forest-content');
  const orchard = document.getElementById('forest-trees');
  const close = document.getElementById('forest-walk-close');
  const place = document.getElementById('forest-walk-place');
  const action = document.getElementById('forest-walk-action');
  const detail = document.getElementById('forest-walk-detail');
  const status = document.getElementById('forest-walk-status');
  const movement = panel.querySelector('.forest-walk-move');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const keys = new Set();
  const touchKeys = new Map();
  const moveKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  const lookKeys = new Set(['KeyI', 'KeyJ', 'KeyK', 'KeyL']);
  const coarsePointer = window.matchMedia('(any-pointer: coarse)');

  const doorZ = 2.65;
  const doorHalfWidth = .84;
  const radius = .23;
  const eyeHeight = 1.63;
  const spawn = { x: 0, z: 9.3, yaw: 0, pitch: .07 };
  const world = { ...spawn };
  let active = false;
  let starting = false;
  let engine;
  let frame;
  let drag;
  let lastTime;
  let lastDraw;
  let step = 0;
  let orchardChanged = true;
  let sizeChanged = true;
  let inspectionUntil = 0;
  let plotKey = '';
  let trees = [];
  let nearbyTrees = new Map();
  let maxX = 29;
  let maxZ = 38;

  const palettes = {
    pine:      ['cone', 0x2c5539, 0x4d7043],
    cherry:    ['round', 0xcc8797, 0xe7b3b9],
    hydrangea: ['round', 0x8589b7, 0xbfb0d6],
    maple:     ['round', 0xc88943, 0xeab858],
    birch:     ['round', 0x8ca75f, 0xb9c87a, 0xd9d1af],
    willow:    ['willow', 0x5f823e, 0x8eaa56],
    flame:     ['round', 0xa34c37, 0xe08253],
    ginkgo:    ['round', 0xc99b32, 0xedc358],
    star:      ['round', 0x56745f, 0xe7d78a],
    snowfir:   ['cone', 0x6f8f85, 0xcad8cd],
    jacaranda: ['round', 0x796fae, 0xa69bcf],
    banyan:    ['round', 0x356c50, 0x679365],
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const cell = (x, z) => Math.floor(x / 4) + ',' + Math.floor(z / 4);
  const walls = [
    [-3.62, 3.62, -2.77, -2.53],
    [-3.62, -3.38, -2.77, 2.77],
    [3.38, 3.62, -2.77, 2.77],
    [-3.62, -doorHalfWidth, 2.53, 2.77],
    [doorHalfWidth, 3.62, 2.53, 2.77],
    [-3.22, -1.74, -2.36, -.11], // Bed
    [1.35, 3.26, -1.98, -.84], // Table
    [1.72, 2.5, -.42, .25], // Stool
    [-3.24, -1.74, 1.43, 2.48], // Bench
    [.6, 3.32, -2.56, -2.17], // Shelf
  ];

  function obstructed(x, z) {
    if (x < -10.4 || x > maxX || z < -12 || z > maxZ) return true;
    if (walls.some(([left, right, back, front]) =>
      x > left - radius && x < right + radius && z > back - radius && z < front + radius)) return true;
    const col = Math.floor(x / 4);
    const row = Math.floor(z / 4);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = nearbyTrees.get((col + dx) + ',' + (row + dz)) ?? [];
        if (bucket.some(tree => Math.hypot(tree.x - x, tree.z - z) < tree.trunk + radius)) return true;
      }
    }
    return false;
  }

  function snapshot() {
    return [...orchard.querySelectorAll('[data-walk-slot]')].map(button => {
      const [col, row] = button.dataset.walkSlot.split(',').map(Number);
      return {
        x: (col - 2) * 4.25 + 6.3 + (row % 2) * .35,
        z: row * 4.3 + 8.6,
        trunk: .28,
        species: button.dataset.walkSpecies,
        label: button.title,
        seed: (col * 67 + row * 17) % 77 / 77,
      };
    });
  }

  function updateOrchard() {
    orchardChanged = false;
    const next = snapshot();
    const nextKey = JSON.stringify(next);
    if (plotKey === nextKey) return;
    plotKey = nextKey;
    trees = next;
    maxX = trees.reduce((edge, tree) => Math.max(edge, tree.x + 8), 29);
    maxZ = trees.reduce((edge, tree) => Math.max(edge, tree.z + 9), 38);
    nearbyTrees = new Map();
    for (const tree of trees) {
      const id = cell(tree.x, tree.z);
      if (!nearbyTrees.has(id)) nearbyTrees.set(id, []);
      nearbyTrees.get(id).push(tree);
    }
    world.x = clamp(world.x, -10.4, maxX);
    world.z = clamp(world.z, -12, maxZ);
    for (const [x, z] of [[world.x + .7, world.z], [world.x - .7, world.z],
      [world.x, world.z + .7], [world.x, world.z - .7], [spawn.x, spawn.z]]) {
      if (!obstructed(world.x, world.z)) break;
      if (!obstructed(x, z)) Object.assign(world, { x, z });
    }
    engine.populate(trees, maxX, maxZ);
  }

  function isInside() {
    return Math.abs(world.x) < 3.5 && world.z > -2.65 && world.z < doorZ;
  }

  function findPrompt() {
    if (Math.abs(world.x) < 1.35 && Math.abs(world.z - doorZ) < 1.65) {
      return { type: 'door', label: isInside() ? '走出木屋' : '进入木屋' };
    }
    if (isInside()) return null;
    const fx = -Math.sin(world.yaw);
    const fz = -Math.cos(world.yaw);
    const col = Math.floor(world.x / 4);
    const row = Math.floor(world.z / 4);
    let best;
    let bestScore = 0;
    for (let x = col - 2; x <= col + 2; x++) {
      for (let z = row - 2; z <= row + 2; z++) {
        for (const tree of nearbyTrees.get(x + ',' + z) ?? []) {
          const dx = tree.x - world.x;
          const dz = tree.z - world.z;
          const distance = Math.hypot(dx, dz);
          const facing = (dx * fx + dz * fz) / distance;
          const score = facing - distance * .025;
          if (distance < 5.5 && facing > .93 && score > bestScore) {
            best = tree;
            bestScore = score;
          }
        }
      }
    }
    return best ? { type: 'tree', label: '查看任务', tree: best } : null;
  }

  function interact() {
    if (!engine || !active) return;
    const prompt = findPrompt();
    if (!prompt) return;
    if (prompt.type === 'door') {
      const inside = isInside();
      Object.assign(world, { x: 0, z: doorZ + (inside ? .8 : -.8), yaw: inside ? Math.PI : 0, pitch: 0 });
      inspectionUntil = 0;
    } else {
      detail.textContent = prompt.tree.label;
      inspectionUntil = performance.now() + 5500;
      detail.hidden = false;
    }
    canvas.focus({ preventScroll: true });
  }

  function render(time) {
    if (!active || !engine) return;
    const dirty = orchardChanged || sizeChanged;
    if (orchardChanged) updateOrchard();
    if (sizeChanged) {
      engine.resize();
      sizeChanged = false;
    }
    const dt = Math.min((time - (lastTime ?? time)) / 1000, .15);
    lastTime = time;
    const touchHeld = [...touchKeys.values()];
    const down = (key, alternate) => Number(keys.has(key) || keys.has(alternate) || touchHeld.includes(key));
    world.yaw += (down('KeyJ') - down('KeyL')) * dt * 1.7;
    world.pitch = clamp(world.pitch + (down('KeyI') - down('KeyK')) * dt * 1.2, -1.30, 1.30);
    const forward = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown');
    const right = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft');
    const length = Math.hypot(right, forward);
    let distance = 0;
    if (length && dt) {
      const steps = Math.ceil(dt / .033);
      const running = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const speed = dt * (isInside() ? 2.35 : running ? 5.5 : 3.5) / (length * steps);
      const x = (Math.cos(world.yaw) * right - Math.sin(world.yaw) * forward) * speed;
      const z = (-Math.sin(world.yaw) * right - Math.cos(world.yaw) * forward) * speed;
      const previousX = world.x;
      const previousZ = world.z;
      for (let index = 0; index < steps; index++) {
        if (!obstructed(world.x + x, world.z)) world.x += x;
        if (!obstructed(world.x, world.z + z)) world.z += z;
      }
      distance = Math.hypot(world.x - previousX, world.z - previousZ);
      step += distance * 4.7;
    }
    const sway = !motion.matches && distance ? Math.sin(step) : 0;
    if (dirty || !lastDraw || world.x !== lastDraw.x || world.z !== lastDraw.z ||
        world.yaw !== lastDraw.yaw || world.pitch !== lastDraw.pitch || sway !== lastDraw.sway) {
      engine.draw(world, sway);
      lastDraw = { ...world, sway };
    }
    const nearHouse = world.z < 11 && Math.abs(world.x) < 5;
    const location = isInside() ? '木屋里' : nearHouse ? '木屋外' : '任务森林';
    if (place.textContent !== location) place.textContent = location;
    const prompt = findPrompt();
    const label = prompt?.label ?? '';
    if (action.textContent !== label) action.textContent = label;
    action.hidden = !prompt;
    if (time >= inspectionUntil && !detail.hidden) detail.hidden = true;
    frame = requestAnimationFrame(render);
  }

  function resetInput() {
    keys.clear();
    touchKeys.clear();
    drag = null;
  }

  function leave() {
    if (!active) return;
    active = false;
    resetInput();
    cancelAnimationFrame(frame);
    delete panel.dataset.ready;
    panel.hidden = true;
    action.hidden = true;
    detail.hidden = true;
    launch.setAttribute('aria-expanded', 'false');
    content.classList.remove('is-walking');
    launch.focus({ preventScroll: true });
  }

  function message(value) {
    status.textContent = value;
    status.hidden = !value;
  }

  function startFrame() {
    if (!active || !engine) return;
    message('');
    panel.dataset.ready = '';
    lastTime = undefined;
    sizeChanged = true;
    orchardChanged = true;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  }

  async function enter() {
    if (active) return leave();
    if (content.dataset.forestView === 'guide') {
      document.querySelector('[data-forest-tab="orchard"]').click();
    }
    active = true;
    launch.setAttribute('aria-expanded', 'true');
    content.classList.add('is-walking');
    panel.hidden = false;
    canvas.focus({ preventScroll: true });
    if (engine) return startFrame();
    message('正在加载木屋和森林…');
    if (starting) return;
    starting = true;
    try {
      const THREE = await import('https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js');
      engine = createScene(THREE, canvas);
      startFrame();
    } catch (error) {
      if (active) message('暂时无法打开漫游。请确认网络可用，且浏览器支持 WebGL 2。');
      console.warn('Forest walk failed to initialize', error);
    } finally {
      starting = false;
    }
  }

  function updateTouchMode() {
    panel.toggleAttribute('data-touch', coarsePointer.matches || navigator.maxTouchPoints > 0);
  }

  updateTouchMode();
  coarsePointer.addEventListener('change', updateTouchMode);
  launch.hidden = false;
  launch.addEventListener('click', enter);
  close.addEventListener('click', leave);
  action.addEventListener('click', interact);
  document.querySelector('.forest-tabs').addEventListener('click', event => {
    if (event.target.closest('[data-forest-tab]')) leave();
  });
  new MutationObserver(() => { orchardChanged = true; }).observe(orchard, { childList: true });
  new ResizeObserver(() => { sizeChanged = true; }).observe(panel);

  document.addEventListener('keydown', event => {
    if (!active || !panel.contains(document.activeElement) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      leave();
    } else if (event.code === 'KeyE') {
      if (!event.repeat) interact();
    } else if (moveKeys.has(event.code) || lookKeys.has(event.code) || event.code.startsWith('Shift')) {
      event.preventDefault();
      keys.add(event.code);
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', resetInput);
  document.addEventListener('visibilitychange', resetInput);
  panel.addEventListener('focusout', event => {
    if (!panel.contains(event.relatedTarget)) resetInput();
  });
  canvas.addEventListener('pointerdown', event => {
    if (!engine || event.button !== 0 || drag) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    world.yaw -= (event.clientX - drag.x) * .005;
    world.pitch = clamp(world.pitch - (event.clientY - drag.y) * .004, -1.30, 1.30);
    Object.assign(drag, { x: event.clientX, y: event.clientY });
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (drag?.id === event.pointerId) drag = null;
  });
  movement.addEventListener('pointerdown', event => {
    const button = event.target.closest('[data-walk-key]');
    if (!button || !engine || event.button !== 0) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    button.setPointerCapture(event.pointerId);
    touchKeys.set(event.pointerId, button.dataset.walkKey);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    movement.addEventListener(name, event => touchKeys.delete(event.pointerId));
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    resetInput();
    delete panel.dataset.ready;
    action.hidden = true;
    if (active) message('正在恢复漫游画面…');
  });
  canvas.addEventListener('webglcontextrestored', startFrame);


  function createScene(T, target) {
    const renderer = new T.WebGLRenderer({ canvas: target, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    renderer.outputColorSpace = T.SRGBColorSpace;
    const scene = new T.Scene();
    scene.background = new T.Color(0xe9b383);
    scene.fog = new T.FogExp2(0xe9b383, .023);
    const camera = new T.PerspectiveCamera(57, 1, .045, 190);
    camera.rotation.order = 'YXZ';
    scene.add(camera);
    scene.add(new T.HemisphereLight(0xffe5c5, 0x687256, 2.1));
    const sun = new T.DirectionalLight(0xffd3a3, 1.9);
    sun.position.set(-12, 12, -14);
    scene.add(sun);

    const cube = new T.BoxGeometry(1, 1, 1);
    const round = new T.IcosahedronGeometry(1, 0);
    const canopy = new T.IcosahedronGeometry(1, 1);
    const disc = new T.CircleGeometry(1, 12);
    const cone = new T.ConeGeometry(1, 1, 7);
    const cylinder = new T.CylinderGeometry(.74, 1, 1, 7);
    const materials = new Map();
    const grove = new T.Group();
    scene.add(grove);

    function surface(color, luminous = false) {
      if (!materials.has(color)) {
        const material = luminous ? new T.MeshBasicMaterial({ color, fog: false })
          : new T.MeshLambertMaterial({ color, flatShading: true });
        materials.set(color, material);
      }
      return materials.get(color);
    }

    function solid(geometry, color, x, y, z, sx, sy, sz, parent = scene, luminous = false) {
      const mesh = new T.Mesh(geometry, surface(color, luminous));
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      parent.add(mesh);
      return mesh;
    }
    const box = (color, x, y, z, sx, sy, sz, parent) => solid(cube, color, x, y, z, sx, sy, sz, parent);
    const flat = (color, x, y, z, sx, sz) => {
      const mesh = solid(disc, color, x, y, z, sx, sz, 1);
      mesh.rotation.x = -Math.PI / 2;
      return mesh;
    };
    const random = (seed) => {
      const value = Math.sin(seed * 12.9898 + 3.137) * 43758.5453;
      return value - Math.floor(value);
    };

    // Dusk sky and distant hills stay behind the walkable orchard.
    const sky = new T.Mesh(new T.SphereGeometry(145, 30, 16),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        uniforms: {
          dusk: { value: new T.Color(0xf0b98b) },
          zenith: { value: new T.Color(0x687d93) },
          sun: { value: new T.Vector3(-.44, .14, -.89).normalize() },
        },
        vertexShader: 'varying vec3 direction; void main() { direction = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec3 direction; uniform vec3 dusk; uniform vec3 zenith; uniform vec3 sun; void main() { vec3 d = normalize(direction); float h = max(d.y, 0.0); float s = max(dot(d, sun), 0.0); vec3 c = mix(dusk, zenith, smoothstep(0.0, 0.72, h)); c = mix(c, vec3(1.0, 0.83, 0.60), 0.42 * pow(s, 15.0) + 0.50 * smoothstep(0.998, 0.999, s)); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
      }));
    sky.renderOrder = -1;
    scene.add(sky);
    box(0x657d4b, 0, -.135, 0, 200, .25, 200);
    for (let index = 0; index < 22; index++) {
      const angle = index * Math.PI * 2 / 22;
      solid(canopy, index % 2 ? 0x74856c : 0x687b68, Math.cos(angle) * 59, -.9, Math.sin(angle) * 59,
        11 + random(index) * 12, 7 + random(index + 20) * 8, 12 + random(index + 40) * 6);
    }
    // The water and its bank give the player a fixed landmark to the west.
    box(0x929262, -13.8, -.01, 26, 6.3, .03, 100);
    box(0x648d84, -14.35, .007, 26, 4.7, .03, 100);
    for (let index = 0; index < 32; index++) {
      flat(index % 3 ? 0x86a89b : 0xa7bcaa, -12.35 - random(index) * 4, .024,
        index * 2.8 - 16, .08 + random(index + 20) * .14, 0.7 + random(index + 40) * 1.2);
    }
    for (let index = 0; index < 13; index++) {
      const z = 3.25 + index * .92;
      flat(index % 3 === 0 ? 0xbca27b : 0xb29f75, .045 * index ** 1.35, .007 + index * .0002, z, 1.08, 1.05);
    }
    for (let index = 0; index < 42; index++) {
      const x = -8 + random(index + 100) * 34;
      const z = random(index + 140) * 42 - 7;
      if (z < 4 && Math.abs(x) < 4.5 || z < 15 && x > -1.3 && x < 3) continue;
      flat(index % 3 ? 0x718850 : 0x586f46, x, .003, z, .45 + random(index + 90) * .95, .35 + random(index + 95) * 1.3);
      if (index % 3 === 0) solid(round, 0x969988, x, .10, z, .26, .16, .22);
    }

    buildCabin();
    const avatar = new T.Group();
    camera.add(avatar);
    for (const side of [-1, 1]) {
      const arm = box(0x516754, side * .34, -.43, -.78, .16, .17, .43, avatar);
      arm.rotation.x = -.24;
      arm.rotation.z = side * .18;
      const cuff = box(0xb8ab7f, side * .32, -.38, -.99, .145, .145, .095, avatar);
      cuff.rotation.x = -.24;
      const hand = solid(round, 0xc38a68, side * .31, -.358, -1.055, .078, .074, .097, avatar);
      hand.rotation.z = side * .18;
    }

    function buildCabin() {
      const cabin = new T.Group();
      scene.add(cabin);
      const wood = 0x845139;
      const trim = 0x5a3b2c;
      const floor = 0xa47956;
      const beam = 0x654531;
      const plaster = 0xbda483;
      const wall = (color, x, y, z, width, height, depth) => box(color, x, y, z, width, height, depth, cabin);
      flat(0x505f42, 0, .01, -.15, 4.55, 3.73);
      wall(0x8e8270, 0, .07, 0, 7.35, .17, 5.53);
      for (let index = 0; index < 16; index++) {
        wall(index % 3 ? floor : 0x947053, (index - 7.5) * .447, .15, 0, .433, .045, 5.28);
      }
      wall(plaster, 0, 1.61, -2.65, 7.2, 3.15, .23);
      wall(plaster, -3.5, 1.61, 0, .23, 3.15, 5.3);
      wall(plaster, 3.5, 1.61, 0, .23, 3.15, 5.3);
      for (const side of [-1, 1]) {
        wall(wood, side * 2.22, .61, doorZ, 2.76, 1.19, .24);
        wall(wood, side * 2.22, 2.76, doorZ, 2.76, .85, .24);
        wall(wood, side * 1.14, 1.775, doorZ, .6, 1.15, .24);
        wall(wood, side * 3.22, 1.775, doorZ, .76, 1.15, .24);
        wall(trim, side * 2.18, 1.19, doorZ + .13, 1.62, .115, .18);
        wall(trim, side * 2.18, 2.35, doorZ + .13, 1.62, .115, .18);
        for (const offset of [-.73, 0, .73]) {
          wall(trim, side * 2.18 + offset, 1.77, doorZ + .12, .07, 1.15, .10);
        }
        wall(0x9b7950, side * 2.18, 1.77, doorZ + .12, 1.48, .07, .1);
        wall(trim, side * .89, 1.22, doorZ + .04, .10, 2.43, .33);
        for (const z of [-2.64, 2.64]) wall(beam, side * 3.51, 1.55, z, .24, 3.1, .24);
      }
      wall(wood, 0, 2.77, doorZ, 1.69, .82, .24);
      wall(trim, 0, 2.42, doorZ + .04, 1.88, .14, .33);
      wall(0xb5926a, 0, .08, 2.94, 2.05, .16, .65);
      for (let index = 0; index < 9; index++) {
        for (const side of [-1, 1]) {
          wall(index % 3 ? wood : 0x925f43, side * 3.63, .19 + index * .34, 0, .04, .307, 5.32);
          if (index < 3 || index > 6) wall(0x6b4433, side * 2.22, .22 + index * .33, 2.78, 2.76, .03, .02);
        }
        wall(wood, 0, .19 + index * .34, -2.78, 7.18, .31, .04);
      }
      // Open door is folded against the inside wall, leaving the threshold walkable.
      wall(wood, 1.64, 1.26, 2.44, 1.47, 2.19, .094);
      for (let index = 0; index < 5; index++) wall(trim, .99 + index * .282, 1.26, 2.38, .027, 2.1, .024);
      wall(0xc49453, 2.21, 1.17, 2.34, .10, .10, .08);

      const roofShape = new T.Shape();
      roofShape.moveTo(-3.55, 3.14);
      roofShape.lineTo(3.55, 3.14);
      roofShape.lineTo(0, 4.77);
      roofShape.closePath();
      const gable = new T.ShapeGeometry(roofShape);
      solid(gable, wood, 0, 0, 2.66, 1, 1, 1, cabin).material.side = T.DoubleSide;
      solid(gable, wood, 0, 0, -2.66, 1, 1, 1, cabin);
      for (const side of [-1, 1]) {
        const roof = wall(0x4f5147, side * 2.05, 3.93, 0, 4.51, .19, 6.55);
        roof.rotation.z = -side * .43;
        for (let index = 0; index < 7; index++) {
          const x = .27 + index * .56;
          wall(index % 2 ? 0x616357 : 0x444b43, side * x, 4.89 - x * .459, 0, .062, .07, 6.57);
        }
      }
      wall(0x454b42, 0, 4.92, 0, .22, .13, 6.61);
      wall(0x807061, -2.26, 4.32, -.91, .61, 1.40, .57);
      wall(0x5d574b, -2.26, 5.04, -.91, .74, .13, .70);
      for (const z of [-1.82, 0, 1.82]) wall(beam, 0, 3.10, z, 7.05, .21, .16);

      // A bed, a reading table and a rug make the cabin usable at eye level.
      wall(trim, -2.49, .29, -1.22, 1.44, .25, 2.25);
      wall(0xe4d6b2, -2.49, .46, -1.22, 1.35, .21, 2.15);
      wall(0x78885f, -2.49, .58, -.92, 1.37, .055, 1.48);
      wall(0xf0dcb7, -2.49, .62, -1.96, .82, .13, .43);
      wall(trim, -2.49, .57, -2.31, 1.45, .88, .10);
      wall(0x947049, 2.30, .94, -1.41, 1.91, .12, 1.14);
      for (const x of [1.51, 3.08]) for (const z of [-1.84, -.99]) wall(trim, x, .54, z, .12, .80, .12);
      wall(0x816041, 2.13, .58, -.07, .75, .13, .68);
      for (const x of [1.86, 2.41]) for (const z of [-.30, .16]) wall(trim, x, .37, z, .085, .40, .085);
      wall(0x987655, -2.49, .62, 1.97, 1.50, .13, .62);
      for (const x of [-3.05, -1.93]) wall(trim, x, .37, 1.98, .13, .42, .46);
      wall(0x7d5843, 1.96, 1.84, -2.37, 2.70, .13, .42);
      for (let index = 0; index < 11; index++) {
        const h = .22 + random(index + 240) * .17;
        wall([0x8e644b, 0xa98756, 0x70816b, 0xb39e7c][index % 4], .84 + index * .16,
          1.905 + h / 2, -2.35, .127, h, .21);
      }
      wall(0x874e40, 0, .183, -.08, 2.44, .023, 2.40);
      for (const z of [-1.14, -.96, .79, .97]) wall(0xc79567, 0, .197, z, 2.36, .01, .048);
      wall(0x8e6747, 2.82, 1.025, -1.63, .23, .055, .21);
      solid(cylinder, 0xffcca1, 2.82, 1.19, -1.63, .082, .24, .082, cabin, true);
      wall(0x795b3c, 2.82, 1.34, -1.63, .23, .07, .21);
      wall(0x617158, 1.78, 1.02, -1.35, .44, .04, .32);
      wall(0xe8d2a5, 1.78, 1.046, -1.35, .40, .017, .29);
      const warmth = new T.PointLight(0xffb865, 4, 7, 1.45);
      warmth.position.set(2.65, 1.53, -1.49);
      cabin.add(warmth);
      const porch = new T.PointLight(0xffcb8d, 4.5, 6, 1.6);
      porch.position.set(0, 2.68, 3.17);
      cabin.add(porch);
      wall(trim, 0, 2.79, 2.90, .28, .12, .28);
      solid(cylinder, 0xffd5a4, 0, 2.64, 2.94, .095, .21, .095, cabin, true);
    }

    const treePart = new T.Object3D();
    const dynamic = new T.Group();
    scene.add(dynamic);

    function buildTrees(parent, specs) {
      const batches = new Map();
      function add(geometry, color, x, y, z, sx, sy, sz, angle = 0, lean = 0) {
        if (!batches.has(geometry)) batches.set(geometry, []);
        treePart.position.set(x, y, z);
        treePart.scale.set(sx, sy, sz);
        treePart.rotation.set(0, angle, lean);
        treePart.updateMatrix();
        batches.get(geometry).push({ color, matrix: treePart.matrix.clone() });
      }
      for (const { x, z, seed, species } of specs) {
        const [shape, low, high, bark = 0x74533a] = palettes[species] ?? palettes.pine;
        const scale = .80 + seed * .47;
        const width = species === 'banyan' ? 1.29 : 1;
        treePart.rotation.set(-Math.PI / 2, 0, 0);
        treePart.position.set(x, .013, z);
        treePart.scale.set(1.18 * scale, 1.0 * scale, 1);
        treePart.updateMatrix();
        if (!batches.has(disc)) batches.set(disc, []);
        batches.get(disc).push({ color: 0x536a43, matrix: treePart.matrix.clone() });
        add(cylinder, bark, x, 1.17 * scale, z, .23 * scale, 2.36 * scale, .23 * scale, seed * 5);
        if (shape === 'cone') {
          for (let layer = 0; layer < 3; layer++) {
            const r = (1.27 - layer * .23) * scale;
            add(cone, layer === 0 ? low : high, x, (2.07 + layer * .72) * scale, z, r, 1.65 * scale, r, seed * 4 + layer * .35);
          }
        } else {
          add(canopy, low, x, 2.72 * scale, z, 1.21 * scale * width, 1.23 * scale, 1.20 * scale * width, seed * 6);
          for (let branch = 0; branch < 5; branch++) {
            const angle = branch * Math.PI * 2 / 5 + seed * 6;
            const canopyX = x + Math.cos(angle) * .80 * scale * width;
            const canopyZ = z + Math.sin(angle) * .79 * scale * width;
            add(round, branch % 2 ? low : high, canopyX,
              (2.7 + random(branch + seed * 7) * .54) * scale, canopyZ, .79 * scale, .81 * scale, .82 * scale, angle);
            if (shape === 'willow') {
              add(round, high, canopyX, 1.91 * scale, canopyZ, .31 * scale, 1.10 * scale, .33 * scale, angle, .12);
            }
          }
          add(round, high, x - .20 * scale, 3.51 * scale, z, .83 * scale, .72 * scale, .81 * scale, seed * 5);
        }
      }
      const white = new T.Color(0xffffff);
      for (const [geometry, instances] of batches) {
        const mesh = new T.InstancedMesh(geometry, surface(white.getHex()), instances.length);
        instances.forEach(({ color, matrix }, index) => {
          mesh.setMatrixAt(index, matrix);
          mesh.setColorAt(index, new T.Color(color));
        });
        parent.add(mesh);
      }
    }

    function populate(taskTrees, edgeX, edgeZ) {
      for (const group of [grove, dynamic]) {
        for (const mesh of [...group.children]) {
          mesh.dispose();
          group.remove(mesh);
        }
      }
      buildTrees(grove, taskTrees);
      const scenery = [];
      for (let index = 0; index < 36; index++) {
        const seed = random(index + 500);
        const row = index % 12;
        const edge = Math.floor(index / 12);
        scenery.push({
          x: edge === 0 ? -18 - seed * 6 : edge === 1 ? row * 4.65 - 13 + seed * 3 : edgeX + 3 + seed * 7,
          z: edge === 0 ? row * 5 - 16 + seed * 3 : edge === 1 ? -15 - seed * 7 : row * Math.min(6, edgeZ / 9) - 11,
          seed,
          species: index % 5 ? 'pine' : 'banyan',
        });
      }
      buildTrees(dynamic, scenery);
    }

    return {
      populate,
      resize() {
        const width = Math.max(1, target.clientWidth);
        const height = Math.max(1, target.clientHeight);
        const aspect = width / height;
        camera.aspect = aspect;
        camera.fov = aspect < 1.15 ? 67 : 57;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
      },
      draw(player, sway) {
        camera.position.set(player.x, eyeHeight + (isInside() ? .15 : 0) + sway * .025, player.z);
        camera.rotation.set(player.pitch, player.yaw, 0);
        avatar.position.set(sway * .013, sway * .031, 0);
        sky.position.copy(camera.position);
        renderer.render(scene, camera);
      },
    };
  }
})();
