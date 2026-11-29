/* PosePro – browser-side pose analysis using MediaPipe Pose (33 body landmarks) */
const $ = id => document.getElementById(id);
const video = $('video'), cv = $('cv'), ctx = cv.getContext('2d');

// Landmark ids: 11/12 shoulders, 13/14 elbows, 15/16 wrists, 23/24 hips, 25/26 knees, 27/28 ankles
const BONES = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];
const JOINTS = [11,12,13,14,15,16,23,24,25,26,27,28];
const SIDE = { L:{s:11,e:13,w:15,h:23,k:25,a:27}, R:{s:12,e:14,w:16,h:24,k:26,a:28} };
const key = (a, b) => a < b ? a + '-' + b : b + '-' + a;

// angle at point b formed by a-b-c (degrees)
const ang = (a, b, c) => {
  const x1 = a.x-b.x, y1 = a.y-b.y, x2 = c.x-b.x, y2 = c.y-b.y;
  const m = Math.hypot(x1,y1) * Math.hypot(x2,y2) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (x1*x2 + y1*y2) / m))) * 180 / Math.PI;
};
// tilt of segment a->b from vertical: 0 = upright, 90 = horizontal
const vAng = (a, b) => Math.atan2(Math.abs(b.x-a.x), Math.abs(b.y-a.y)) * 180 / Math.PI;

let cur = 'squat', running = false, st, prevBad = new Set(), glowUntil = {};
let flashKeys = [], flashMsg = '', flashUntil = 0, lastT = 0, lastSpeak = 0, lastMsg = '', startT = 0;

const flash = (keys, msg) => { flashKeys = keys; flashMsg = msg; flashUntil = performance.now() + 1300; };
const rep = () => { st.reps++; say(String(st.reps)); };

function say(t, isCorrection) {
  if (!$('voice').checked || !window.speechSynthesis) return;
  const n = performance.now();
  if (isCorrection && n - lastSpeak < 3000) return;
  lastSpeak = n; speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t));
}

// If hips are not on the shoulder-ankle line, mark the whole body line red
function bodyLine(p, S, bad) {
  if (ang(p[S.s], p[S.h], p[S.a]) >= 160) return '';
  [[S.s,S.h],[S.h,S.k],[S.k,S.a]].forEach(([a,b]) => bad.add(key(a,b)));
  const s = p[S.s], a = p[S.a], h = p[S.h];
  const lineY = s.y + (a.y - s.y) * ((h.x - s.x) / ((a.x - s.x) || 1));
  return h.y > lineY ? 'Hips sagging – lift your hips' : 'Hips too high – lower them';
}

const EX = {
  squat: { label:'Squats', unit:'Reps', need:['s','h','k','a'],
    hint:'Stand sideways to the camera, full body in frame. Go until thighs are parallel to the floor.',
    step(p, S, bad) {
      const K = ang(p[S.h], p[S.k], p[S.a]); let msg = 'Squat down';
      if (vAng(p[S.h], p[S.s]) > 55) { bad.add(key(S.s,S.h)); msg = 'Chest up – your back is bending too much'; }
      st.min = Math.min(st.min, K);
      if (K > 160) {
        if (st.stage === 'down') st.min <= 105 ? rep() : flash([key(S.h,S.k), key(S.k,S.a)], 'Go lower – thighs parallel to floor');
        st.stage = 'up'; st.min = 999;
      } else if (K < 140 && st.stage === 'up') st.stage = 'down';
      else if (st.stage === 'down' && K <= 105 && !bad.size) msg = 'Good depth – now stand up';
      return msg;
    } },
  pushup: { label:'Push-ups', unit:'Reps', need:['s','e','w','h','a'],
    hint:'Camera at floor level, side view, whole body visible. Keep a straight line from shoulder to ankle.',
    step(p, S, bad) {
      if (vAng(p[S.s], p[S.a]) < 50) { st.skip = true; return 'Get into push-up position (side view)'; }
      const E = ang(p[S.s], p[S.e], p[S.w]); let msg = 'Lower your chest';
      msg = bodyLine(p, S, bad) || msg;
      st.min = Math.min(st.min, E);
      if (E > 155) {
        if (st.stage === 'down') st.min <= 95 ? rep() : flash([key(S.s,S.e), key(S.e,S.w)], 'Go lower – chest closer to the floor');
        st.stage = 'up'; st.min = 999;
      } else if (E < 130 && st.stage === 'up') st.stage = 'down';
      return msg;
    } },
  curl: { label:'Bicep curls', unit:'Reps', need:['s','e','w','h'],
    hint:'Stand sideways, arm hanging straight. Keep your elbow tucked and curl all the way up.',
    step(p, S, bad) {
      const E = ang(p[S.s], p[S.e], p[S.w]); let msg = 'Curl up';
      if (vAng(p[S.s], p[S.e]) > 35) { bad.add(key(S.s,S.e)); msg = 'Keep your elbow tucked beside your body'; }
      if (vAng(p[S.h], p[S.s]) > 20) { bad.add(key(S.s,S.h)); msg = 'Don’t swing your back'; }
      st.min = Math.min(st.min, E);
      if (E > 150) {
        if (st.stage === 'down' && st.min < 110 && st.min >= 45) flash([key(S.e,S.w)], 'Curl higher – squeeze at the top');
        st.stage = 'down'; st.min = 999;
      } else if (E < 45 && st.stage === 'down') { st.stage = 'up'; rep(); }
      return msg;
    } },
  plank: { label:'Plank', unit:'Hold time', need:['s','h','a'],
    hint:'Side view, forearm or straight-arm plank. The timer runs only while your form is correct.',
    step(p, S, bad, dt) {
      if (vAng(p[S.s], p[S.a]) < 50) { st.skip = true; return 'Get into plank position (side view)'; }
      const m = bodyLine(p, S, bad);
      if (m) return m;
      st.ms += dt; return 'Perfect plank – keep holding!';
    } }
};

const resetState = () => {
  st = { reps:0, stage:null, min:999, ms:0, frames:0, good:0, skip:false };
  prevBad = new Set(); glowUntil = {}; startT = performance.now(); updateUI();
};
const acc = () => st.frames ? Math.round(100 * st.good / st.frames) : 100;

function updateUI() {
  $('cl').textContent = EX[cur].unit;
  $('count').textContent = cur === 'plank' ? (st.ms / 1000).toFixed(1) + 's' : st.reps;
  $('acc').textContent = acc() + '%';
}
function setMsg(t, cls) { $('msg').textContent = t; $('msg').className = 'msg ' + (cls || ''); }
function syncTabs() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.k === cur));
  $('hint').textContent = EX[cur].hint;
}

function draw(p, bad, now) {
  ctx.lineCap = 'round';
  BONES.forEach(([a, b]) => {
    if (p[a].v < .4 || p[b].v < .4) return;
    const k = key(a,b), isBad = bad.has(k), glow = (glowUntil[k] || 0) > now;
    const c = isBad ? '#ff3b4e' : '#22ff88';
    ctx.strokeStyle = c; ctx.shadowColor = glow ? '#c9ffe0' : c;      // green glow right after a fix
    ctx.shadowBlur = glow ? 40 : 10; ctx.lineWidth = glow ? 11 : 6;
    ctx.beginPath(); ctx.moveTo(p[a].x, p[a].y); ctx.lineTo(p[b].x, p[b].y); ctx.stroke();
  });
  const badJ = new Set(); bad.forEach(k => k.split('-').forEach(j => badJ.add(+j)));
  ctx.shadowBlur = 0;
  JOINTS.forEach(j => {
    if (p[j].v < .4) return;
    ctx.fillStyle = badJ.has(j) ? '#ff3b4e' : '#22ff88';
    ctx.beginPath(); ctx.arc(p[j].x, p[j].y, 7, 0, 7); ctx.fill();
  });
  if (p[0].v > .4) {   // stickman head
    const r = Math.max(16, Math.hypot(p[11].x - p[23].x, p[11].y - p[23].y) * .22);
    ctx.strokeStyle = '#22ff88'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(p[0].x, p[0].y, r, 0, 7); ctx.stroke();
  }
}

function onResults(r) {
  const now = performance.now(), dt = Math.min(now - (lastT || now), 100); lastT = now;
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!r.poseLandmarks) { setMsg('No person detected – step back so your full body is visible', 'bad'); return; }
  const p = r.poseLandmarks.map(l => ({ x: l.x * cv.width, y: l.y * cv.height, v: l.visibility ?? 1 }));
  const sum = S => Object.values(S).reduce((t, i) => t + p[i].v, 0);
  const S = sum(SIDE.L) >= sum(SIDE.R) ? SIDE.L : SIDE.R;     // analyse the side facing the camera
  const E = EX[cur], bad = new Set(); st.skip = false;
  let msg;
  if (E.need.some(k => p[S[k]].v < .45)) { msg = 'Show your full body from the side'; st.skip = true; }
  else msg = E.step(p, S, bad, dt);
  if (now < flashUntil) { flashKeys.forEach(k => bad.add(k)); msg = flashMsg; }
  if (!st.skip) { st.frames++; if (!bad.size) st.good++; }
  prevBad.forEach(k => { if (!bad.has(k)) glowUntil[k] = now + 900; });
  prevBad = bad;
  draw(p, bad, now); setMsg(msg, st.skip ? '' : bad.size ? 'bad' : 'good');
  if (bad.size && msg !== lastMsg) say(msg, true);
  lastMsg = msg; updateUI();
}

const pose = new Pose({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/${f}` });
pose.setOptions({ modelComplexity: 1, smoothLandmarks: true, minDetectionConfidence: .5, minTrackingConfidence: .5 });
pose.onResults(onResults);

async function loop() {
  if (!running) return;
  try { await pose.send({ image: video }); } catch (e) { console.error(e); }
  requestAnimationFrame(loop);
}
async function toggleCam() {
  if (running) {
    running = false; video.srcObject.getTracks().forEach(t => t.stop());
    ctx.clearRect(0, 0, cv.width, cv.height); $('cam').textContent = 'Start Camera'; setMsg('Camera stopped'); return;
  }
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    await video.play();
  } catch (e) { setMsg('Camera blocked – allow camera permission and retry', 'bad'); return; }
  cv.width = video.videoWidth; cv.height = video.videoHeight;
  running = true; $('cam').textContent = 'Stop Camera'; setMsg('Loading AI model (first time takes a few seconds)…'); loop();
}

async function finish() {
  if (st.reps === 0 && st.ms < 1000) { alert('Do at least one rep (or a few seconds of plank) first.'); return; }
  const body = { exercise: EX[cur].label, reps: st.reps, accuracy: acc(),
    seconds: cur === 'plank' ? Math.round(st.ms / 1000) : Math.round((performance.now() - startT) / 1000) };
  try { await fetch('/api/sessions', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(body) }); }
  catch (e) { alert('Backend is not running. Start it with: npm start'); return; }
  resetState(); loadHistory();
}
async function loadHistory() {
  try {
    const d = await (await fetch('/api/sessions')).json();
    $('hist').innerHTML = d.length ? d.slice(0, 15).map(s =>
      `<tr><td>${new Date(s.date).toLocaleDateString()}</td><td>${s.exercise}</td><td>${s.exercise === 'Plank' ? s.seconds + 's' : s.reps + ' reps'}</td><td>${s.accuracy}%</td></tr>`).join('')
      : '<tr><td colspan="4">No sessions yet – finish a workout to save it.</td></tr>';
  } catch (e) { $('hist').innerHTML = '<tr><td colspan="4">Backend offline – run <b>npm start</b></td></tr>'; }
}

$('tabs').innerHTML = Object.entries(EX).map(([k, e]) => `<button data-k="${k}">${e.label}</button>`).join('');
$('tabs').onclick = e => { const k = e.target.dataset.k; if (!k) return; cur = k; resetState(); syncTabs(); };
$('cam').onclick = toggleCam; $('fin').onclick = finish;
$('clr').onclick = async () => { if (confirm('Delete all saved sessions?')) { await fetch('/api/sessions', { method:'DELETE' }); loadHistory(); } };
resetState(); syncTabs(); loadHistory();
