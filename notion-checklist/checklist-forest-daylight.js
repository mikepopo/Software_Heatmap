(() => {
  'use strict';
  // Real local wall-clock time; no simulated clock or task-data changes.
  const frames = [
    // hour, brightness, saturation, hue, sepia, night, daylight, warm
    [0,.46,.76,18,.04,1,0,0], [4.5,.46,.76,18,.04,1,0,0],
    [6,.84,.92,-5,.12,.15,.35,.85], [8,1.12,.94,7,0,0,1,.10],
    [12,1.20,.96,9,0,0,1,0], [16,1.12,.98,5,0,0,1,.15],
    [18,.88,1.06,-10,.18,.10,.30,1], [20,.49,.76,18,.04,.94,0,0],
    [24,.46,.76,18,.04,1,0,0]
  ];
  const clamp = n => Math.max(0, Math.min(1,n));
  const smooth = n => { n = clamp(n); return n*n*(3-2*n); };
  function sample(date = new Date()) {
    const h = date.getHours() + date.getMinutes()/60 + date.getSeconds()/3600;
    const i = frames.findIndex((f,j) => j>0 && h<f[0]);
    const a=frames[i-1], b=frames[i], t=smooth((h-a[0])/(b[0]-a[0]));
    const [brightness,saturation,hue,sepia,night,daylight,warm]=a.slice(1).map((v,j)=>v+(b[j+1]-v)*t);
    const sun=clamp((h-5.5)/13), moon=clamp(((h+24-18.5)%24)/11);
    const phase=h<5?'深夜':h<7?'晨曦':h<11?'上午':h<14?'正午':h<17?'下午':h<19?'黄昏':'夜晚';
    const sunAlpha=smooth((h-5.25)/.85)*smooth((19-h)/.85);
    const moonAlpha=night*smooth(((h+24-18.5)%24)/.8)*smooth((11.5-((h+24-18.5)%24))/.8);
    return {h,brightness,saturation,hue,sepia,night,daylight,warm,sun,moon,phase,sunAlpha,moonAlpha};
  }
  // Shared with the first-person sky shader.
  window.forestDaylight = {sample, current: sample()};
  const stage=document.getElementById('forest-stage');
  if (!stage) return;
  const style=document.createElement('style');
  style.textContent = `
#forest-stage{--forest-light:brightness(1);--forest-walk-light:brightness(1);--forest-night:0}
#forest-stage > :is(.orchard-landscape,#forest-creek-glints,.forest-player){filter:var(--forest-light);transition:filter 1.5s linear}
#forest-stage .forest-tree{filter:var(--forest-light);transition:filter 1.5s linear}
#forest-stage .forest-walk canvas{filter:var(--forest-walk-light);transition:filter 1.5s linear}
#forest-stage > .forest-motes{opacity:calc(.15 + .85 * var(--forest-night))}
#forest-stage > .forest-clock-sky{position:absolute;inset:0;pointer-events:none;z-index:2;overflow:hidden}
#forest-stage[data-perspective] > .forest-clock-sky{visibility:hidden}
.forest-clock-tint{position:absolute;inset:0;background:linear-gradient(180deg,#71b9e8aa, #9ac7ee55 22%,transparent 43%);mix-blend-mode:color;opacity:var(--forest-day,0);pointer-events:none}
.forest-clock-stars{position:absolute;inset:0;opacity:var(--forest-night);transition:opacity 1.5s linear}
.forest-clock-stars i{position:absolute;background:#edf5ff;border-radius:50%;width:var(--star-size);aspect-ratio:1;box-shadow:0 0 4px #c4dfff}
.forest-clock-sun,.forest-clock-moon{position:absolute;border-radius:50%;transform:translate(-50%,-50%);width:4%;aspect-ratio:1;transition:opacity 1.5s linear}
.forest-clock-sun{background:#fff2bb;box-shadow:0 0 18px 7px #ffe3a18c}
.forest-clock-moon{width:3.1%;background:#e5edfa;box-shadow:0 0 13px 3px #b6d8ff60}
.forest-clock-time{font-variant-numeric:tabular-nums;white-space:nowrap;margin-inline-start:auto}
@media(prefers-reduced-motion:reduce){#forest-stage > :is(.orchard-landscape,#forest-creek-glints,.forest-player),#forest-stage .forest-tree,#forest-stage .forest-walk canvas,.forest-clock-stars,.forest-clock-sun,.forest-clock-moon{transition:none!important}}
`;
  document.head.append(style);
  const sky=document.createElement('div');
  sky.className='forest-clock-sky';
  sky.setAttribute('aria-hidden','true');
  sky.innerHTML='<div class="forest-clock-tint"></div><div class="forest-clock-stars"></div><div class="forest-clock-sun"></div><div class="forest-clock-moon"></div>';
  // Before tree layers, so the sky decoration cannot cover interaction controls.
  stage.insertBefore(sky,stage.querySelector('.forest-motes'));
  const stars=sky.querySelector('.forest-clock-stars');
  for(let i=0;i<45;i++){
    const star=document.createElement('i');
    star.style.left=((i*73.317+9)%98+1)+'%';
    star.style.top=((i*17.731+2)%25+1)+'%';
    star.style.setProperty('--star-size',(i%6===0?2.2:1.2)+'px');
    stars.append(star);
  }
  const sun=sky.querySelector('.forest-clock-sun'), moon=sky.querySelector('.forest-clock-moon');
  const clock=document.createElement('span');
  clock.className='forest-clock-time';
  clock.title='跟随设备本地时间 · 24 小时自然过渡（固定近似日出日落）';
  document.querySelector('.forest-counts')?.append(clock);
  function update(){
    const now=new Date(), s=sample(now);
    window.forestDaylight.current=s;
    const filter=(b)=>'brightness('+b.toFixed(3)+') saturate('+s.saturation.toFixed(3)+') hue-rotate('+s.hue.toFixed(2)+'deg) sepia('+s.sepia.toFixed(3)+')';
    stage.style.setProperty('--forest-light',filter(s.brightness));
    stage.style.setProperty('--forest-walk-light',filter(.37+.63*s.brightness));
    stage.style.setProperty('--forest-night',s.night.toFixed(3));
    stage.style.setProperty('--forest-day',s.daylight.toFixed(3));
    function position(body,p,alpha){
      body.style.left=(8+84*p)+'%';
      body.style.top=(30-24*Math.sin(Math.PI*p))+'%';
      body.style.opacity=alpha.toFixed(3);
    }
    position(sun,s.sun,s.sunAlpha);
    position(moon,s.moon,s.moonAlpha);
    const icon=s.night>.55?'☾':s.warm>.55?'◒':'☀';
    clock.textContent=icon+' '+String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')+' · '+s.phase;
  }
  update();
  setInterval(update,15000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)update();});
  window.addEventListener('pageshow',update);
})();
