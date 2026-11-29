function createForestScenery(T, scene, image, forestMap) {
  const art = new T.Texture(image);
  art.colorSpace = T.SRGBColorSpace;
  art.anisotropy = 4;
  art.needsUpdate = true;

  const smooth = (value) => {
    const t = Math.max(0, Math.min(value, 1));
    return t * t * (3 - 2 * t);
  };
  function elevation(x, z) {
    const hillside = 1.15 * smooth((x + 27) / 22) * smooth((19 - z) / 13);
    const { u, v } = forestMap.fromWorld({ x, z });
    // The painted stream bends towards the left edge in the foreground.
    const creekU = .073 - .38 * (v - .55);
    const channel = Math.max(0, 1 - Math.abs(u - creekU) / .052);
    return hillside - .46 * channel ** 2 * smooth((v - .44) / .08);
  }

  const terrain = new T.PlaneGeometry(142, 170, 164, 162);
  terrain.rotateX(-Math.PI / 2);
  terrain.translate(-19, 0, 18);
  const positions = terrain.attributes.position;
  const coordinates = terrain.attributes.uv;

  function reflect(value, low, high) {
    const span = high - low;
    const phase = ((value - low) % (2 * span) + 2 * span) % (2 * span);
    return low + span - Math.abs(span - phase);
  }

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const { u, v } = forestMap.fromWorld({ x, z });
    const column = reflect(u, .006, .994);
    // Keep the cabin and painted distant hills out of the ground texture.
    const paintedEdge = .456 - .074 * smooth((column - .57) / .35);
    const groundV = paintedEdge + Math.abs(v - paintedEdge);
    const row = reflect(groundV, paintedEdge, .994);
    coordinates.setXY(i, column, 1 - row);
    positions.setY(i, elevation(x, z) - .011);
  }
  const ground = new T.Mesh(terrain, new T.MeshBasicMaterial({ map: art, toneMapped: false }));
  scene.add(ground);

  // The original cloud and hill band wraps the orchard beyond the playable ground.
  const sky = new T.Mesh(new T.SphereGeometry(117, 48, 24), new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { painting: { value: art } },
    vertexShader: [
      'varying vec3 direction;',
      'void main() {',
      '  direction = position;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D painting;',
      'varying vec3 direction;',
      'void main() {',
      '  vec3 d = normalize(direction);',
      '  float yaw = atan(d.x, -d.z);',
      '  float pitch = asin(clamp(d.y, -1.0, 1.0));',
      '  float horizontal = 1.0 - abs(mod(0.5 + yaw / 3.14159265, 2.0) - 1.0);',
      '  float upper = 0.007 + 0.426 * exp(-3.65 * max(pitch, 0.0));',
      '  float row = min(0.49, upper - 0.55 * min(pitch, 0.0));',
      '  float column = mix(0.16, 0.78, horizontal);',
      '  column = mix(column, mix(0.37, 0.76, horizontal), 1.0 - smoothstep(0.10, 0.19, row));',
      '  vec3 colour = texture2D(painting, vec2(column, 1.0 - row)).rgb;',
      '  vec3 horizon = texture2D(painting, vec2(column, 0.567)).rgb;',
      '  gl_FragColor = vec4(mix(colour, horizon, smoothstep(0.425, 0.49, row)), 1.0);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  function swatch(u, v, w, h, repeatX = 1, repeatY = 1) {
    const patch = document.createElement('canvas');
    const iw = image.naturalWidth;
    const ih = image.naturalHeight;
    patch.width = Math.round(w * iw);
    patch.height = Math.round(h * ih);
    patch.getContext('2d').drawImage(image, u * iw, v * ih, w * iw, h * ih, 0, 0, patch.width, patch.height);
    const texture = new T.CanvasTexture(patch);
    texture.colorSpace = T.SRGBColorSpace;
    texture.wrapS = texture.wrapT = T.MirroredRepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    return texture;
  }

  return {
    elevation,
    follow: (camera) => sky.position.copy(camera.position),
    stone: swatch(.866, .273, .016, .050, 2, 2),
    roof: swatch(.913, .217, .044, .037, 3, 3),
    window: swatch(.966, .275, .014, .045),
  };
}
