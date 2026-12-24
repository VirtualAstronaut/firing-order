'use strict';

(() => {
  const MIC_NAMES = ['Outside', 'Engine bay', 'Cabin'];
  const SIM_RATE = 48000;

  const $ = (id) => document.getElementById(id);
  const el = {
    btnAudio: $('btn-audio'),
    volSlider: $('volume-slider'),
    volValue: $('volume-value'),
    btnVolDown: $('btn-vol-down'),
    btnVolUp: $('btn-vol-up'),
    engineNum: $('engine-num'),
    engineName: $('engine-name'),
    engineBlurb: $('engine-blurb'),
    btnPrev: $('btn-prev'),
    btnNext: $('btn-next'),
    rpmVal: $('rpm-val'),
    tachBar: $('tach-bar'),
    tachFill: $('tach-fill'),
    tachRedline: $('tach-redline'),
    tachBadge: $('tach-badge'),
    gVal: $('g-val'),
    gPos: $('g-pos'),
    gNeg: $('g-neg'),
    gPeakPos: $('g-peak-pos'),
    gPeakNeg: $('g-peak-neg'),
    gearVal: $('gear-val'),
    kmhVal: $('kmh-val'),
    kwVal: $('kw-val'),
    nmVal: $('nm-val'),
    mapVal: $('map-val'),
    scope: $('scope'),
    barGas: $('bar-gas'),
    barBrake: $('bar-brake'),
    barClutch: $('bar-clutch'),
    statusEngine: $('status-engine'),
    statusEvent: $('status-event'),
    statusNote: $('status-note'),
    statusCpu: $('status-cpu'),
    statusRate: $('status-rate'),
    btnIgnition: $('btn-ignition'),
    btnGearbox: $('btn-gearbox'),
    lblGearbox: $('lbl-gearbox'),
    btnTraction: $('btn-traction'),
    lblTraction: $('lbl-traction'),
    btnMic: $('btn-mic'),
    lblMic: $('lbl-mic'),
    btnAuto: $('btn-auto'),
    btnRecord: $('btn-record'),
    lblRecord: $('lbl-record'),
    pedalBrake: $('pedal-brake'),
    pedalClutch: $('pedal-clutch'),
    pedalGas: $('pedal-gas'),
    btnShiftDown: $('btn-shift-down'),
    btnShiftUp: $('btn-shift-up'),
    btnBlip: $('btn-blip'),
    latchSlider: $('latch-slider'),
    latchVal: $('latch-val'),
    engineGrid: $('engine-grid'),
    engineCount: $('engine-count'),
  };

  const presetBtns = Array.from(document.querySelectorAll('.preset-btn'));
  const scopeCtx = el.scope.getContext('2d');

  // App state
  let wasmBytes = null;
  let engines = [];
  let currentEngine = 0;
  let ctx = null;
  let node = null;
  let audioRunning = false;
  let starting = false;

  let volume = 0.8;
  let mic = 0;
  let autoGear = false;
  let traction = true;
  let autoDrive = false;
  let recording = false;
  let recChunks = [];
  let recCount = 0;

  // Input state
  let keyGas = false;
  let keyBrake = false;
  let keyClutch = false;
  const ptrGas = new Set();
  const ptrBrake = new Set();
  const ptrClutch = new Set();
  let latched = 0;
  let blipUntil = 0;

  // Display / smoothing state
  let lastTelem = null;
  let latestScope = null;
  let cpuLoad = 0;
  let peakPosG = 0;
  let peakNegG = 0;
  let peakPosAt = 0;
  let peakNegAt = 0;
  let noteText = '';
  let noteUntil = 0;

  function readCString(memory, ptr) {
    const bytes = new Uint8Array(memory.buffer);
    let end = ptr;
    while (end < bytes.length && bytes[end] !== 0) end++;
    return new TextDecoder('utf-8').decode(bytes.subarray(ptr, end));
  }

  function say(text, durationMs = 3500) {
    noteText = text;
    noteUntil = performance.now() + durationMs;
  }

  function post(msg) {
    if (node) node.port.postMessage(msg);
  }

  function sendPedals() {
    const gasHeld = keyGas || ptrGas.size > 0;
    const brakeHeld = keyBrake || ptrBrake.size > 0;
    const clutchHeld = keyClutch || ptrClutch.size > 0;
    const blipActive = performance.now() < blipUntil;

    const gas = Math.max(gasHeld ? 1 : 0, latched, blipActive ? 0.85 : 0);
    const brake = brakeHeld ? 0.85 : 0;
    const clutch = clutchHeld ? 1 : 0;

    el.pedalGas.classList.toggle('pressed', gasHeld);
    el.pedalBrake.classList.toggle('pressed', brakeHeld);
    el.pedalClutch.classList.toggle('pressed', clutchHeld);
    el.btnBlip.classList.toggle('pressed', blipActive);

    post({ type: 'pedals', gas, brake, clutch });
  }

  function setLatch(val) {
    latched = Math.max(0, Math.min(1, val));
    const pct = Math.round(latched * 100);
    el.latchSlider.value = String(pct);
    el.latchVal.textContent = pct + '%';
    for (const btn of presetBtns) {
      const bVal = Number(btn.dataset.latch);
      btn.classList.toggle('active', Math.abs(pct - bVal) <= 2 && (pct > 0 || bVal === 0));
    }
    if (latched > 0 && autoDrive) {
      setAutoDrive(false);
    }
    sendPedals();
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1.5, v));
    const pct = Math.round(volume * 100);
    el.volSlider.value = String(pct);
    el.volValue.textContent = pct + '%';
    post({ type: 'volume', volume });
  }

  function setMic(m) {
    mic = ((m % 3) + 3) % 3;
    el.lblMic.textContent = MIC_NAMES[mic];
    post({ type: 'mic', mic });
  }

  function setAutoGear(on) {
    autoGear = !!on;
    el.lblGearbox.textContent = autoGear ? 'Automatic' : 'Manual';
    el.btnGearbox.classList.toggle('active', autoGear);
    post({ type: 'autoGear', on: autoGear });
    say(autoGear ? 'Automatic gearbox: just use gas and brake' : 'Manual gearbox: X shifts up, Z shifts down');
  }

  function setTraction(on) {
    traction = !!on;
    el.lblTraction.textContent = traction ? 'on' : 'off';
    el.btnTraction.classList.toggle('active', traction);
    post({ type: 'traction', on: traction });
    say(traction ? 'Traction control on' : 'Traction control off: expect wheelspin');
  }

  function setAutoDrive(on) {
    autoDrive = !!on;
    el.btnAuto.classList.toggle('active', autoDrive);
    post({ type: 'autoDrive', on: autoDrive });
    if (autoDrive) say('Auto-drive on — touch gas or brake to take over');
  }

  function selectEngine(idx) {
    if (engines.length === 0) return;
    currentEngine = ((idx % engines.length) + engines.length) % engines.length;
    latched = 0;
    setLatch(0);
    peakPosG = 0;
    peakNegG = 0;
    updateEngineHeader();
    renderEngineGridActive();
    post({ type: 'engine', index: currentEngine });
  }

  function updateEngineHeader() {
    const e = engines[currentEngine];
    if (!e) return;
    el.engineNum.textContent = String(e.index + 1).padStart(2, '0');
    el.engineName.textContent = e.name;
    el.engineBlurb.textContent = e.blurb;
    const redlinePct = 100 - (1 / 1.08 - 0.03) * 100;
    el.tachRedline.style.width = redlinePct.toFixed(1) + '%';
  }

  function renderEngineGrid() {
    el.engineCount.textContent = engines.length + ' engines';
    el.engineGrid.innerHTML = '';
    for (const e of engines) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'engine-item' + (e.index === currentEngine ? ' active' : '');
      btn.dataset.index = String(e.index);
      btn.title = e.blurb;

      const left = document.createElement('span');
      left.className = 'engine-item-left';

      const idx = document.createElement('span');
      idx.className = 'engine-item-idx mono';
      idx.textContent = String(e.index + 1).padStart(2, '0');

      const name = document.createElement('span');
      name.className = 'engine-item-name';
      name.textContent = e.name;

      left.appendChild(idx);
      left.appendChild(name);

      const rpm = document.createElement('span');
      rpm.className = 'engine-item-rpm mono';
      rpm.textContent = e.isFlap ? 'flap' : (e.redline / 1000).toFixed(e.redline % 1000 === 0 ? 0 : 1) + 'k';

      btn.appendChild(left);
      btn.appendChild(rpm);
      btn.addEventListener('click', () => {
        selectEngine(e.index);
        if (!audioRunning && !starting) startAudio();
      });
      el.engineGrid.appendChild(btn);
    }
  }

  function renderEngineGridActive() {
    for (const child of el.engineGrid.children) {
      child.classList.toggle('active', Number(child.dataset.index) === currentEngine);
    }
  }

  // WAV export from recorded 48 kHz interleaved float32 chunks
  function saveWav(chunks) {
    let totalSamples = 0;
    for (const c of chunks) totalSamples += c.length;
    if (totalSamples === 0) {
      say('Nothing recorded');
      return;
    }
    const dataBytes = totalSamples * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 2, true);
    view.setUint32(24, SIM_RATE, true);
    view.setUint32(28, SIM_RATE * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    let off = 44;
    for (const chunk of chunks) {
      for (let i = 0; i < chunk.length; i++) {
        const s = Math.max(-1, Math.min(1, chunk[i]));
        view.setInt16(off, Math.round(s * 32767), true);
        off += 2;
      }
    }
    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const name = engines[currentEngine] ? engines[currentEngine].name.toLowerCase().replace(/[^a-z0-9]+/g, '_') : 'engine';
    a.href = url;
    a.download = `firing_order_${name}_${++recCount}.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    say('Saved ' + a.download);
  }

  function toggleRecording() {
    if (!audioRunning) {
      say('Start the engine before recording');
      return;
    }
    if (!recording) {
      recording = true;
      recChunks = [];
      el.btnRecord.classList.add('recording');
      el.lblRecord.textContent = 'Stop rec';
      post({ type: 'record', on: true });
      say('Recording 48 kHz WAV...');
    } else {
      recording = false;
      el.btnRecord.classList.remove('recording');
      el.lblRecord.textContent = 'Record';
      post({ type: 'record', on: false });
    }
  }

  // Fetch WASM and read the engine catalog immediately without calibrating engine 0
  async function preloadCatalog() {
    try {
      const res = await fetch('./firing-order.wasm');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      wasmBytes = await res.arrayBuffer();
      const mod = await WebAssembly.compile(wasmBytes.slice(0));
      const imports = {};
      for (const imp of WebAssembly.Module.imports(mod)) {
        if (imp.kind !== 'function') continue;
        if (!imports[imp.module]) imports[imp.module] = {};
        if (imp.module === 'wasi_snapshot_preview1' && imp.name === 'proc_exit') {
          imports[imp.module][imp.name] = (code) => { throw new Error('WASM exited ' + code); };
        } else {
          imports[imp.module][imp.name] = () => 0;
        }
      }
      const instance = await WebAssembly.instantiate(mod, imports);
      const e = instance.exports;
      if (e._initialize) e._initialize();
      const count = e.fo_load_specs();
      const list = [];
      for (let i = 0; i < count; i++) {
        list.push({
          index: i,
          name: readCString(e.memory, e.fo_engine_name(i)),
          blurb: readCString(e.memory, e.fo_engine_blurb(i)),
          redline: e.fo_engine_redline(i),
          idle: e.fo_engine_idle(i),
          gears: e.fo_engine_gears(i),
          isProp: e.fo_engine_is_prop(i) !== 0,
          isFlap: e.fo_engine_is_flap(i) !== 0,
        });
      }
      engines = list;
      updateEngineHeader();
      renderEngineGrid();
    } catch (err) {
      el.statusEngine.textContent = 'failed to load firing-order.wasm: ' + err.message;
      el.statusEngine.className = 'status-text mono error';
    }
  }

  async function startAudio() {
    if (starting) return;
    if (audioRunning && ctx) {
      if (ctx.state === 'running') {
        await ctx.suspend();
        el.btnAudio.textContent = 'Resume audio';
        el.btnAudio.classList.remove('running');
        el.statusEngine.textContent = 'paused';
        el.statusEngine.className = 'status-text mono';
      } else {
        await ctx.resume();
        el.btnAudio.textContent = 'Pause audio';
        el.btnAudio.classList.add('running');
      }
      return;
    }

    starting = true;
    el.btnAudio.textContent = 'Starting...';
    el.btnAudio.disabled = true;

    try {
      if (!wasmBytes) {
        const res = await fetch('./firing-order.wasm');
        if (!res.ok) throw new Error('Could not load firing-order.wasm (HTTP ' + res.status + ')');
        wasmBytes = await res.arrayBuffer();
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API is not supported in this browser');

      try {
        ctx = new AudioCtx({ sampleRate: SIM_RATE, latencyHint: 'interactive' });
      } catch {
        ctx = new AudioCtx();
      }
      if (!ctx.audioWorklet) {
        throw new Error('AudioWorklet is not supported in this browser (use HTTPS or a modern browser)');
      }

      const workletRes = await fetch('./worklet.js', { credentials: 'same-origin' });
      if (!workletRes.ok) throw new Error('Could not load worklet.js (HTTP ' + workletRes.status + ')');
      const workletUrl = URL.createObjectURL(new Blob([await workletRes.text()], { type: 'text/javascript' }));
      try {
        await ctx.audioWorklet.addModule(workletUrl);
      } finally {
        URL.revokeObjectURL(workletUrl);
      }
      node = new AudioWorkletNode(ctx, 'firing-order-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: {
          wasmBytes: wasmBytes.slice(0),
          engineIndex: currentEngine,
          volume,
          mic,
          traction,
          autoGear,
          autoDrive,
        },
      });

      node.port.onmessage = (ev) => {
        const m = ev.data;
        if (!m) return;
        if (m.type === 'ready') {
          if (engines.length === 0) {
            engines = m.engines;
            updateEngineHeader();
            renderEngineGrid();
          }
          audioRunning = true;
          starting = false;
          el.btnAudio.disabled = false;
          el.btnAudio.textContent = 'Pause audio';
          el.btnAudio.classList.add('running');
          el.statusRate.textContent = (m.sampleRate / 1000).toFixed(m.sampleRate % 1000 ? 1 : 0) + ' kHz';
          post({ type: 'engine', index: currentEngine });
          post({ type: 'volume', volume });
          post({ type: 'mic', mic });
          post({ type: 'traction', on: traction });
          post({ type: 'autoGear', on: autoGear });
          post({ type: 'autoDrive', on: autoDrive });
          sendPedals();
        } else if (m.type === 'error') {
          starting = false;
          el.btnAudio.disabled = false;
          el.btnAudio.textContent = 'Retry';
          el.statusEngine.textContent = 'audio error: ' + m.message;
          el.statusEngine.className = 'status-text mono error';
        } else if (m.type === 'telemetry') {
          lastTelem = m.data;
          cpuLoad = m.cpu;
          latestScope = m.scope;
          if (lastTelem[23] > 0.5) {
            say('Too fast for that gear: it would over-rev the engine');
          }
        } else if (m.type === 'recChunk') {
          recChunks.push(m.data);
        } else if (m.type === 'recDone') {
          saveWav(recChunks);
          recChunks = [];
        }
      };

      node.connect(ctx.destination);
      if (ctx.state === 'suspended') await ctx.resume();
    } catch (err) {
      starting = false;
      el.btnAudio.disabled = false;
      el.btnAudio.textContent = 'Start engine';
      el.statusEngine.textContent = String(err && err.message ? err.message : err);
      el.statusEngine.className = 'status-text mono error';
    }
  }

  function drawScope() {
    const w = el.scope.width;
    const h = el.scope.height;
    scopeCtx.clearRect(0, 0, w, h);

    // Subtle baseline
    scopeCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    scopeCtx.lineWidth = 1;
    scopeCtx.beginPath();
    scopeCtx.moveTo(0, h / 2);
    scopeCtx.lineTo(w, h / 2);
    scopeCtx.stroke();

    if (!latestScope) return;
    scopeCtx.strokeStyle = '#42d67c';
    scopeCtx.lineWidth = 1.6;
    scopeCtx.beginPath();
    const len = latestScope.length;
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * w;
      const y = h / 2 - Math.max(-1, Math.min(1, latestScope[i])) * (h * 0.44);
      if (i === 0) scopeCtx.moveTo(x, y);
      else scopeCtx.lineTo(x, y);
    }
    scopeCtx.stroke();
  }

  function renderFrame() {
    const now = performance.now();
    if (blipUntil > 0 && now >= blipUntil) {
      blipUntil = 0;
      sendPedals();
    }

    if (lastTelem && engines[currentEngine]) {
      const t = lastTelem;
      const spec = engines[currentEngine];
      const rpm = t[0];
      const throttle = t[1];
      const brake = t[3];
      const clutch = t[4];
      const map = t[5];
      const kmh = t[7];
      const kw = t[8];
      const nm = t[9];
      const slip = t[10];
      const g = t[11];
      const gear = t[12];
      const running = t[13] > 0.5;
      const limiter = t[14] > 0.5;
      const clutchSlip = t[16] > 0.5;
      const tcCut = t[17] > 0.5;
      const launch = t[18] > 0.5;

      const scale = spec.redline * 1.08;
      const rpmPct = Math.max(0, Math.min(100, (rpm / scale) * 100));
      el.rpmVal.textContent = Math.round(rpm).toLocaleString('en-US');
      el.tachBar.style.width = rpmPct.toFixed(1) + '%';
      el.tachBar.style.backgroundSize = `${Math.max(100, el.tachFill.clientWidth || 400)}px 100%`;
      el.tachFill.setAttribute('aria-valuenow', String(Math.round(rpmPct)));

      const shiftNow = gear > 0 && gear < spec.gears && rpm > spec.redline * 0.93;
      if (limiter) {
        el.tachBadge.textContent = 'LIMIT';
        el.tachBadge.className = 'tach-badge mono limit';
      } else if (shiftNow) {
        el.tachBadge.textContent = '▲ SHIFT';
        el.tachBadge.className = 'tach-badge mono shift';
      } else {
        el.tachBadge.textContent = '';
        el.tachBadge.className = 'tach-badge mono';
      }

      // G-meter with peak hold (decays smoothly after 1.2s)
      const gShown = Math.abs(g) < 0.005 ? 0 : g;
      el.gVal.textContent = (gShown >= 0 ? '+' : '') + gShown.toFixed(2);
      const gNorm = Math.max(-1, Math.min(1, g / 1.6));
      if (gNorm >= 0) {
        el.gPos.style.width = (gNorm * 50).toFixed(1) + '%';
        el.gNeg.style.width = '0%';
      } else {
        el.gNeg.style.width = (-gNorm * 50).toFixed(1) + '%';
        el.gPos.style.width = '0%';
      }

      if (g > peakPosG) { peakPosG = g; peakPosAt = now; }
      else if (now - peakPosAt > 1200) peakPosG = Math.max(0, peakPosG - 0.015);
      if (g < peakNegG) { peakNegG = g; peakNegAt = now; }
      else if (now - peakNegAt > 1200) peakNegG = Math.min(0, peakNegG + 0.015);

      const pp = Math.min(1, peakPosG / 1.6) * 50;
      const pn = Math.min(1, -peakNegG / 1.6) * 50;
      el.gPeakPos.style.left = `calc(50% + ${pp.toFixed(1)}%)`;
      el.gPeakPos.style.opacity = peakPosG > 0.06 ? '0.9' : '0';
      el.gPeakNeg.style.left = `calc(50% - ${pn.toFixed(1)}%)`;
      el.gPeakNeg.style.opacity = peakNegG < -0.06 ? '0.9' : '0';

      el.gearVal.textContent = spec.isProp ? 'PROP' : (gear === 0 ? 'N' : String(Math.round(gear)));
      el.kmhVal.textContent = String(Math.round(kmh));
      el.kwVal.textContent = String(Math.round(kw));
      el.nmVal.textContent = String(Math.round(nm));
      el.mapVal.textContent = (map * 1.013).toFixed(2);

      el.barGas.style.width = (Math.max(0, Math.min(1, throttle)) * 100).toFixed(1) + '%';
      el.barBrake.style.width = (Math.max(0, Math.min(1, brake)) * 100).toFixed(1) + '%';
      el.barClutch.style.width = (Math.max(0, Math.min(1, 1 - clutch)) * 100).toFixed(1) + '%';

      el.btnIgnition.classList.toggle('active', running);
      if (ctx && ctx.state === 'running') {
        el.statusEngine.textContent = running ? 'engine running' : 'engine off (E to start)';
        el.statusEngine.className = 'status-text mono ' + (running ? 'running' : 'off');
      }

      if (launch) {
        el.statusEvent.textContent = 'launch control: release brake';
        el.statusEvent.className = 'status-event mono';
      } else if (Math.abs(slip) > 0.3 && kmh > 1) {
        el.statusEvent.textContent = slip > 0 ? 'wheelspin' : 'wheels locking';
        el.statusEvent.className = 'status-event mono danger';
      } else if (tcCut) {
        el.statusEvent.textContent = 'traction control';
        el.statusEvent.className = 'status-event mono';
      } else if (clutchSlip) {
        el.statusEvent.textContent = 'clutch slipping';
        el.statusEvent.className = 'status-event mono muted';
      } else {
        el.statusEvent.textContent = '';
      }

      el.statusCpu.textContent = 'cpu ' + Math.round(cpuLoad * 100) + '%';
      if (cpuLoad > 0.92 && now >= noteUntil) {
        el.statusNote.textContent = 'Audio thread near limit on this device';
      } else {
        el.statusNote.textContent = now < noteUntil ? noteText : '';
      }

      drawScope();
    } else if (now < noteUntil) {
      el.statusNote.textContent = noteText;
    }

    requestAnimationFrame(renderFrame);
  }

  // Bind multi-touch pointer pedals so Brake + Gas can be held together on phones
  function bindPedal(button, set) {
    const release = (ev) => {
      if (set.delete(ev.pointerId)) sendPedals();
    };
    button.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!audioRunning && !starting) startAudio();
      if (autoDrive && (button === el.pedalGas || button === el.pedalBrake)) {
        setAutoDrive(false);
        say('Auto-drive off, you have the pedals');
      }
      if (button === el.pedalGas || button === el.pedalBrake) {
        if (latched > 0) setLatch(0);
      }
      try { button.setPointerCapture(ev.pointerId); } catch {}
      set.add(ev.pointerId);
      sendPedals();
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  }

  bindPedal(el.pedalGas, ptrGas);
  bindPedal(el.pedalBrake, ptrBrake);
  bindPedal(el.pedalClutch, ptrClutch);

  el.btnBlip.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (!audioRunning && !starting) startAudio();
    if (autoDrive) setAutoDrive(false);
    blipUntil = performance.now() + 240;
    sendPedals();
  });

  el.btnShiftUp.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (!audioRunning && !starting) startAudio();
    el.btnShiftUp.classList.add('pressed');
    post({ type: 'shift', dir: 1 });
  });
  el.btnShiftUp.addEventListener('pointerup', () => el.btnShiftUp.classList.remove('pressed'));
  el.btnShiftUp.addEventListener('pointercancel', () => el.btnShiftUp.classList.remove('pressed'));

  el.btnShiftDown.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (!audioRunning && !starting) startAudio();
    el.btnShiftDown.classList.add('pressed');
    post({ type: 'shift', dir: -1 });
  });
  el.btnShiftDown.addEventListener('pointerup', () => el.btnShiftDown.classList.remove('pressed'));
  el.btnShiftDown.addEventListener('pointercancel', () => el.btnShiftDown.classList.remove('pressed'));

  el.btnAudio.addEventListener('click', startAudio);
  el.btnPrev.addEventListener('click', () => selectEngine(currentEngine - 1));
  el.btnNext.addEventListener('click', () => selectEngine(currentEngine + 1));
  el.btnVolDown.addEventListener('click', () => setVolume(volume - 0.1));
  el.btnVolUp.addEventListener('click', () => setVolume(volume + 0.1));
  el.volSlider.addEventListener('input', () => setVolume(Number(el.volSlider.value) / 100));

  el.btnIgnition.addEventListener('click', () => {
    if (!audioRunning && !starting) { startAudio(); return; }
    post({ type: 'ignition' });
  });
  el.btnGearbox.addEventListener('click', () => setAutoGear(!autoGear));
  el.btnTraction.addEventListener('click', () => setTraction(!traction));
  el.btnMic.addEventListener('click', () => setMic(mic + 1));
  el.btnAuto.addEventListener('click', () => {
    setAutoDrive(!autoDrive);
    if (autoDrive && !audioRunning && !starting) startAudio();
  });
  el.btnRecord.addEventListener('click', toggleRecording);

  el.latchSlider.addEventListener('input', () => {
    if (!audioRunning && !starting) startAudio();
    setLatch(Number(el.latchSlider.value) / 100);
  });
  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      if (!audioRunning && !starting) startAudio();
      setLatch(Number(btn.dataset.latch) / 100);
    });
  }

  // Keyboard controls matching the terminal dashboard
  window.addEventListener('keydown', (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' && ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;

    const k = ev.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      ev.preventDefault();
    }

    if (k === 'w' || k === 'arrowup') {
      if (!audioRunning && !starting) startAudio();
      if (!keyGas) {
        if (autoDrive) { setAutoDrive(false); say('Auto-drive off, you have the pedals'); }
        if (latched > 0) setLatch(0);
        keyGas = true;
        sendPedals();
      }
      return;
    }
    if (k === 's' || k === 'arrowdown') {
      if (!audioRunning && !starting) startAudio();
      if (!keyBrake) {
        if (autoDrive) { setAutoDrive(false); say('Auto-drive off, you have the pedals'); }
        if (latched > 0) setLatch(0);
        keyBrake = true;
        sendPedals();
      }
      return;
    }
    if (k === 'v') {
      if (!keyClutch) { keyClutch = true; sendPedals(); }
      return;
    }
    if (ev.repeat && k !== '+' && k !== '=' && k !== '-') return;

    if (k === ' ') {
      if (!audioRunning && !starting) startAudio();
      if (autoDrive) setAutoDrive(false);
      blipUntil = performance.now() + 240;
      sendPedals();
    } else if (k >= '0' && k <= '9') {
      if (!audioRunning && !starting) startAudio();
      setLatch(k === '0' ? 0 : Number(k) / 9);
    } else if (k === 'arrowright' || k === 'n') {
      selectEngine(currentEngine + 1);
    } else if (k === 'arrowleft' || k === 'p') {
      selectEngine(currentEngine - 1);
    } else if (k === 'x') {
      if (!audioRunning && !starting) startAudio();
      post({ type: 'shift', dir: 1 });
    } else if (k === 'z') {
      if (!audioRunning && !starting) startAudio();
      post({ type: 'shift', dir: -1 });
    } else if (k === 'e') {
      if (!audioRunning && !starting) startAudio();
      else post({ type: 'ignition' });
    } else if (k === 'a') {
      setAutoDrive(!autoDrive);
      if (autoDrive && !audioRunning && !starting) startAudio();
    } else if (k === 'g') {
      setAutoGear(!autoGear);
    } else if (k === 't') {
      setTraction(!traction);
    } else if (k === 'c') {
      setMic(mic + 1);
    } else if (k === '+' || k === '=') {
      setVolume(volume + 0.1);
    } else if (k === '-') {
      setVolume(volume - 0.1);
    } else if (k === 'r') {
      toggleRecording();
    }
  });

  window.addEventListener('keyup', (ev) => {
    const k = ev.key.toLowerCase();
    if (k === 'w' || k === 'arrowup') { keyGas = false; sendPedals(); }
    else if (k === 's' || k === 'arrowdown') { keyBrake = false; sendPedals(); }
    else if (k === 'v') { keyClutch = false; sendPedals(); }
  });

  const releaseAll = () => {
    keyGas = keyBrake = keyClutch = false;
    ptrGas.clear();
    ptrBrake.clear();
    ptrClutch.clear();
    sendPedals();
  };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
  });

  drawScope();
  preloadCatalog();
  requestAnimationFrame(renderFrame);
})();
