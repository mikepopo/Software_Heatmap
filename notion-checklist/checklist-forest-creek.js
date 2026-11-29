const orchardCreek = (() => {
  const line = [
    [.23,.425], [.153,.465], [.141,.483], [.085,.517], [.077,.565],
    [.045,.606], [.035,.65], [.01,.705], [-.045,.79], [-.11,.94],
  ];
  function section(v) {
    let i = 1;
    while (i < line.length - 1 && v > line[i][1]) i++;
    const [u0,v0] = line[i - 1], [u1,v1] = line[i];
    const t = Math.max(0, Math.min(1, (v - v0) / (v1 - v0)));
    const growth = Math.max(0, Math.min(1, (v - line[0][1]) * 6));
    return {
      u: u0 + (u1 - u0) * t,
      radius: (.12 + 2.02 * growth * growth * (3 - 2 * growth)) / 52,
    };
  }
  function dryPlot(x, y, column, spacing) {
    const { u, radius } = section(y);
    // Leave the sloping bank free of roots, with space between adjoining plots.
    return Math.max(x, u + radius * 1.4 + .012 + column * spacing * .45);
  }
  return { sourceV: line[0][1], section, dryPlot };
})();

(() => {
  const canvas = document.getElementById('forest-creek-glints');
  const stage = document.getElementById('forest-stage');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false, frame = 0, last = -Infinity;
  function draw(time) {
    frame = requestAnimationFrame(draw);
    if (time - last < (reduced.matches ? 120 : 50)) return;
    last = time;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0,0,w,h);
    for (let i = 0; i < 32; i++) {
      const phase = (i * .618034 + time * (reduced.matches ? .000019 : .000048)) % 1;
      const v = .472 + phase * .242;
      const { u, radius } = orchardCreek.section(v);
      const x = (u + Math.sin(i * 23.1) * radius * .52) * w;
      const y = v * h;
      const length = (1.1 + phase * 3.1) * w / 680;
      ctx.beginPath();
      ctx.moveTo(x-length,y);
      ctx.quadraticCurveTo(x, y + length * .26, x+length, y-length * .09);
      ctx.lineWidth = Math.max(.65, .0015 * h);
      ctx.strokeStyle = 'rgba(255,239,186,' + (.55 * Math.sin(phase * Math.PI)) + ')';
      ctx.stroke();
    }
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (visible && !document.hidden && !stage.hasAttribute('data-perspective')) frame = requestAnimationFrame(draw);
  }
  new ResizeObserver(() => {
    const ratio = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.max(1,Math.round(stage.clientWidth * ratio));
    canvas.height = Math.max(1,Math.round(stage.clientHeight * ratio));
  }).observe(stage);
  new IntersectionObserver(entries => { visible = entries[0].isIntersecting; refresh(); }).observe(stage);
  new MutationObserver(refresh).observe(stage,{attributes:true,attributeFilter:['data-perspective']});
  document.addEventListener('visibilitychange',refresh);
})();
