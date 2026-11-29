function createForestScenery(T, scene, image, forestMap) {
  const art = new T.Texture(image);
  art.colorSpace = T.SRGBColorSpace;
  art.anisotropy = 4;
  art.needsUpdate = true;

  const smooth = (value) => {
    const t = Math.max(0, Math.min(value, 1));
    return t * t * (3 - 2 * t);
  };
  // The creek follows the west edge of the orchard, bending towards the foreground.
  const sourceZ = forestMap.toWorld({u:0, v:orchardCreek.sourceV}).z;
  function creekX(z) {
    const { v } = forestMap.fromWorld({x:0,z});
    return forestMap.toWorld({u:orchardCreek.section(v).u,v}).x;
  }
  function creekWidth(z) {
    const { v } = forestMap.fromWorld({x:0,z});
    return forestMap.toWorld({u:orchardCreek.section(v).radius,v}).x - forestMap.toWorld({u:0,v}).x;
  }
  function elevation(x, z) {
    const hillside = 1.15 * smooth((x + 27) / 22) * smooth((19 - z) / 13);
    const shore = Math.abs(x - creekX(z)) / creekWidth(z);
    return hillside - .74 * (1 - smooth((shore - .56) / .84));
  }

  const terrain = new T.PlaneGeometry(142, 170, 230, 235);
  terrain.rotateX(-Math.PI / 2);
  terrain.translate(-19, 0, 18);
  const positions = terrain.attributes.position;
  const coordinates = terrain.attributes.uv;
  const colours = [];
  const colour = new T.Color();
  const paintedUV = [];
  const meadow = new T.Color(0xfffcde);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    coordinates.setXY(i, x / 3.1, z / 2.7);
    positions.setY(i, elevation(x, z) - .012);
    const {u, v} = forestMap.fromWorld({x,z});
    paintedUV.push(u, 1 - v);
    colour.copy(meadow).multiplyScalar(.96 + .036 * Math.sin(x * .47 + z * .31));
    colours.push(colour.r, colour.g, colour.b);
  }
  terrain.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
  // Only sample bare turf here. Flowers, reeds and stones have their own height.
  const grass = swatch(.39, .55, .19, .16);
  grass.anisotropy = 8;
  const ground = new T.Mesh(terrain, new T.MeshBasicMaterial({ map: grass, vertexColors: true }));
  terrain.setAttribute('orchardUV', new T.Float32BufferAttribute(paintedUV, 2));
  ground.material.onBeforeCompile = shader => {
    shader.uniforms.originalPainting = { value: art };
    shader.vertexShader = 'attribute vec2 orchardUV; varying vec2 originalUV;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n originalUV=orchardUV;');
    shader.fragmentShader = 'uniform sampler2D originalPainting; varying vec2 originalUV;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', [
        'vec2 p=vec2(originalUV.x,1.0-originalUV.y);',
        'float hillside=0.47-0.092*smoothstep(0.60,0.94,p.x);',
        'float field=smoothstep(hillside,hillside+0.028,p.y)*(1.0-smoothstep(0.80,0.90,p.y));',
        'field*=smoothstep(0.15,0.23,p.x)*(1.0-smoothstep(0.94,1.0,p.x));',
        'vec3 base=texture2D(map,vMapUv).rgb;',
        'vec3 meadowPaint=texture2D(originalPainting,originalUV).rgb;',
        'diffuseColor.rgb*=mix(base,meadowPaint,0.82*field);',
      ].join('\n'));
  };
  scene.add(ground);

  const waterY = -.29;
  const riverPositions = [];
  const riverUV = [];
  const riverIndices = [];
  let distanceDownstream = 0;
  for (let i = 0; i <= 240; i++) {
    const z = sourceZ + i * .39;
    if (i) distanceDownstream += Math.hypot(.39, creekX(z) - creekX(z - .39));
    for (const side of [-1, 1]) {
      riverPositions.push(creekX(z) + side * creekWidth(z) * 1.22, waterY, z);
      riverUV.push(side, distanceDownstream);
    }
    const j = i * 2;
    if (i) riverIndices.push(j - 2, j, j - 1, j - 1, j, j + 1);
  }
  const channel = new T.BufferGeometry();
  channel.setAttribute('position', new T.Float32BufferAttribute(riverPositions, 3));
  channel.setAttribute('uv', new T.Float32BufferAttribute(riverUV, 2));
  channel.setIndex(riverIndices);
  const water = new T.Mesh(channel, new T.ShaderMaterial({
    uniforms: {
      flowTime: { value: 0 },
      deep: { value: new T.Color(0x648e8b) }, shallow: { value: new T.Color(0xa7b39c) },
      light: { value: new T.Color(0xe7cfa6) },
    },
    vertexShader: 'varying vec2 flow; varying vec3 spot; void main(){ flow=uv; spot=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: [
      'uniform float flowTime; uniform vec3 deep, shallow, light; varying vec2 flow; varying vec3 spot;',
      'void main(){',
      '  float edge=smoothstep(0.25,1.0,abs(flow.x));',
      '  float along=flow.y-flowTime*0.62;',
      '  float ripple=sin(along*6.5+sin(flow.x*3.4)+0.5*sin(along*2.2));',
      '  float glintMask=0.5+0.5*sin(flow.x*4.2+along*0.72);',
      '  vec3 c=mix(deep,shallow,0.15+0.68*edge+0.08*ripple);',
      '  c=mix(c,light,0.48*smoothstep(0.84,0.99,ripple)*smoothstep(0.39,0.88,glintMask));',
      '  gl_FragColor=vec4(c,1.0);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  }));
  scene.add(water);

  let seed = 7823;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const shoots = [], petals = [], stones = [];
  // Orient each blade and petal in world space so the clumps have volume from every side.
  function clump(x, z, flowering, reeds = false) {
    const tone = random() < .5 ? 0xe4b4aa : 0xf2ddba;
    for (let k = 0; k < 8; k++) {
      const px = x + (random() - .5) * .65, pz = z + (random() - .5) * .65;
      const base = elevation(px, pz);
      const h = (reeds ? .43 : .19) + random() * (reeds ? .48 : .23);
      const yaw = random() * Math.PI * 2, lean = .10 + random() * .38;
      shoots.push([px, base + .48 * h, pz, .024, h, .016, yaw, lean, k % 2 ? 0x7c8549 : 0x92944d]);
      if (!flowering || k % 2) continue;
      const tipX = px - Math.cos(yaw) * Math.sin(lean) * h * .5;
      const tipZ = pz + Math.sin(yaw) * Math.sin(lean) * h * .5;
      const top = base + h * (.48 + .5 * Math.cos(lean));
      for (let p = 0; p < 5; p++) {
        const angle = p * 2 * Math.PI / 5 + yaw;
        petals.push([tipX + .038 * Math.cos(angle), top, tipZ + .038 * Math.sin(angle),
          .049, .032, .038, -angle, .35, tone]);
      }
      petals.push([tipX, top + .018, tipZ, .027, .026, .027, 0, 0, 0xd4a755]);
    }
  }
  // Flower borders recorded at the feet of the painted clumps, in the same
  // image coordinates as the task trees. The centre of the meadow is open.
  const flowerBeds = [
    [.035,.84,.053,.040,24], [.082,.912,.083,.053,45], [.15,.971,.055,.027,16],
    [.872,.963,.085,.036,24], [.939,.886,.049,.075,35], [.985,.827,.024,.055,13],
    [.955,.418,.031,.014,9], [.849,.37,.019,.014,6],
  ];
  for (const [u,v,spreadU,spreadV,count] of flowerBeds) {
    for (let i = 0; i < count; i++) {
      const {x,z} = forestMap.toWorld({u:u+(random()-.5)*2*spreadU, v:v+(random()-.5)*2*spreadV});
      if (Math.abs(x - creekX(z)) > creekWidth(z) * 1.24) clump(x,z,true);
    }
  }
  for (let i = 0; i < 135; i++) {
    const z = sourceZ + 1 + random() * 36, side = i % 2 ? 1 : -1;
    const x = creekX(z) + side * creekWidth(z) * (.78 + random() * .62);
    const r = .12 + random() * .35;
    stones.push([x, Math.max(waterY - .1, elevation(x, z)), z, r, r * .60, r * .83, random() * 6, .16, i % 2 ? 0xaaa189 : 0x827f6f]);
    if (i % 3 === 0) clump(creekX(z) + side * creekWidth(z) * 1.36, z, false, true);
  }
  function plantInstances(geometry, specs) {
    const mesh = new T.InstancedMesh(geometry, new T.MeshLambertMaterial({ flatShading: true }), specs.length);
    const part = new T.Object3D();
    specs.forEach(([x,y,z,w,h,d,yaw,lean,tint], i) => {
      part.position.set(x,y,z);
      part.scale.set(w,h,d);
      part.rotation.set(0,yaw,lean,'YXZ');
      part.updateMatrix();
      mesh.setMatrixAt(i,part.matrix);
      mesh.setColorAt(i,colour.setHex(tint));
    });
    scene.add(mesh);
  }
  plantInstances(new T.ConeGeometry(1,1,4), shoots);
  plantInstances(new T.IcosahedronGeometry(1,0), petals);
  plantInstances(new T.IcosahedronGeometry(1,1), stones);

  // The original cloud and hill band wraps the orchard beyond the playable ground.
  const sky = new T.Mesh(new T.SphereGeometry(117, 48, 24), new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { painting: { value: art }, clouds: { value: swatch(.41, .018, .31, .146) },
      day: { value: 0 }, night: { value: 0 }, warmth: { value: 0 },
      sunDirection: { value: new T.Vector3() }, moonDirection: { value: new T.Vector3() },
      sunAlpha: { value: 0 }, moonAlpha: { value: 0 } },
    vertexShader: [
      'varying vec3 direction;',
      'void main() {',
      '  direction = position;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D painting, clouds;',
      'uniform float day, night, warmth, sunAlpha, moonAlpha;',
      'uniform vec3 sunDirection, moonDirection;',
      'varying vec3 direction;',
      'void main() {',
      '  vec3 d = normalize(direction);',
      '  float yaw = atan(d.x, abs(d.x) + abs(d.z) < 0.0001 ? 1.0 : -d.z);',
      '  float pitch = asin(clamp(d.y, -1.0, 1.0));',
      '  float horizontal = 1.0 - abs(mod(0.5 + yaw / 3.14159265, 2.0) - 1.0);',
      '  float upper = 0.007 + 0.426 * exp(-3.65 * max(pitch, 0.0));',
      '  float row = min(0.49, upper - 0.55 * min(pitch, 0.0));',
      '  float column = mix(0.16, 0.78, horizontal);',
      '  column = mix(column, mix(0.37, 0.76, horizontal), 1.0 - smoothstep(0.10, 0.19, row));',
      '  vec3 colour = texture2D(painting, vec2(column, 1.0 - row)).rgb;',
      '  vec3 horizon = texture2D(painting, vec2(column, 0.567)).rgb;',
      '  colour = mix(colour, horizon, smoothstep(0.425, 0.49, row));',
      '  vec2 cloudUV = vec2(0.53,0.39) + d.xz / max(d.y, 0.25) * 0.34;',
      '  vec3 overhead = texture2D(clouds, cloudUV).rgb;',
      '  colour = mix(colour, overhead, smoothstep(0.25,0.62,d.y));',
      '  float skyMask=smoothstep(0.015,0.19,d.y);',
      '  vec3 blue=mix(vec3(0.65,0.78,0.87),vec3(0.20,0.46,0.71),smoothstep(0.0,0.85,d.y));',
      '  colour=mix(colour,blue,day*skyMask*0.58);',
      '  colour=mix(colour,vec3(0.034,0.067,0.15),night*(0.40+0.57*skyMask));',
      '  vec3 grid=floor(d*185.0);',
      '  float rnd=fract(sin(dot(grid,vec3(12.9898,78.233,39.425)))*43758.5453);',
      '  float star=step(0.996,rnd)*(1.0-smoothstep(0.12,0.42,length(fract(d*185.0)-0.5)));',
      '  colour+=vec3(0.7,0.82,1.0)*star*night*skyMask;',
      '  float sd=dot(d,sunDirection), md=dot(d,moonDirection);',
      '  colour+=vec3(0.50,0.32,0.12)*smoothstep(0.990,0.999,sd)*sunAlpha*skyMask;',
      '  colour=mix(colour,vec3(1.0,0.92,0.63),smoothstep(0.9991,0.9995,sd)*sunAlpha*skyMask);',
      '  colour=mix(colour,vec3(0.79,0.87,1.0),smoothstep(0.9994,0.9997,md)*moonAlpha*skyMask);',
      '  gl_FragColor = vec4(colour, 1.0);',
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
    follow(camera, seconds) {
      sky.position.copy(camera.position);
      water.material.uniforms.flowTime.value = seconds;
      const clock = window.forestDaylight?.current;
      if (clock) {
        const u = sky.material.uniforms;
        u.day.value = clock.daylight;
        u.night.value = clock.night;
        u.warmth.value = clock.warm;
        u.sunAlpha.value = clock.sunAlpha;
        u.moonAlpha.value = clock.moonAlpha;
        function orbit(out, p) {
          const a = Math.PI * p;
          out.set(-Math.cos(a), Math.sin(a)*.86, -.45).normalize();
        }
        orbit(u.sunDirection.value, clock.sun);
        orbit(u.moonDirection.value, clock.moon);
      }
    },
    stone: swatch(.866, .273, .016, .050, 2, 2),
    roof: swatch(.913, .217, .044, .037, 3, 3),
    window: swatch(.966, .275, .014, .045),
  };
}
