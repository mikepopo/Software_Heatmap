(() => {
  'use strict';

  const panel = document.getElementById('forest-walk');
  const launch = document.getElementById('forest-walk-open');
  const canvas = panel.querySelector('canvas');
  const { stage, door, person } = forestMap;
  const artwork = document.getElementById('orchard-landscape');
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

  const doorZ = door.z;
  const doorHalfWidth = .84;
  const radius = .23;
  const world = { ...forestMap.getPosition(), yaw: 0, pitch: 0 };
  let active = false;
  let starting = false;
  let returnThroughDoor = false;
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
    if (x < -44 || x > 4.4 || z < -6.5 || z > 32) return true;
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

  function updateOrchard() {
    orchardChanged = false;
    const next = forestMap.getTrees().map(tree => ({ ...tree, ...forestMap.toWorld(tree), trunk: .19 }));
    const nextKey = JSON.stringify(next.map(({ id, x, z, width, label, species }) => [id, x, z, width, label, species]));
    if (plotKey === nextKey) return;
    plotKey = nextKey;
    trees = next;
    nearbyTrees = new Map();
    for (const tree of trees) {
      const id = cell(tree.x, tree.z);
      if (!nearbyTrees.has(id)) nearbyTrees.set(id, []);
      nearbyTrees.get(id).push(tree);
    }
    for (const [x, z] of [[world.x + .7, world.z], [world.x - .7, world.z],
      [world.x, world.z + .7], [world.x, world.z - .7], [0, doorZ + 2]]) {
      if (!obstructed(world.x, world.z)) break;
      if (!obstructed(x, z)) Object.assign(world, { x, z });
    }
    engine.populate(trees);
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
    if (returnThroughDoor && !isInside()) {
      leave();
      return;
    }
    const sway = !motion.matches && distance ? Math.sin(step) : 0;
    if (dirty || !lastDraw || world.x !== lastDraw.x || world.z !== lastDraw.z ||
        world.yaw !== lastDraw.yaw || world.pitch !== lastDraw.pitch || sway !== lastDraw.sway) {
      engine.draw(world, sway);
      lastDraw = { ...world, sway };
    }
    const nearHouse = world.z < 8 && Math.abs(world.x) < 5;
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
    forestMap.showMap(world, isInside());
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

  function openingYaw() {
    const towardHouse = Math.atan2(world.x, world.z - doorZ);
    const nearby = forestMap.getTrees().map(tree => {
      const { x, z } = forestMap.toWorld(tree);
      return { dx: x - world.x, dz: z - world.z, width: forestMap.treeWidth(tree) };
    }).filter(tree => Math.hypot(tree.dx, tree.dz) < 5.5);
    let lowest = Infinity;
    let best = towardHouse;
    for (const offset of [0, .28, -.28, .54, -.54, .82, -.82, 1.11, -1.11]) {
      const yaw = towardHouse + offset;
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      let score = Math.abs(offset) * .14;
      for (const { dx, dz, width } of nearby) {
        const depth = -sin * dx - cos * dz;
        if (depth <= .02) continue;
        const side = Math.abs(cos * dx - sin * dz);
        score += Math.max(0, width * .55 + depth * .15 - side) / (width * Math.max(.3, depth));
      }
      if (score < lowest) {
        lowest = score;
        best = yaw;
      }
    }
    return best;
  }

  async function enter(throughDoor = false) {
    if (active) return leave();
    returnThroughDoor = throughDoor;
    if (throughDoor) {
      Object.assign(world, { x: 0, z: doorZ - .8, yaw: 0, pitch: 0 });
    } else {
      Object.assign(world, forestMap.getPosition(), { pitch: 0 });
      world.yaw = openingYaw();
    }
    inspectionUntil = 0;
    active = true;
    launch.setAttribute('aria-expanded', 'true');
    forestMap.showPerspective();
    panel.hidden = false;
    canvas.focus({ preventScroll: true });
    if (engine) return startFrame();
    message('正在加载木屋和森林…');
    if (starting) return;
    starting = true;
    try {
      const [THREE] = await Promise.all([
        import('https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js'),
        artwork.decode(),
      ]);
      engine = createScene(THREE, canvas, artwork, () => { lastDraw = undefined; });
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
  launch.addEventListener('click', () => enter());
  stage.addEventListener('forest-enter-house', () => enter(true));
  close.addEventListener('click', leave);
  action.addEventListener('click', interact);
  document.querySelector('.forest-tabs').addEventListener('click', event => {
    if (event.target.closest('[data-forest-tab]')) leave();
  });
  new MutationObserver(() => { orchardChanged = true; }).observe(orchard, { childList: true });
  new ResizeObserver(() => { sizeChanged = true; }).observe(panel);

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || !active || !panel.contains(document.activeElement) || event.altKey || event.ctrlKey || event.metaKey) return;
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


  function createScene(T, target, image, invalidate) {
    const renderer = new T.WebGLRenderer({ canvas: target, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    renderer.outputColorSpace = T.SRGBColorSpace;
    const scene = new T.Scene();
    scene.background = new T.Color(0xe3b27f);
    scene.fog = new T.FogExp2(0xe3b27f, .014);
    const scenery = createForestScenery(T, scene, image, forestMap);
    const camera = new T.PerspectiveCamera(57, 1, .045, 190);
    camera.rotation.order = 'YXZ';
    scene.add(camera);
    scene.add(new T.HemisphereLight(0xffe5c5, 0x687256, 2.1));
    const sun = new T.DirectionalLight(0xffd3a3, 1.9);
    sun.position.set(-12, 12, -14);
    scene.add(sun);

    const cube = new T.BoxGeometry(1, 1, 1);
    const round = new T.IcosahedronGeometry(1, 0);
    const cylinder = new T.CylinderGeometry(.74, 1, 1, 7);
    const materials = new Map();
    const grove = new T.Group();
    scene.add(grove);

    function surface(color, luminous = false) {
      if (color?.isMaterial) return color;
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
    const random = (seed) => {
      const value = Math.sin(seed * 12.9898 + 3.137) * 43758.5453;
      return value - Math.floor(value);
    };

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
      cabin.position.y = scenery.elevation(0, doorZ);
      const stone = new T.MeshLambertMaterial({ map: scenery.stone, color: 0xffedd9 });
      const tiles = new T.MeshLambertMaterial({ map: scenery.roof, color: 0xffe6cb });
      const windowLight = new T.MeshBasicMaterial({ map: scenery.window });
      const wood = 0x845139;
      const trim = 0x5a3b2c;
      const floor = 0xa47956;
      const beam = 0x654531;
      const plaster = 0xbda483;
      const wall = (color, x, y, z, width, height, depth) => box(color, x, y, z, width, height, depth, cabin);
      wall(0x8e8270, 0, .07, 0, 7.35, .17, 5.53);
      for (let index = 0; index < 16; index++) {
        wall(index % 3 ? floor : 0x947053, (index - 7.5) * .447, .15, 0, .433, .045, 5.28);
      }
      wall(plaster, 0, 1.61, -2.65, 7.2, 3.15, .23);
      wall(plaster, -3.5, 1.61, 0, .23, 3.15, 5.3);
      wall(plaster, 3.5, 1.61, 0, .23, 3.15, 5.3);
      wall(stone, 2.22, 1.61, doorZ, 2.76, 3.15, .24);
      wall(stone, -2.22, .62, doorZ, 2.76, 1.23, .24);
      wall(stone, -2.22, 2.72, doorZ, 2.76, .91, .24);
      wall(stone, -1.16, 1.75, doorZ, .64, 1.10, .24);
      wall(stone, -3.21, 1.75, doorZ, .78, 1.10, .24);
      wall(trim, -2.12, 1.74, doorZ + .105, 1.53, 1.03, .16);
      wall(windowLight, -2.12, 1.76, doorZ + .193, 1.32, .83, .02);
      wall(trim, -2.12, 1.76, doorZ + .208, .055, .83, .035);
      wall(trim, -2.12, 1.76, doorZ + .208, 1.32, .055, .035);
      wall(0xb39a72, -2.12, 1.21, doorZ + .14, 1.61, .12, .27);
      wall(trim, 3.65, 1.74, .06, .12, 1.17, 1.60);
      wall(windowLight, 3.719, 1.76, .06, .02, .97, 1.39);
      wall(trim, 3.735, 1.76, .06, .035, .97, .058);
      wall(trim, 3.735, 1.76, .06, .035, .055, 1.39);
      wall(0xb39a72, 3.65, 1.14, .06, .27, .12, 1.69);

      const archSpring = .15 + door.height - doorHalfWidth;
      const arch = new T.Shape();
      arch.moveTo(-doorHalfWidth, archSpring);
      arch.absarc(0, archSpring, doorHalfWidth, Math.PI, 0, true);
      arch.lineTo(doorHalfWidth, 3.18);
      arch.lineTo(-doorHalfWidth, 3.18);
      arch.closePath();
      const archGeometry = new T.ExtrudeGeometry(arch, { depth: .24, bevelEnabled: false, curveSegments: 16 });
      solid(archGeometry, stone, 0, 0, doorZ - .12, 1, 1, 1, cabin);
      for (const side of [-1, 1]) {
        wall(0x9d7953, side * .90, archSpring / 2, doorZ + .11, .15, archSpring, .20);
      }
      for (let index = 0; index < 10; index++) {
        const angle = (index + .5) * Math.PI / 10;
        const trimStone = wall(index % 2 ? 0xa7865c : 0xb69a71, .91 * Math.cos(angle), archSpring + .91 * Math.sin(angle),
          doorZ + .12, .28, .15, .19);
        trimStone.rotation.z = angle + Math.PI / 2;
      }
      wall(0xb5926a, 0, .08, 2.94, 2.05, .16, .65);
      for (const side of [-1, 1]) wall(stone, side * 3.63, 1.61, 0, .043, 3.15, 5.32);
      wall(stone, 0, 1.61, -2.78, 7.18, 3.15, .043);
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
      solid(gable, stone, 0, 0, 2.66, 1, 1, 1, cabin).material.side = T.DoubleSide;
      solid(gable, stone, 0, 0, -2.66, 1, 1, 1, cabin);
      for (const side of [-1, 1]) {
        const roof = wall(tiles, side * 2.05, 3.93, 0, 4.51, .19, 6.55);
        roof.rotation.z = -side * .43;
      }
      wall(0x795139, 0, 4.92, 0, .22, .13, 6.61);
      wall(trim, -.18, 3.69, doorZ + .029, .70, .80, .12);
      wall(windowLight, -.18, 3.69, doorZ + .099, .49, .60, .025);
      wall(trim, -.18, 3.69, doorZ + .12, .054, .60, .025);
      wall(stone, 2.24, 4.32, -.91, .61, 1.40, .57);
      wall(0x8c6752, 2.24, 5.04, -.91, .74, .13, .70);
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
    }

    const textures = new T.TextureLoader();
    const treeMaterials = new Map();

    function materialFor(tree) {
      if (!treeMaterials.has(tree.species)) {
        const entry = { ready: false };
        const texture = textures.load(tree.art, () => {
          entry.ready = true;
          for (const sprite of grove.children) {
            if (sprite.material === entry.material) sprite.visible = true;
          }
          invalidate();
        });
        texture.colorSpace = T.SRGBColorSpace;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        entry.material = new T.SpriteMaterial({ map: texture, alphaTest: .15, transparent: false });
        treeMaterials.set(tree.species, entry);
      }
      return treeMaterials.get(tree.species);
    }

    function populate(taskTrees) {
      grove.clear();
      for (const tree of taskTrees) {
        const { material, ready } = materialFor(tree);
        const sprite = new T.Sprite(material);
        const width = forestMap.treeWidth(tree);
        sprite.center.set(.5, .11);
        sprite.position.set(tree.x, scenery.elevation(tree.x, tree.z) + .01, tree.z);
        sprite.scale.set(width, width * 76 / 72, 1);
        sprite.visible = ready;
        grove.add(sprite);
      }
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
        const ground = scenery.elevation(player.x, player.z);
        camera.position.set(player.x, ground + person.eye + (isInside() ? .15 : 0) + sway * .025, player.z);
        camera.rotation.set(player.pitch, player.yaw, 0);
        avatar.position.set(sway * .013, sway * .031, 0);
        scenery.follow(camera);
        renderer.render(scene, camera);
      },
    };
  }
})();
