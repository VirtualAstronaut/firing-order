'use strict';

(() => {
  const MIC_NAMES = ['Outside', 'Engine bay', 'Cabin'];
  const CAM_NAMES = ['Chase', 'Cabin', 'Flyby'];
  const CAM_TO_MIC = [0, 2, 0];
  const SIM_RATE = 48000;

  const $ = (id) => document.getElementById(id);
  const el = {
    btnModeTui: $('btn-mode-tui'),
    btnModeCruise: $('btn-mode-cruise'),
    modeTui: $('mode-tui'),
    modeCruise: $('mode-cruise'),
    topCpu: $('top-cpu'),
    btnAudio: $('btn-audio'),

    // TUI elements
    engineGrid: $('engine-grid'),
    engineBlurb: $('engine-blurb'),
    rpmVal: $('rpm-val'),
    tachFill: $('tach-fill'),
    tachBar: $('tach-bar'),
    tachBadge: $('tach-badge'),
    gVal: $('g-val'),
    gPos: $('g-pos'),
    gNeg: $('g-neg'),
    gPeakPos: $('g-peak-pos'),
    gPeakNeg: $('g-peak-neg'),
    barGas: $('bar-gas'),
    barBrake: $('bar-brake'),
    barClutch: $('bar-clutch'),
    gearVal: $('gear-val'),
    kmhVal: $('kmh-val'),
    kwVal: $('kw-val'),
    nmVal: $('nm-val'),
    mapVal: $('map-val'),
    btnGearbox: $('btn-gearbox'),
    lblGearbox: $('lbl-gearbox'),
    btnTraction: $('btn-traction'),
    lblTraction: $('lbl-traction'),
    btnMic: $('btn-mic'),
    lblMic: $('lbl-mic'),
    btnVolDown: $('btn-vol-down'),
    btnVolUp: $('btn-vol-up'),
    volValue: $('volume-value'),
    statusCpu: $('status-cpu'),
    statusEngine: $('status-engine'),
    statusRec: $('status-rec'),
    statusEvent: $('status-event'),
    statusNote: $('status-note'),

    // Clickable TUI legend
    legGas: $('leg-gas'),
    legBrake: $('leg-brake'),
    legClutch: $('leg-clutch'),
    legBlip: $('leg-blip'),
    legShiftUp: $('leg-shift-up'),
    legShiftDn: $('leg-shift-dn'),
    btnGearboxLeg: $('btn-gearbox-leg'),
    btnTractionLeg: $('btn-traction-leg'),
    btnIgnition: $('btn-ignition'),
    btnAuto: $('btn-auto'),
    btnPrev: $('btn-prev'),
    btnNext: $('btn-next'),
    btnMicLeg: $('btn-mic-leg'),
    btnRecord: $('btn-record'),
    lblRecord: $('lbl-record'),
    legMode: $('leg-mode'),

    // Mobile TUI touch pedals
    pedalBrake: $('pedal-brake'),
    pedalClutch: $('pedal-clutch'),
    btnBlip: $('btn-blip'),
    pedalGas: $('pedal-gas'),

    // Cruise elements
    cruiseCanvas: $('cruise-canvas'),
    cruiseTopHud: $('cruise-top-hud'),
    hudZone: $('hud-zone'),
    hudGrade: $('hud-grade'),
    hudEcho: $('hud-echo'),
    cruiseDrawer: $('cruise-drawer'),
    drawerClose: $('drawer-close'),
    cruiseEngineList: $('cruise-engine-list'),
    cruiseLegend: $('cruise-legend'),
    cruiseHud: $('cruise-hud'),
    hudEngNum: $('hud-eng-num'),
    hudEngName: $('hud-eng-name'),
    hudEvent: $('hud-event'),
    hudRpm: $('hud-rpm'),
    hudTachBar: $('hud-tach-bar'),
    hudShift: $('hud-shift'),
    hudGear: $('hud-gear'),
    hudKmh: $('hud-kmh'),
    hudMap: $('hud-map'),
    hudG: $('hud-g'),
    cruisePrev: $('cruise-prev'),
    cruiseEngineBtn: $('cruise-engine-btn'),
    cbtnEngLabel: $('cbtn-eng-label'),
    cruiseNext: $('cruise-next'),
    cruiseCam: $('cruise-cam'),
    lblCam: $('lbl-cam'),
    cruiseGearbox: $('cruise-gearbox'),
    lblCGearbox: $('lbl-c-gearbox'),
    cruiseTraction: $('cruise-traction'),
    lblCTraction: $('lbl-c-traction'),
    cruiseAuto: $('cruise-auto'),
    cruiseIgn: $('cruise-ign'),
    cruiseRec: $('cruise-rec'),
    lblCRec: $('lbl-c-rec'),
    cruiseHudToggle: $('cruise-hud-toggle'),
    cruiseDeckToggle: $('cruise-deck-toggle'),
    cruiseDeck: $('cruise-deck'),
    btnSteerLeft: $('btn-steer-left'),
    btnSteerRight: $('btn-steer-right'),
    cShiftDown: $('c-shift-down'),
    cShiftUp: $('c-shift-up'),
    cClutch: $('c-clutch'),
    cBlip: $('c-blip'),
    cBrake: $('c-brake'),
    cGas: $('c-gas'),
  };

  const cruise = window.CruiseWorld ? new window.CruiseWorld(el.cruiseCanvas) : null;

  // App state
  let mode = 'tui';
  let hudVisible = true;
  let deckVisible = window.matchMedia && (window.matchMedia('(max-width: 760px)').matches || window.matchMedia('(pointer: coarse)').matches);
  let drawerOpen = false;
  let camMode = 0;
  let wasmBytes = null;
  let engines = [];
  let currentEngine = 0;
  let switchingTo = -1;        // >= 0 while waiting for WASM telemetry to confirm new engine index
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
  let keySteerL = false;
  let keySteerR = false;
  const ptrGas = new Set();
  const ptrBrake = new Set();
  const ptrClutch = new Set();
  const ptrSteerL = new Set();
  const ptrSteerR = new Set();
  let padSteer = 0;
  let padGas = 0;
  let padBrake = 0;
  let padClutch = false;
  let padPrevButtons = [];
  let latched = 0;
  let blipUntil = 0;
  let plainCtrlDown = false;
  let ctrlUsedAsMod = false;

  // Telemetry & UI timers
  let lastTelem = null;
  let cpuLoad = 0;
  let sampleRateShown = 48000;
  let peakPosG = 0;
  let peakNegG = 0;
  let peakPosAt = 0;
  let peakNegAt = 0;
  let noteText = '';
  let noteUntil = 0;
  let lastWorldSent = 0;
  let legendTimer = null;
  let lastFrameTime = performance.now();
  let cruiseState = { reverse: false, reverseKmh: 0, zone: 'Valley Straight', grade: 0, tunnel: 0, wall: 0, flybyActive: false, flybyDist: 14, flybyPan: 0 };

  function readCString(memory, ptr) {
    const bytes = new Uint8Array(memory.buffer);
    let end = ptr;
    while (end < bytes.length && bytes[end] !== 0) end++;
    return new TextDecoder('utf-8').decode(bytes.subarray(ptr, end));
  }

  function say(text, durationMs = 3000) {
    noteText = text;
    noteUntil = performance.now() + durationMs;
  }

  function post(msg) {
    if (node) node.port.postMessage(msg);
  }

  function blurFocus(target) {
    if (target && typeof target.blur === 'function') target.blur();
  }

  function formatRedline(redline, isFlap) {
    if (isFlap) return 'flap';
    return (redline / 1000).toFixed(redline % 1000 === 0 ? 0 : 1) + 'k';
  }

  async function instantiateWasm(bytes) {
    const mod = await WebAssembly.compile(bytes);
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
    return WebAssembly.instantiate(mod, imports);
  }

  function applyDeckVisibility() {
    el.cruiseDeck.classList.toggle('hidden-deck', !deckVisible);
    el.cruiseDeckToggle.classList.toggle('active', deckVisible);
  }

  function flashCruiseLegend() {
    el.cruiseLegend.classList.remove('faded');
    clearTimeout(legendTimer);
    legendTimer = setTimeout(() => {
      el.cruiseLegend.classList.add('faded');
    }, 4500);
  }

  function setDrawerOpen(open) {
    drawerOpen = !!open;
    el.cruiseDrawer.classList.toggle('hidden', !drawerOpen);
    el.cruiseEngineBtn.setAttribute('aria-expanded', String(drawerOpen));
    if (!drawerOpen) blurFocus(document.activeElement);
  }

  function setMode(nextMode) {
    if (mode === nextMode) return;
    mode = nextMode;
    setDrawerOpen(false);
    document.body.className = mode === 'cruise' ? 'mode-cruise' : 'mode-tui';
    el.modeTui.classList.toggle('hidden', mode !== 'tui');
    el.modeCruise.classList.toggle('hidden', mode !== 'cruise');
    el.btnModeTui.classList.toggle('active', mode === 'tui');
    el.btnModeCruise.classList.toggle('active', mode === 'cruise');
    el.btnModeTui.setAttribute('aria-selected', String(mode === 'tui'));
    el.btnModeCruise.setAttribute('aria-selected', String(mode === 'cruise'));

    // Keep audio stream alive continuously — only switch acoustic routing
    if (mode === 'tui') {
      if (cruise) cruise.resetDriveState();
      post({ type: 'world', grade: 0, tunnel: 0, wall: 0 });
      post({ type: 'flyby', active: false, dist: 10, pan: 0 });
      post({ type: 'mic', mic });
    } else {
      post({ type: 'mic', mic: CAM_TO_MIC[camMode] });
      if (cruise) cruise.setCameraMode(camMode);
      lastWorldSent = 0;
      applyDeckVisibility();
      flashCruiseLegend();
    }
  }

  function sendPedals() {
    const gasHeld = keyGas || ptrGas.size > 0;
    const brakeHeld = keyBrake || ptrBrake.size > 0;
    const clutchHeld = keyClutch || ptrClutch.size > 0 || padClutch;
    const steerL = keySteerL || ptrSteerL.size > 0;
    const steerR = keySteerR || ptrSteerR.size > 0;
    const blipActive = performance.now() < blipUntil;

    const gas = Math.max(gasHeld ? 1 : 0, padGas, latched, blipActive ? 0.85 : 0);
    const brake = Math.max(brakeHeld ? 0.85 : 0, padBrake * 0.9);
    const clutch = clutchHeld ? 1 : 0;

    el.pedalGas.classList.toggle('pressed', gasHeld || padGas > 0.1);
    el.cGas.classList.toggle('pressed', gasHeld || padGas > 0.1);
    el.pedalBrake.classList.toggle('pressed', brakeHeld || padBrake > 0.1);
    el.cBrake.classList.toggle('pressed', brakeHeld || padBrake > 0.1);
    el.pedalClutch.classList.toggle('pressed', clutchHeld);
    el.cClutch.classList.toggle('pressed', clutchHeld);
    el.btnSteerLeft.classList.toggle('pressed', steerL);
    el.btnSteerRight.classList.toggle('pressed', steerR);

    post({ type: 'pedals', gas, brake, clutch });
  }

  function currentSteerInput() {
    const l = (keySteerL || ptrSteerL.size > 0) ? -1 : 0;
    const r = (keySteerR || ptrSteerR.size > 0) ? 1 : 0;
    const k = l + r;
    if (k !== 0) return k;
    return Math.abs(padSteer) > 0.08 ? padSteer : 0;
  }

  function setLatch(val) {
    latched = Math.max(0, Math.min(1, val));
    if (latched > 0 && autoDrive) setAutoDrive(false);
    sendPedals();
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1.5, v));
    el.volValue.textContent = Math.round(volume * 100) + '%';
    post({ type: 'volume', volume });
  }

  function cyclePerspective() {
    if (mode === 'tui') {
      mic = (mic + 1) % 3;
      el.lblMic.textContent = MIC_NAMES[mic];
      post({ type: 'mic', mic });
    } else {
      camMode = (camMode + 1) % 3;
      el.lblCam.textContent = CAM_NAMES[camMode];
      if (cruise) cruise.setCameraMode(camMode);
      post({ type: 'mic', mic: CAM_TO_MIC[camMode] });
      if (camMode !== 2) post({ type: 'flyby', active: false, dist: 10, pan: 0 });
      say(`Camera: ${CAM_NAMES[camMode]}`);
    }
  }

  function setAutoGear(on) {
    autoGear = !!on;
    el.lblGearbox.textContent = autoDrive ? 'auto-drive' : (autoGear ? 'automatic' : 'manual');
    el.lblCGearbox.textContent = autoGear ? 'Auto' : 'Manual';
    el.cruiseGearbox.classList.toggle('active', autoGear);
    post({ type: 'autoGear', on: autoGear });
    say(autoGear ? 'Automatic gearbox' : 'Manual gearbox: Shift/X up, Ctrl/Z down');
  }

  function setTraction(on) {
    traction = !!on;
    const txt = traction ? 'on' : 'off';
    el.lblTraction.textContent = txt;
    el.lblCTraction.textContent = txt;
    el.cruiseTraction.classList.toggle('active', traction);
    post({ type: 'traction', on: traction });
    say(traction ? 'Traction control on' : 'Traction control off: expect wheelspin');
  }

  function setAutoDrive(on) {
    autoDrive = !!on;
    el.lblGearbox.textContent = autoDrive ? 'auto-drive' : (autoGear ? 'automatic' : 'manual');
    el.cruiseAuto.classList.toggle('active', autoDrive);
    post({ type: 'autoDrive', on: autoDrive });
    if (autoDrive) say('Auto-drive on — press gas or brake to take over');
  }

  // Explicit clean handoff when changing engines (no phantom R, stale speed, or mismatched RPM)
  function selectEngine(idx) {
    if (engines.length === 0) return;
    currentEngine = ((idx % engines.length) + engines.length) % engines.length;
    switchingTo = audioRunning ? currentEngine : -1;
    latched = 0;
    peakPosG = 0;
    peakNegG = 0;
    if (cruise) cruise.resetDriveState();
    sendPedals();
    updateEngineHeader();
    renderCatalogActive();
    setDrawerOpen(false);
    post({ type: 'engine', index: currentEngine });
    // Keep auto-drive active if it was on; re-assert preferences after switch
    if (autoDrive) post({ type: 'autoDrive', on: true });
    post({ type: 'autoGear', on: autoGear });
    post({ type: 'traction', on: traction });
  }

  function updateEngineHeader() {
    const e = engines[currentEngine];
    if (!e) return;
    const num = String(e.index + 1).padStart(2, '0');
    el.engineBlurb.textContent = e.blurb;
    el.hudEngNum.textContent = num;
    el.hudEngName.textContent = e.name;
    el.cbtnEngLabel.textContent = `${num} ${e.name}`;
  }

  function renderCatalog() {
    const rows = Math.ceil(engines.length / 3);
    el.engineGrid.style.setProperty('--engine-rows', String(rows));
    el.cruiseEngineList.style.setProperty('--engine-rows', String(rows));
    el.engineGrid.innerHTML = '';
    el.cruiseEngineList.innerHTML = '';

    for (const e of engines) {
      const displayNum = String(e.index + 1);
      const padNum = displayNum.padStart(2, '0');
      const rpmStr = formatRedline(e.redline, e.isFlap);

      // Pure flat TUI row
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'tui-eng-row' + (e.index === currentEngine ? ' active' : '');
      row.dataset.index = String(e.index);
      row.role = 'option';
      row.setAttribute('aria-selected', String(e.index === currentEngine));
      row.title = e.blurb;

      const idxSpan = document.createElement('span');
      idxSpan.className = 'tui-eng-idx';
      idxSpan.textContent = displayNum;
      const nameSpan = document.createElement('span');
      nameSpan.className = 'tui-eng-name';
      nameSpan.textContent = e.name;
      row.appendChild(idxSpan);
      row.appendChild(nameSpan);
      row.addEventListener('click', (ev) => {
        selectEngine(e.index);
        blurFocus(ev.currentTarget);
        if (!audioRunning && !starting) startAudio();
      });
      el.engineGrid.appendChild(row);

      // Cruise drawer row
      const dBtn = document.createElement('button');
      dBtn.type = 'button';
      dBtn.className = 'drawer-item' + (e.index === currentEngine ? ' active' : '');
      dBtn.dataset.index = String(e.index);
      dBtn.title = e.blurb;
      const left = document.createElement('span');
      left.textContent = `${padNum}  ${e.name}`;
      const right = document.createElement('small');
      right.textContent = rpmStr;
      dBtn.appendChild(left);
      dBtn.appendChild(right);
      dBtn.addEventListener('click', (ev) => {
        selectEngine(e.index);
        blurFocus(ev.currentTarget);
        if (!audioRunning && !starting) startAudio();
      });
      el.cruiseEngineList.appendChild(dBtn);
    }
  }

  function renderCatalogActive() {
    for (const child of el.engineGrid.children) {
      const active = Number(child.dataset.index) === currentEngine;
      child.classList.toggle('active', active);
      child.setAttribute('aria-selected', String(active));
    }
    for (const child of el.cruiseEngineList.children) {
      child.classList.toggle('active', Number(child.dataset.index) === currentEngine);
    }
  }

  function saveWav(chunks) {
    let totalSamples = 0;
    for (const c of chunks) totalSamples += c.length;
    if (totalSamples === 0) { say('Nothing recorded'); return; }
    const dataBytes = totalSamples * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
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
    const slug = engines[currentEngine] ? engines[currentEngine].name.toLowerCase().replace(/[^a-z0-9]+/g, '_') : 'engine';
    a.href = url;
    a.download = `firing_order_${slug}_${++recCount}.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    say('Saved ' + a.download);
  }

  function toggleRecording() {
    if (!audioRunning) { say('Start the engine before recording'); return; }
    if (!recording) {
      recording = true;
      recChunks = [];
      el.statusRec.textContent = '● recording';
      el.lblRecord.textContent = 'stop rec';
      el.cruiseRec.classList.add('recording');
      el.lblCRec.textContent = 'Stop';
      post({ type: 'record', on: true });
      say('Recording 48 kHz WAV...');
    } else {
      recording = false;
      el.statusRec.textContent = '';
      el.lblRecord.textContent = 'record';
      el.cruiseRec.classList.remove('recording');
      el.lblCRec.textContent = 'Rec';
      post({ type: 'record', on: false });
    }
  }

  async function preloadCatalog() {
    try {
      const res = await fetch('./firing-order.wasm');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      wasmBytes = await res.arrayBuffer();
      const instance = await instantiateWasm(wasmBytes.slice(0));
      const e = instance.exports;
      if (e._initialize) e._initialize();
      const count = e.fo_load_specs();
      const list = [];
      const seen = new Set();
      for (let i = 0; i < count; i++) {
        const name = readCString(e.memory, e.fo_engine_name(i));
        if (seen.has(name)) {
          console.warn('Duplicate engine name in WASM catalog:', name);
        }
        seen.add(name);
        list.push({
          index: i,
          name,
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
      renderCatalog();
    } catch (err) {
      el.statusEngine.textContent = 'failed to load firing-order.wasm: ' + err.message;
      el.statusEngine.className = 'tui-state error';
    }
  }

  async function startAudio() {
    if (starting) return;
    if (audioRunning && ctx) {
      if (ctx.state === 'running') {
        await ctx.suspend();
        el.btnAudio.textContent = 'Resume';
        el.btnAudio.classList.remove('running');
        el.statusEngine.textContent = 'paused';
        el.statusEngine.className = 'tui-state';
      } else {
        await ctx.resume();
        el.btnAudio.textContent = 'Pause';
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
        if (!res.ok) throw new Error('HTTP ' + res.status);
        wasmBytes = await res.arrayBuffer();
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API is not supported');
      try {
        ctx = new AudioCtx({ sampleRate: SIM_RATE, latencyHint: 'interactive' });
      } catch {
        ctx = new AudioCtx();
      }
      if (!ctx.audioWorklet) throw new Error('AudioWorklet requires HTTPS or localhost');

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
          mic: mode === 'cruise' ? CAM_TO_MIC[camMode] : mic,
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
            renderCatalog();
          }
          audioRunning = true;
          starting = false;
          sampleRateShown = m.sampleRate;
          el.btnAudio.disabled = false;
          el.btnAudio.textContent = 'Pause';
          el.btnAudio.classList.add('running');
          post({ type: 'engine', index: currentEngine });
          post({ type: 'volume', volume });
          post({ type: 'mic', mic: mode === 'cruise' ? CAM_TO_MIC[camMode] : mic });
          post({ type: 'traction', on: traction });
          post({ type: 'autoGear', on: autoGear });
          post({ type: 'autoDrive', on: autoDrive });
          sendPedals();
        } else if (m.type === 'error') {
          starting = false;
          el.btnAudio.disabled = false;
          el.btnAudio.textContent = 'Retry';
          el.statusEngine.textContent = 'audio error: ' + m.message;
          el.statusEngine.className = 'tui-state error';
        } else if (m.type === 'telemetry') {
          lastTelem = m.data;
          cpuLoad = m.cpu;
          if (switchingTo >= 0 && Math.round(lastTelem[21]) === switchingTo) {
            switchingTo = -1;
          }
          if (lastTelem[23] > 0.5) say('Too fast for that gear: it would over-rev the engine');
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
      el.statusEngine.className = 'tui-state error';
    }
  }

  function pollGamepad() {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    let pad = null;
    for (const p of pads) { if (p && p.connected) { pad = p; break; } }
    if (!pad) {
      if (padGas !== 0 || padBrake !== 0 || padSteer !== 0 || padClutch) {
        padGas = padBrake = padSteer = 0; padClutch = false;
        sendPedals();
      }
      return;
    }
    const dead = (v) => (Math.abs(v) < 0.08 ? 0 : v);
    const s = dead(pad.axes[0] || 0);
    const g = pad.buttons[7] ? pad.buttons[7].value : 0;
    const b = pad.buttons[6] ? pad.buttons[6].value : 0;
    const c = !!(pad.buttons[1] && pad.buttons[1].pressed);
    const changed = Math.abs(g - padGas) > 0.01 || Math.abs(b - padBrake) > 0.01 || c !== padClutch;
    padSteer = s; padGas = g; padBrake = b; padClutch = c;
    if (changed) {
      if ((g > 0.08 || b > 0.08) && autoDrive) setAutoDrive(false);
      sendPedals();
    }
    const pressed = (idx) => pad.buttons[idx] && pad.buttons[idx].pressed && !padPrevButtons[idx];
    if (pressed(5) || pressed(0)) post({ type: 'shift', dir: 1 });
    if (pressed(4) || pressed(2)) post({ type: 'shift', dir: -1 });
    if (pressed(3)) cyclePerspective();
    if (pressed(9)) setMode(mode === 'tui' ? 'cruise' : 'tui');
    padPrevButtons = pad.buttons.map((bt) => !!bt.pressed);
  }

  // Single unified telemetry view shared by both TUI and Cruise HUDs
  function computeTelemetryView() {
    const spec = engines[currentEngine];
    if (!spec || !lastTelem || switchingTo >= 0) {
      return {
        rpm: 0, rpmPct: 0, gearTxt: spec && spec.isProp ? 'PROP' : 'N',
        kmh: 0, kw: 0, nm: 0, map: 1.013, g: 0,
        throttle: 0, brake: 0, clutch: 1,
        running: false, limiter: false, shiftNow: false,
        evtText: '', evtClass: 'tui-event',
      };
    }
    const t = lastTelem;
    const rpm = t[0];
    const throttle = t[1];
    const brake = t[3];
    const clutch = t[4];
    const map = t[5] * 1.013;
    const isRev = mode === 'cruise' && cruiseState.reverse;
    const kmh = isRev ? cruiseState.reverseKmh : t[7];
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
    const gearTxt = spec.isProp ? 'PROP' : (isRev ? 'R' : (gear === 0 ? 'N' : String(Math.round(gear))));
    const shiftNow = gear > 0 && gear < spec.gears && rpm > spec.redline * 0.93;

    let evtText = '';
    let evtClass = 'tui-event';
    if (launch) evtText = 'launch control: let go of the brake';
    else if (Math.abs(slip) > 0.3 && kmh > 1) { evtText = slip > 0 ? 'wheelspin' : 'wheels locking'; evtClass = 'tui-event danger'; }
    else if (tcCut) evtText = 'traction control';
    else if (clutchSlip) { evtText = 'clutch slipping'; evtClass = 'tui-event muted'; }

    return { rpm, rpmPct, gearTxt, kmh, kw, nm, map, g, throttle, brake, clutch, running, limiter, shiftNow, evtText, evtClass };
  }

  function renderFrame(now) {
    const dt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;

    pollGamepad();

    if (blipUntil > 0 && now >= blipUntil) {
      blipUntil = 0;
      sendPedals();
    }

    const switching = switchingTo >= 0;

    if (mode === 'cruise' && cruise) {
      const gasHeld = keyGas || ptrGas.size > 0 || padGas > 0.1 || latched > 0.05;
      const brakeHeld = keyBrake || ptrBrake.size > 0 || padBrake > 0.1;
      cruiseState = cruise.step(dt, { steer: currentSteerInput(), gasHeld, brakeHeld, switching }, lastTelem);
      cruise.draw(lastTelem, switching);

      if (audioRunning && now - lastWorldSent > 45) {
        lastWorldSent = now;
        post({ type: 'world', grade: cruiseState.grade, tunnel: cruiseState.tunnel, wall: cruiseState.wall });
        post({ type: 'flyby', active: cruiseState.flybyActive, dist: cruiseState.flybyDist, pan: cruiseState.flybyPan });
      }

      el.hudZone.textContent = cruiseState.zone;
      const gPct = cruiseState.grade * 100;
      el.hudGrade.textContent = `${gPct >= 0 ? '+' : ''}${gPct.toFixed(1)}%`;
      el.hudGrade.className = 'hud-pill' + (gPct > 1.5 ? ' grade-up' : (gPct < -1.5 ? ' grade-down' : ''));
      if (cruiseState.flybyActive) {
        const extra = cruiseState.tunnel > 0.2 ? ` · echo ${Math.round(cruiseState.tunnel * 100)}%` : '';
        el.hudEcho.textContent = `flyby ${Math.round(cruiseState.flybyDist)}m${extra}`;
        el.hudEcho.className = 'hud-pill echo-active';
      } else if (cruiseState.tunnel > 0.2) {
        el.hudEcho.textContent = `tunnel ${Math.round(cruiseState.tunnel * 100)}%`;
        el.hudEcho.className = 'hud-pill echo-active';
      } else if (cruiseState.wall > 0.25) {
        el.hudEcho.textContent = `wall ${Math.round(cruiseState.wall * 100)}%`;
        el.hudEcho.className = 'hud-pill echo-active';
      } else {
        el.hudEcho.textContent = 'open air';
        el.hudEcho.className = 'hud-pill';
      }
    }

    const v = computeTelemetryView();
    const rpmTxt = Math.round(v.rpm).toString();
    const gShown = Math.abs(v.g) < 0.005 ? 0 : v.g;
    const gTxt = (gShown >= 0 ? '+' : '') + gShown.toFixed(2);
    const mapTxt = v.map.toFixed(2);

    // TUI flat bars
    el.rpmVal.textContent = rpmTxt;
    el.tachBar.style.width = v.rpmPct.toFixed(1) + '%';
    el.tachBar.style.backgroundSize = `${Math.max(100, el.tachFill.clientWidth || 420)}px 100%`;
    el.tachFill.setAttribute('aria-valuenow', String(Math.round(v.rpmPct)));
    if (v.limiter) {
      el.tachBadge.textContent = 'LIMIT'; el.tachBadge.className = 'tui-badge limit';
      el.hudShift.textContent = 'LIMIT'; el.hudShift.className = 'chud-shift limit';
    } else if (v.shiftNow) {
      el.tachBadge.textContent = '▲ SHIFT'; el.tachBadge.className = 'tui-badge shift';
      el.hudShift.textContent = '▲ SHIFT'; el.hudShift.className = 'chud-shift';
    } else {
      el.tachBadge.textContent = ''; el.tachBadge.className = 'tui-badge';
      el.hudShift.textContent = '';
    }

    el.gVal.textContent = gTxt;
    const gNorm = Math.max(-1, Math.min(1, v.g / 1.6));
    el.gPos.style.width = gNorm >= 0 ? (gNorm * 50).toFixed(1) + '%' : '0%';
    el.gNeg.style.width = gNorm < 0 ? (-gNorm * 50).toFixed(1) + '%' : '0%';
    if (v.g > peakPosG) { peakPosG = v.g; peakPosAt = now; }
    else if (now - peakPosAt > 1200) peakPosG = Math.max(0, peakPosG - 0.015);
    if (v.g < peakNegG) { peakNegG = v.g; peakNegAt = now; }
    else if (now - peakNegAt > 1200) peakNegG = Math.min(0, peakNegG + 0.015);
    el.gPeakPos.style.left = `calc(50% + ${(Math.min(1, peakPosG / 1.6) * 50).toFixed(1)}%)`;
    el.gPeakPos.style.opacity = peakPosG > 0.06 ? '0.9' : '0';
    el.gPeakNeg.style.left = `calc(50% - ${(Math.min(1, -peakNegG / 1.6) * 50).toFixed(1)}%)`;
    el.gPeakNeg.style.opacity = peakNegG < -0.06 ? '0.9' : '0';

    el.barGas.style.width = (Math.max(0, Math.min(1, v.throttle)) * 100).toFixed(1) + '%';
    el.barBrake.style.width = (Math.max(0, Math.min(1, v.brake)) * 100).toFixed(1) + '%';
    el.barClutch.style.width = (Math.max(0, Math.min(1, 1 - v.clutch)) * 100).toFixed(1) + '%';

    el.gearVal.textContent = v.gearTxt;
    el.kmhVal.textContent = String(Math.round(v.kmh));
    el.kwVal.textContent = String(Math.round(v.kw));
    el.nmVal.textContent = String(Math.round(v.nm));
    el.mapVal.textContent = mapTxt;

    if (audioRunning && ctx && ctx.state === 'running') {
      if (switching) {
        el.statusEngine.textContent = 'switching engine...';
        el.statusEngine.className = 'tui-state off';
      } else {
        el.statusEngine.textContent = v.running ? 'engine running' : 'engine off (I/E to start)';
        el.statusEngine.className = 'tui-state ' + (v.running ? 'running' : 'off');
      }
    }
    el.statusEvent.textContent = v.evtText;
    el.statusEvent.className = v.evtClass;
    el.statusNote.textContent = cpuLoad > 0.92 && now >= noteUntil
      ? 'audio thread near limit'
      : (now < noteUntil ? noteText : '');

    if (audioRunning) {
      const cpuPct = Math.round(cpuLoad * 100);
      const rateStr = (sampleRateShown / 1000).toFixed(sampleRateShown % 1000 ? 1 : 0) + ' kHz';
      el.statusCpu.textContent = `cpu ${cpuPct}%`;
      el.topCpu.textContent = `cpu ${cpuPct}% · ${rateStr}`;
    }

    // Cruise slim HUD
    el.hudRpm.textContent = rpmTxt;
    el.hudTachBar.style.width = v.rpmPct.toFixed(1) + '%';
    const trackW = el.hudTachBar.parentElement ? el.hudTachBar.parentElement.clientWidth : 400;
    el.hudTachBar.style.backgroundSize = `${Math.max(100, trackW)}px 100%`;
    el.hudGear.textContent = v.gearTxt;
    el.hudKmh.textContent = String(Math.round(v.kmh));
    el.hudMap.textContent = mapTxt;
    el.hudG.textContent = gTxt;
    el.hudEvent.textContent = v.evtText;
    el.cruiseIgn.classList.toggle('active', v.running);

    requestAnimationFrame(renderFrame);
  }

  // Multi-touch pointer bindings
  function bindHold(button, set, options = {}) {
    if (!button) return;
    const release = (ev) => {
      if (set.delete(ev.pointerId)) sendPedals();
    };
    button.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (options.startAudio && !audioRunning && !starting) startAudio();
      if (options.takeOver && autoDrive) { setAutoDrive(false); say('Auto-drive off'); }
      if (options.clearLatch && latched > 0) setLatch(0);
      try { button.setPointerCapture(ev.pointerId); } catch {}
      set.add(ev.pointerId);
      sendPedals();
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  }

  bindHold(el.pedalGas, ptrGas, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.cGas, ptrGas, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.legGas, ptrGas, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.pedalBrake, ptrBrake, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.cBrake, ptrBrake, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.legBrake, ptrBrake, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.pedalClutch, ptrClutch);
  bindHold(el.cClutch, ptrClutch);
  bindHold(el.legClutch, ptrClutch);
  bindHold(el.btnSteerLeft, ptrSteerL);
  bindHold(el.btnSteerRight, ptrSteerR);

  const bindBlip = (btn) => {
    if (!btn) return;
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!audioRunning && !starting) startAudio();
      if (autoDrive) setAutoDrive(false);
      blipUntil = performance.now() + 240;
      sendPedals();
      blurFocus(btn);
    });
  };
  bindBlip(el.btnBlip);
  bindBlip(el.cBlip);
  bindBlip(el.legBlip);

  const bindShift = (btn, dir) => {
    if (!btn) return;
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!audioRunning && !starting) startAudio();
      post({ type: 'shift', dir });
      blurFocus(btn);
    });
  };
  bindShift(el.cShiftUp, 1);
  bindShift(el.cShiftDown, -1);
  bindShift(el.legShiftUp, 1);
  bindShift(el.legShiftDn, -1);

  // Mode, audio & drawer controls (all blur focus so driving keys keep working!)
  el.btnModeTui.addEventListener('click', (ev) => { setMode('tui'); blurFocus(ev.currentTarget); });
  el.btnModeCruise.addEventListener('click', (ev) => { setMode('cruise'); blurFocus(ev.currentTarget); });
  el.legMode.addEventListener('click', (ev) => { setMode('cruise'); blurFocus(ev.currentTarget); });
  el.btnAudio.addEventListener('click', (ev) => { startAudio(); blurFocus(ev.currentTarget); });

  el.btnPrev.addEventListener('click', (ev) => { selectEngine(currentEngine - 1); blurFocus(ev.currentTarget); });
  el.btnNext.addEventListener('click', (ev) => { selectEngine(currentEngine + 1); blurFocus(ev.currentTarget); });
  el.cruisePrev.addEventListener('click', (ev) => { selectEngine(currentEngine - 1); blurFocus(ev.currentTarget); });
  el.cruiseNext.addEventListener('click', (ev) => { selectEngine(currentEngine + 1); blurFocus(ev.currentTarget); });
  el.cruiseEngineBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    setDrawerOpen(!drawerOpen);
  });
  el.drawerClose.addEventListener('click', () => setDrawerOpen(false));
  document.addEventListener('click', (ev) => {
    if (drawerOpen && !el.cruiseDrawer.contains(ev.target) && !el.cruiseEngineBtn.contains(ev.target)) {
      setDrawerOpen(false);
    }
  });

  const toggleIgn = (ev) => {
    if (!audioRunning && !starting) startAudio(); else post({ type: 'ignition' });
    if (ev) blurFocus(ev.currentTarget);
  };
  el.btnIgnition.addEventListener('click', toggleIgn);
  el.cruiseIgn.addEventListener('click', toggleIgn);
  el.btnGearbox.addEventListener('click', (ev) => { setAutoGear(!autoGear); blurFocus(ev.currentTarget); });
  el.btnGearboxLeg.addEventListener('click', (ev) => { setAutoGear(!autoGear); blurFocus(ev.currentTarget); });
  el.cruiseGearbox.addEventListener('click', (ev) => { setAutoGear(!autoGear); blurFocus(ev.currentTarget); });
  el.btnTraction.addEventListener('click', (ev) => { setTraction(!traction); blurFocus(ev.currentTarget); });
  el.btnTractionLeg.addEventListener('click', (ev) => { setTraction(!traction); blurFocus(ev.currentTarget); });
  el.cruiseTraction.addEventListener('click', (ev) => { setTraction(!traction); blurFocus(ev.currentTarget); });
  el.btnMic.addEventListener('click', (ev) => { cyclePerspective(); blurFocus(ev.currentTarget); });
  el.btnMicLeg.addEventListener('click', (ev) => { cyclePerspective(); blurFocus(ev.currentTarget); });
  el.cruiseCam.addEventListener('click', (ev) => { cyclePerspective(); blurFocus(ev.currentTarget); });
  el.btnVolDown.addEventListener('click', (ev) => { setVolume(volume - 0.1); blurFocus(ev.currentTarget); });
  el.btnVolUp.addEventListener('click', (ev) => { setVolume(volume + 0.1); blurFocus(ev.currentTarget); });

  const toggleAuto = (ev) => {
    setAutoDrive(!autoDrive);
    if (autoDrive && !audioRunning && !starting) startAudio();
    if (ev) blurFocus(ev.currentTarget);
  };
  el.btnAuto.addEventListener('click', toggleAuto);
  el.cruiseAuto.addEventListener('click', toggleAuto);
  el.btnRecord.addEventListener('click', (ev) => { toggleRecording(); blurFocus(ev.currentTarget); });
  el.cruiseRec.addEventListener('click', (ev) => { toggleRecording(); blurFocus(ev.currentTarget); });
  el.cruiseHudToggle.addEventListener('click', (ev) => {
    hudVisible = !hudVisible;
    el.cruiseHud.classList.toggle('hidden-hud', !hudVisible);
    el.cruiseHudToggle.classList.toggle('active', hudVisible);
    blurFocus(ev.currentTarget);
  });
  el.cruiseDeckToggle.addEventListener('click', (ev) => {
    deckVisible = !deckVisible;
    applyDeckVisibility();
    blurFocus(ev.currentTarget);
  });

  // Unified conflict-free keyboard bindings
  window.addEventListener('keydown', (ev) => {
    const tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (ev.key === 'Escape' && drawerOpen) {
      setDrawerOpen(false);
      return;
    }
    if (ev.key === 'Control' && !ev.repeat) {
      plainCtrlDown = true; ctrlUsedAsMod = false; return;
    }
    if (ev.ctrlKey) { ctrlUsedAsMod = true; return; }
    if (ev.metaKey || ev.altKey) return;

    const k = ev.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab'].includes(k)) {
      ev.preventDefault();
    }

    if (k === 'w' || k === 'arrowup') {
      if (!audioRunning && !starting) startAudio();
      if (!keyGas) {
        if (autoDrive) { setAutoDrive(false); say('Auto-drive off'); }
        if (latched > 0) setLatch(0);
        keyGas = true;
        sendPedals();
      }
      return;
    }
    if (k === 's' || k === 'arrowdown') {
      if (!audioRunning && !starting) startAudio();
      if (!keyBrake) {
        if (autoDrive) { setAutoDrive(false); say('Auto-drive off'); }
        if (latched > 0) setLatch(0);
        keyBrake = true;
        sendPedals();
      }
      return;
    }
    if (k === 'a') { keySteerL = true; sendPedals(); return; }
    if (k === 'd') { keySteerR = true; sendPedals(); return; }
    if (k === 'v') { if (!keyClutch) { keyClutch = true; sendPedals(); } return; }

    if (ev.repeat && k !== '+' && k !== '=' && k !== '-') return;

    if (ev.key === 'Shift' || k === 'x') {
      if (!audioRunning && !starting) startAudio();
      post({ type: 'shift', dir: 1 });
    } else if (k === 'z') {
      if (!audioRunning && !starting) startAudio();
      post({ type: 'shift', dir: -1 });
    } else if (k === ' ') {
      if (!audioRunning && !starting) startAudio();
      if (autoDrive) setAutoDrive(false);
      blipUntil = performance.now() + 240;
      sendPedals();
    } else if (k >= '0' && k <= '9') {
      if (!audioRunning && !starting) startAudio();
      setLatch(k === '0' ? 0 : Number(k) / 9);
    } else if (ev.key === '[' || (mode === 'tui' && k === 'arrowleft')) {
      selectEngine(currentEngine - 1);
    } else if (ev.key === ']' || (mode === 'tui' && k === 'arrowright')) {
      selectEngine(currentEngine + 1);
    } else if (k === 'i' || k === 'e') {
      toggleIgn();
    } else if (k === 'h') {
      toggleAuto();
    } else if (k === 'g') {
      setAutoGear(!autoGear);
    } else if (k === 't') {
      setTraction(!traction);
    } else if (k === 'c') {
      cyclePerspective();
    } else if (k === 'm' || k === 'tab') {
      setMode(mode === 'tui' ? 'cruise' : 'tui');
    } else if (k === 'o' && mode === 'cruise') {
      hudVisible = !hudVisible;
      el.cruiseHud.classList.toggle('hidden-hud', !hudVisible);
      el.cruiseHudToggle.classList.toggle('active', hudVisible);
    } else if (k === 'k' && mode === 'cruise') {
      deckVisible = !deckVisible;
      applyDeckVisibility();
    } else if (k === '+' || k === '=') {
      setVolume(volume + 0.1);
    } else if (k === '-') {
      setVolume(volume - 0.1);
    } else if (k === 'r') {
      toggleRecording();
    }
  });

  window.addEventListener('keyup', (ev) => {
    if (ev.key === 'Control') {
      if (plainCtrlDown && !ctrlUsedAsMod) {
        if (!audioRunning && !starting) startAudio();
        post({ type: 'shift', dir: -1 });
      }
      plainCtrlDown = false; ctrlUsedAsMod = false;
      return;
    }
    const k = ev.key.toLowerCase();
    if (k === 'w' || k === 'arrowup') { keyGas = false; sendPedals(); }
    else if (k === 's' || k === 'arrowdown') { keyBrake = false; sendPedals(); }
    else if (k === 'a') { keySteerL = false; sendPedals(); }
    else if (k === 'd') { keySteerR = false; sendPedals(); }
    else if (k === 'v') { keyClutch = false; sendPedals(); }
  });

  const releaseAll = () => {
    keyGas = keyBrake = keyClutch = keySteerL = keySteerR = false;
    ptrGas.clear(); ptrBrake.clear(); ptrClutch.clear();
    ptrSteerL.clear(); ptrSteerR.clear();
    padSteer = padGas = padBrake = 0; padClutch = false;
    sendPedals();
  };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
  });

  applyDeckVisibility();
  preloadCatalog();
  requestAnimationFrame(renderFrame);
})();
