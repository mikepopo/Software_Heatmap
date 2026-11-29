const forestMap = (() => {
  'use strict';

  const stage = document.getElementById('forest-stage');
  const grove = document.getElementById('forest-trees');
  const player = document.getElementById('forest-player');
  const house = document.getElementById('forest-house');
  const help = document.getElementById('forest-map-help');
  const door = { u: .903, v: .365, z: 2.65, height: 2.42 };
  const person = { height: 1.76, eye: 1.63 };
  const paintedDoorHeight = .063;
  const spawn = { u: .515, v: .87 };
  const position = { ...spawn };
  const aspect = 16 / 9;
  const scaleX = 52;
  const scaleZ = 48;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const distance = (a, b) => Math.hypot((a.u - b.u) * aspect, a.v - b.v);
  const bindings = new Map([
    ['ArrowLeft', 'left'], ['ArrowRight', 'right'], ['ArrowUp', 'up'], ['ArrowDown', 'down'],
    ['KeyA', 'left'], ['KeyD', 'right'], ['KeyW', 'up'], ['KeyS', 'down'],
  ]);
  const keys = new Set();
  let facing = 1;
  let perspective = false;
  let destination;
  let frame = 0;
  let lastTime;
  let trees = readTrees();

  function readTrees() {
    return [...grove.querySelectorAll('.forest-tree')].map(button => ({
      u: Number.parseFloat(button.style.getPropertyValue('--tree-x')) / 100,
      v: Number.parseFloat(button.style.getPropertyValue('--tree-y')) / 100,
      width: Number.parseFloat(button.style.getPropertyValue('--tree-width')) / 100,
      id: button.dataset.treeDay + '/' + button.dataset.treeId,
      species: button.dataset.walkSpecies ?? 'pine',
      art: button.querySelector('.tree-art').getAttribute('src'),
      label: button.title,
      button,
    }));
  }

  function ground(u, v) {
    // The playable ground follows the hillside up to the cottage door.
    const hillside = .456 - .104 * clamp((u - .72) / .18, 0, 1);
    return { u: clamp(u, .095, .96), v: clamp(v, hillside, .954) };
  }

  function toWorld({ u, v }) {
    return { x: (u - door.u) * scaleX, z: door.z + (v - door.v) * scaleZ };
  }

  // Heights in both views use the painted doorway as their reference.
  function metresToImageHeight(v) {
    return (paintedDoorHeight / door.height) * (1 + 1.55 * (v - door.v));
  }

  function fromWorld({ x, z }) {
    return { u: door.u + x / scaleX, v: door.v + (z - door.z) / scaleZ };
  }

  function nearHouse() {
    return distance(position, door) < .067;
  }

  function paint(moving = false) {
    player.style.setProperty('--walker-x', (position.u * 100).toFixed(3) + '%');
    player.style.setProperty('--walker-y', (position.v * 100).toFixed(3) + '%');
    player.style.setProperty('--walker-depth', Math.round(position.v * 1000) + 1);
    player.style.setProperty('--walker-height', (person.height * metresToImageHeight(position.v) * 100).toFixed(3) + '%');
    player.style.setProperty('--walker-face', facing);
    player.toggleAttribute('data-moving', moving);
    house.toggleAttribute('data-near', nearHouse());
  }

  function move(u, v) {
    const next = ground(u, v);
    if (trees.some(tree => distance(tree, next) < .010 && distance(tree, next) < distance(tree, position))) return false;
    if (distance(position, next) < .00003) return false;
    Object.assign(position, next);
    return true;
  }

  function update(time) {
    frame = 0;
    if (perspective) return;
    const current = new Set([...keys].map(key => bindings.get(key)));
    let dx = Number(current.has('right')) - Number(current.has('left'));
    let dy = Number(current.has('down')) - Number(current.has('up'));
    const dt = Math.min((time - (lastTime ?? time)) / 1000, .05);
    lastTime = time;
    if (destination && !current.size) {
      dx = (destination.u - position.u) * aspect;
      dy = destination.v - position.v;
    }
    const length = Math.hypot(dx, dy);
    if (length < .001) {
      destination = undefined;
      lastTime = undefined;
      paint();
      return;
    }
    if (Math.abs(dx) > .001) facing = Math.sign(dx);
    const speed = (.155 + (position.v - .35) * .11) * dt;
    const stride = destination ? Math.min(length, speed) : speed;
    const horizontal = move(position.u + dx / length / aspect * stride, position.v);
    const vertical = move(position.u, position.v + dy / length * stride);
    const moving = horizontal || vertical;
    if (destination && dt && !moving) destination = undefined;
    paint(moving);
    if (keys.size || destination) schedule();
    else lastTime = undefined;
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  function stop() {
    keys.clear();
    destination = undefined;
    lastTime = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    paint();
  }

  function focus() {
    stage.focus({ preventScroll: true });
  }

  function enterHouse() {
    stop();
    stage.dispatchEvent(new Event('forest-enter-house'));
  }

  stage.addEventListener('keydown', event => {
    if (perspective || event.ctrlKey || event.altKey || event.metaKey) return;
    if (bindings.has(event.code)) {
      event.preventDefault();
      destination = undefined;
      keys.add(event.code);
      schedule();
    }
    if (event.code !== 'KeyE' || event.repeat) return;
    if (nearHouse()) {
      event.preventDefault();
      enterHouse();
      return;
    }
    const tree = trees.find(entry => distance(position, entry) < .042);
    if (tree) {
      event.preventDefault();
      tree.button.click();
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', stop);
  stage.addEventListener('focusout', event => {
    if (!stage.contains(event.relatedTarget)) stop();
  });

  stage.addEventListener('click', event => {
    if (perspective || event.target.closest('button')) return;
    const box = stage.getBoundingClientRect();
    focus();
    destination = ground((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    schedule();
  });
  player.addEventListener('click', focus);
  house.addEventListener('click', enterHouse);
  new MutationObserver(() => { trees = readTrees(); }).observe(grove, { childList: true });

  house.style.setProperty('--house-x', door.u * 100 + '%');
  house.style.setProperty('--house-y', door.v * 100 + '%');
  player.hidden = false;
  house.hidden = false;
  help.hidden = false;
  paint();

  return {
    stage,
    door,
    person,
    toWorld,
    fromWorld,
    treeWidth: tree => tree.width * aspect / metresToImageHeight(tree.v),
    getPosition: () => toWorld(position),
    getTrees: () => trees,
    showPerspective() {
      stop();
      perspective = true;
      stage.dataset.perspective = '';
      stage.tabIndex = -1;
    },
    showMap(world, inside) {
      const next = inside ? { u: door.u, v: door.v + .038 } : fromWorld(world);
      Object.assign(position, ground(next.u, next.v));
      perspective = false;
      delete stage.dataset.perspective;
      stage.tabIndex = 0;
      paint();
      focus();
    },
  };
})();
