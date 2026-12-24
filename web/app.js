'use strict';

(() => {
  const MIC_NAMES = ['Outside', 'Engine bay', 'Cabin'];
  const CAM_NAMES = ['Chase', 'Cabin', 'Flyby'];
  const CAM_TO_MIC = [0, 2, 0];   // Chase=Outside, Cabin=Cabin, Flyby=Outside+Doppler
  const SIM_RATE = 48000;

  const $ = (id) => document.getElementById(id);
  const el = {
    btnModeTui: $('btn-mode-tui'),
    btnModeCruise: $('btn-mode-cruise'),
    modeTui: $('mode-tui'),
    modeCruise: $('mode-cruise'),
    topCpu: $('top-cpu'),
    btnAudio: $('btn-audio'),
    volSlider: $('volume-slider'),
    volValue: $('volume-value'),
    btnVolDown: $('btn-vol-down'),
    btnVolUp: $('btn-vol-up'),

    // TUI Bench mode
    engineNum: $('engine-num'),
    engineName: $('engine-name'),
    engineRedlineTag: $('engine-redline-tag'),
    engineBlurb: $('engine-blurb'),
    btnPrev: $('btn-prev'),
    btnNext: $('btn-next'),
    engineGrid: $('engine-grid'),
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
    statusMetaGearbox: $('status-meta-gearbox'),
    statusMetaTc: $('status-meta-tc'),
    statusMetaMic: $('status-meta-mic'),
    statusMetaVol: $('status-meta-vol'),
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

    // Cruise mode
    cruiseCanvas: $('cruise-canvas'),
    cruiseHud: $('cruise-hud'),
    hudZone: $('hud-zone'),
    hudGrade: $('hud-grade'),
    hudEcho: $('hud-echo'),
    hudEngNum: $('hud-eng-num'),
    hudEngName: $('hud-eng-name'),
    hudEvent: $('hud-event'),
    hudRpm: $('hud-rpm'),
    hudTachBar: $('hud-tach-bar'),
    hudShift: $('hud-shift'),
    hudBarGas: $('hud-bar-gas'),
    hudBarBrk: $('hud-bar-brk'),
    hudBarClt: $('hud-bar-clt'),
    hudGear: $('hud-gear'),
    hudKmh: $('hud-kmh'),
    hudMap: $('hud-map'),
    hudG: $('hud-g'),
    cruisePrev: $('cruise-prev'),
    cruiseNext: $('cruise-next'),
    cruiseSelect: $('cruise-engine-select'),
    cruiseCam: $('cruise-cam'),
    lblCam: $('lbl-cam'),
    cruiseGearbox: $('cruise-gearbox'),
    lblCGearbox: $('lbl-c-gearbox'),
    cruiseTraction: $('cruise-traction'),
    lblCTraction: $('lbl-c-traction'),
    cruiseAuto: $('cruise-auto'),
    cruiseRec: $('cruise-rec'),
    lblCRec: $('lbl-c-rec'),
    cruiseHudToggle: $('cruise-hud-toggle'),
    cruiseIgn: $('cruise-ign'),
    btnSteerLeft: $('btn-steer-left'),
    btnSteerRight: $('btn-steer-right'),
    cShiftDown: $('c-shift-down'),
    cShiftUp: $('c-shift-up'),
    cClutch: $('c-clutch'),
    cBlip: $('c-blip'),
    cBrake: $('c-brake'),
    cGas: $('c-gas'),
    gamepadStatus: $('gamepad-status'),
  };

  const presetBtns = Array.from(document.querySelectorAll('.preset-btn'));
  const scopeCtx = el.scope.getContext('2d');
  const cruise = window.CruiseWorld ? new window.CruiseWorld(el.cruiseCanvas) : null;

  // App state
  let mode = 'tui';            // 'tui' | 'cruise'
  let hudVisible = true;
  let camMode = 0;             // 0=Chase, 1=Cabin, 2=Flyby
  let wasmBytes = null;
  let engines = [];
  let currentEngine = 0;
  let ctx = null;
  let node = null;
  let audioRunning = false;
  let starting = false;

  let volume = 0.8;
  let mic = 0;                 // 0=Outside, 1=Engine bay, 2=Cabin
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

  // Telemetry / display state
  let lastTelem = null;
  let latestScope = null;
  let cpuLoad = 0;
  let sampleRateShown = 48000;
  let peakPosG = 0;
  let peakNegG = 0;
  let peakPosAt = 0;
  let peakNegAt = 0;
  let noteText = '';
  let noteUntil = 0;
  let lastWorldSent = 0;
  let lastFrameTime = performance.now();
  let cruiseState = { reverse: false, reverseKmh: 0, zone: 'Valley Straight', grade: 0, tunnel: 0, wall: 0 };

  function readCString(memory, ptr) {
    const bytes = new Uint8Array(memory.buffer);
    let end = ptr;
    while (end < bytes.length && bytes[end] !== 0) end++;
    return new TextDecoder('utf-8').decode(bytes.subarray(ptr, end));
  }

  function say(text, durationMs = 3200) {
    noteText = text;
    noteUntil = performance.now() + durationMs;
  }

  function post(msg) {
    if (node) node.port.postMessage(msg);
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

  function setMode(nextMode) {
    if (mode === nextMode) return;
    mode = nextMode;
    document.body.className = mode === 'cruise' ? 'mode-cruise' : 'mode-tui';
    el.modeTui.classList.toggle('hidden', mode !== 'tui');
    el.modeCruise.classList.toggle('hidden', mode !== 'cruise');
    el.btnModeTui.classList.toggle('active', mode === 'tui');
    el.btnModeCruise.classList.toggle('active', mode === 'cruise');
    el.btnModeTui.setAttribute('aria-selected', String(mode === 'tui'));
    el.btnModeCruise.setAttribute('aria-selected', String(mode === 'cruise'));

    // Keep audio running continuously — only update world acoustics & camera mic routing
    if (mode === 'tui') {
      post({ type: 'world', grade: 0, tunnel: 0, wall: 0 });
      post({ type: 'flyby', active: false, dist: 10, pan: 0 });
      post({ type: 'mic', mic });
    } else {
      post({ type: 'mic', mic: CAM_TO_MIC[camMode] });
      if (cruise) cruise.setCameraMode(camMode);
      lastWorldSent = 0;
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
    el.btnBlip.classList.toggle('pressed', blipActive);
    el.cBlip.classList.toggle('pressed', blipActive);
    el.btnSteerLeft.classList.toggle('pressed', steerL);
    el.btnSteerRight.classList.toggle('pressed', steerR);

    post({ type: 'pedals', gas, brake, clutch });
  }

  function currentSteerInput() {
    const l = (keySteerL || ptrSteerL.size > 0) ? -1 : 0;
    const r = (keySteerR || ptrSteerR.size > 0) ? 1 : 0;
    const keyVal = l + r;
    if (keyVal !== 0) return keyVal;
    return Math.abs(padSteer) > 0.08 ? padSteer : 0;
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
    if (latched > 0 && autoDrive) setAutoDrive(false);
    sendPedals();
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1.5, v));
    const pct = Math.round(volume * 100);
    el.volSlider.value = String(pct);
    el.volValue.textContent = pct + '%';
    if (el.statusMetaVol) el.statusMetaVol.textContent = `volume ${pct}%`;
    post({ type: 'volume', volume });
  }

  function cyclePerspective() {
    if (mode === 'tui') {
      mic = (mic + 1) % 3;
      el.lblMic.textContent = MIC_NAMES[mic];
      el.statusMetaMic.textContent = 'mic ' + MIC_NAMES[mic];
      post({ type: 'mic', mic });
    } else {
      camMode = (camMode + 1) % 3;
      el.lblCam.textContent = CAM_NAMES[camMode];
      if (cruise) cruise.setCameraMode(camMode);
      const targetMic = CAM_TO_MIC[camMode];
      post({ type: 'mic', mic: targetMic });
      if (camMode !== 2) post({ type: 'flyby', active: false, dist: 10, pan: 0 });
      say(`Camera: ${CAM_NAMES[camMode]}`);
    }
  }

  function setAutoGear(on) {
    autoGear = !!on;
    const label = autoGear ? 'Automatic' : 'Manual';
    el.lblGearbox.textContent = label;
    el.lblCGearbox.textContent = label;
    el.btnGearbox.classList.toggle('active', autoGear);
    el.cruiseGearbox.classList.toggle('active', autoGear);
    el.statusMetaGearbox.textContent = autoDrive ? 'gearbox auto-drive' : ('gearbox ' + (autoGear ? 'automatic' : 'manual'));
    post({ type: 'autoGear', on: autoGear });
    say(autoGear ? 'Automatic gearbox: gas and brake only' : 'Manual gearbox: Shift/X up, Ctrl/Z down');
  }

  function setTraction(on) {
    traction = !!on;
    const txt = traction ? 'on' : 'off';
    el.lblTraction.textContent = txt;
    el.lblCTraction.textContent = txt;
    if (el.statusMetaTc) el.statusMetaTc.textContent = `traction ${txt}`;
    el.btnTraction.classList.toggle('active', traction);
    el.cruiseTraction.classList.toggle('active', traction);
    post({ type: 'traction', on: traction });
    say(traction ? 'Traction control on' : 'Traction control off: expect wheelspin');
  }

  function setAutoDrive(on) {
    autoDrive = !!on;
    el.btnAuto.classList.toggle('active', autoDrive);
    el.cruiseAuto.classList.toggle('active', autoDrive);
    el.statusMetaGearbox.textContent = autoDrive ? 'gearbox auto-drive' : ('gearbox ' + (autoGear ? 'automatic' : 'manual'));
    post({ type: 'autoDrive', on: autoDrive });
    if (autoDrive) say('Auto-drive on — press gas or brake to take over');
  }

  function selectEngine(idx) {
    if (engines.length === 0) return;
    currentEngine = ((idx % engines.length) + engines.length) % engines.length;
    setLatch(0);
    peakPosG = 0;
    peakNegG = 0;
    updateEngineHeader();
    renderEngineGridActive();
    el.cruiseSelect.value = String(currentEngine);
    post({ type: 'engine', index: currentEngine });
  }

  function updateEngineHeader() {
    const e = engines[currentEngine];
    if (!e) return;
    const num = String(e.index + 1).padStart(2, '0');
    el.engineNum.textContent = num;
    el.engineName.textContent = e.name;
    el.engineRedlineTag.textContent = e.isFlap ? 'loose flap' : `${formatRedline(e.redline, false)} redline`;
    el.engineBlurb.textContent = e.blurb;
    el.hudEngNum.textContent = num;
    el.hudEngName.textContent = e.name;
    const redlinePct = 100 - (1 / 1.08 - 0.03) * 100;
    el.tachRedline.style.width = redlinePct.toFixed(1) + '%';
  }

  function renderEngineCatalog() {
    el.engineGrid.style.setProperty('--engine-rows', String(Math.ceil(engines.length / 3)));
    el.engineGrid.innerHTML = '';
    el.cruiseSelect.innerHTML = '';
    for (const e of engines) {
      const num = String(e.index + 1).padStart(2, '0');
      const rpmStr = formatRedline(e.redline, e.isFlap);

      // TUI grid entry
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'engine-item' + (e.index === currentEngine ? ' active' : '');
      btn.dataset.index = String(e.index);
      btn.title = e.blurb;

      const left = document.createElement('span');
      left.className = 'engine-item-left';
      const idx = document.createElement('span');
      idx.className = 'engine-item-idx mono';
      idx.textContent = num;
      const name = document.createElement('span');
      name.className = 'engine-item-name';
      name.textContent = e.name;
      left.appendChild(idx);
      left.appendChild(name);

      const rpm = document.createElement('span');
      rpm.className = 'engine-item-rpm mono';
      rpm.textContent = rpmStr;
      btn.appendChild(left);
      btn.appendChild(rpm);
      btn.addEventListener('click', () => {
        selectEngine(e.index);
        if (!audioRunning && !starting) startAudio();
      });
      el.engineGrid.appendChild(btn);

      // Cruise dropdown entry
      const opt = document.createElement('option');
      opt.value = String(e.index);
      opt.textContent = `${num}  ${e.name} (${rpmStr})`;
      el.cruiseSelect.appendChild(opt);
    }
    el.cruiseSelect.value = String(currentEngine);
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
      el.btnRecord.classList.add('recording');
      el.cruiseRec.classList.add('recording');
      el.lblRecord.textContent = 'Stop rec';
      el.lblCRec.textContent = 'Stop';
      post({ type: 'record', on: true });
      say('Recording 48 kHz WAV...');
    } else {
      recording = false;
      el.btnRecord.classList.remove('recording');
      el.cruiseRec.classList.remove('recording');
      el.lblRecord.textContent = 'Record';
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
      renderEngineCatalog();
    } catch (err) {
      el.statusEngine.textContent = 'failed to load firing-order.wasm: ' + err.message;
      el.statusEngine.className = 'status-text error';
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
        el.statusEngine.className = 'status-text';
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
            renderEngineCatalog();
          }
          audioRunning = true;
          starting = false;
          sampleRateShown = m.sampleRate;
          el.btnAudio.disabled = false;
          el.btnAudio.textContent = 'Pause audio';
          el.btnAudio.classList.add('running');
          el.statusRate.textContent = (m.sampleRate / 1000).toFixed(m.sampleRate % 1000 ? 1 : 0) + ' kHz';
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
          el.statusEngine.className = 'status-text error';
        } else if (m.type === 'telemetry') {
          lastTelem = m.data;
          cpuLoad = m.cpu;
          latestScope = m.scope;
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
      el.statusEngine.className = 'status-text error';
    }
  }

  function pollGamepad() {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    let pad = null;
    for (const p of pads) { if (p && p.connected) { pad = p; break; } }
    if (!pad) {
      if (padGas !== 0 || padBrake !== 0 || padSteer !== 0 || padClutch) {
        padGas = 0; padBrake = 0; padSteer = 0; padClutch = false;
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
    padSteer = s;
    padGas = g;
    padBrake = b;
    padClutch = c;
    if (changed) {
      if ((g > 0.08 || b > 0.08) && autoDrive) setAutoDrive(false);
      sendPedals();
    }

    // Edge-triggered button actions
    const pressed = (idx) => pad.buttons[idx] && pad.buttons[idx].pressed && !padPrevButtons[idx];
    if (pressed(5) || pressed(0)) post({ type: 'shift', dir: 1 });
    if (pressed(4) || pressed(2)) post({ type: 'shift', dir: -1 });
    if (pressed(3)) cyclePerspective();
    if (pressed(9)) setMode(mode === 'tui' ? 'cruise' : 'tui');
    padPrevButtons = pad.buttons.map((bt) => !!bt.pressed);

    el.gamepadStatus.textContent = `Controller connected: ${pad.id.slice(0, 36)}`;
  }

  function drawScope() {
    const w = el.scope.width;
    const h = el.scope.height;
    scopeCtx.clearRect(0, 0, w, h);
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

  function renderFrame(now) {
    const dt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;

    pollGamepad();

    if (blipUntil > 0 && now >= blipUntil) {
      blipUntil = 0;
      sendPedals();
    }

    // Update Cruise virtual world whenever visible
    if (mode === 'cruise' && cruise) {
      const gasHeld = keyGas || ptrGas.size > 0 || padGas > 0.1 || latched > 0.05;
      const brakeHeld = keyBrake || ptrBrake.size > 0 || padBrake > 0.1;
      cruiseState = cruise.step(dt, { steer: currentSteerInput(), gasHeld, brakeHeld }, lastTelem);
      cruise.draw(lastTelem);

      if (audioRunning && now - lastWorldSent > 45) {
        lastWorldSent = now;
        post({ type: 'world', grade: cruiseState.grade, tunnel: cruiseState.tunnel, wall: cruiseState.wall });
        post({
          type: 'flyby',
          active: cruiseState.flybyActive,
          dist: cruiseState.flybyDist,
          pan: cruiseState.flybyPan,
        });
      }

      // Cruise HUD zone / grade / echo pills
      el.hudZone.textContent = cruiseState.zone;
      const gPct = cruiseState.grade * 100;
      el.hudGrade.textContent = `${gPct >= 0 ? '+' : ''}${gPct.toFixed(1)}% grade`;
      el.hudGrade.className = 'hud-pill' + (gPct > 1.5 ? ' grade-up' : (gPct < -1.5 ? ' grade-down' : ''));
      if (cruiseState.flybyActive) {
        const extra = cruiseState.tunnel > 0.2 ? ` · echo ${Math.round(cruiseState.tunnel * 100)}%` : '';
        el.hudEcho.textContent = `flyby ${Math.round(cruiseState.flybyDist)}m${extra}`;
        el.hudEcho.className = 'hud-pill echo-active';
      } else if (cruiseState.tunnel > 0.2) {
        el.hudEcho.textContent = `tunnel echo ${Math.round(cruiseState.tunnel * 100)}%`;
        el.hudEcho.className = 'hud-pill echo-active';
      } else if (cruiseState.wall > 0.25) {
        el.hudEcho.textContent = `wall slap ${Math.round(cruiseState.wall * 100)}%`;
        el.hudEcho.className = 'hud-pill echo-active';
      } else {
        el.hudEcho.textContent = 'open air';
        el.hudEcho.className = 'hud-pill';
      }
    }

    if (lastTelem && engines[currentEngine]) {
      const t = lastTelem;
      const spec = engines[currentEngine];
      const rpm = t[0];
      const throttle = t[1];
      const brake = t[3];
      const clutch = t[4];
      const map = t[5];
      const kmh = (mode === 'cruise' && cruiseState.reverse) ? cruiseState.reverseKmh : t[7];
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
      const rpmTxt = Math.round(rpm).toLocaleString('en-US');
      const gearTxt = spec.isProp ? 'PROP' : ((mode === 'cruise' && cruiseState.reverse) ? 'R' : (gear === 0 ? 'N' : String(Math.round(gear))));
      const shiftNow = gear > 0 && gear < spec.gears && rpm > spec.redline * 0.93;
      const gShown = Math.abs(g) < 0.005 ? 0 : g;
      const gTxt = (gShown >= 0 ? '+' : '') + gShown.toFixed(2);
      const mapTxt = (map * 1.013).toFixed(2);

      // Event text
      let evtText = '';
      let evtClass = 'status-event';
      if (launch) { evtText = 'launch control: release brake'; }
      else if (Math.abs(slip) > 0.3 && kmh > 1) { evtText = slip > 0 ? 'wheelspin' : 'wheels locking'; evtClass = 'status-event danger'; }
      else if (tcCut) { evtText = 'traction control'; }
      else if (clutchSlip) { evtText = 'clutch slipping'; evtClass = 'status-event muted'; }

      // Update TUI Bench readouts
      el.rpmVal.textContent = rpmTxt;
      el.tachBar.style.width = rpmPct.toFixed(1) + '%';
      el.tachBar.style.backgroundSize = `${Math.max(100, el.tachFill.clientWidth || 400)}px 100%`;
      el.tachFill.setAttribute('aria-valuenow', String(Math.round(rpmPct)));
      if (limiter) {
        el.tachBadge.textContent = 'LIMIT';
        el.tachBadge.className = 'tach-badge mono limit';
        el.hudShift.textContent = 'LIMIT';
        el.hudShift.className = 'hud-shift limit';
      } else if (shiftNow) {
        el.tachBadge.textContent = '▲ SHIFT';
        el.tachBadge.className = 'tach-badge mono shift';
        el.hudShift.textContent = '▲ SHIFT';
        el.hudShift.className = 'hud-shift';
      } else {
        el.tachBadge.textContent = '';
        el.tachBadge.className = 'tach-badge mono';
        el.hudShift.textContent = '';
      }

      el.gVal.textContent = gTxt;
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

      el.gearVal.textContent = gearTxt;
      el.kmhVal.textContent = String(Math.round(kmh));
      el.kwVal.textContent = String(Math.round(kw));
      el.nmVal.textContent = String(Math.round(nm));
      el.mapVal.textContent = mapTxt;

      const gasP = (Math.max(0, Math.min(1, throttle)) * 100).toFixed(1) + '%';
      const brkP = (Math.max(0, Math.min(1, brake)) * 100).toFixed(1) + '%';
      const cltP = (Math.max(0, Math.min(1, 1 - clutch)) * 100).toFixed(1) + '%';
      el.barGas.style.width = gasP;
      el.barBrake.style.width = brkP;
      el.barClutch.style.width = cltP;

      el.btnIgnition.classList.toggle('active', running);
      el.cruiseIgn.classList.toggle('active', running);
      if (ctx && ctx.state === 'running') {
        el.statusEngine.textContent = running ? 'engine running' : 'engine off (I/E to start)';
        el.statusEngine.className = 'status-text ' + (running ? 'running' : 'off');
      }
      el.statusEvent.textContent = evtText;
      el.statusEvent.className = evtClass;
      const cpuPct = Math.round(cpuLoad * 100);
      const rateStr = (sampleRateShown / 1000).toFixed(sampleRateShown % 1000 ? 1 : 0) + ' kHz';
      el.statusCpu.textContent = `cpu ${cpuPct}%`;
      el.topCpu.textContent = `cpu ${cpuPct}% · ${rateStr}`;
      el.statusNote.textContent = cpuLoad > 0.92 && now >= noteUntil
        ? 'Audio thread near limit on this device'
        : (now < noteUntil ? noteText : '');

      // Update Cruise HUD readouts
      el.hudRpm.textContent = rpmTxt;
      el.hudTachBar.style.width = rpmPct.toFixed(1) + '%';
      const hudTrackW = el.hudTachBar.parentElement ? el.hudTachBar.parentElement.clientWidth : 400;
      el.hudTachBar.style.backgroundSize = `${Math.max(100, hudTrackW)}px 100%`;
      el.hudGear.textContent = gearTxt;
      el.hudKmh.textContent = String(Math.round(kmh));
      el.hudMap.textContent = mapTxt;
      el.hudG.textContent = gTxt;
      el.hudEvent.textContent = evtText;
      el.hudBarGas.style.width = gasP;
      el.hudBarBrk.style.width = brkP;
      el.hudBarClt.style.width = cltP;

      if (mode === 'tui') drawScope();
    } else if (now < noteUntil) {
      el.statusNote.textContent = noteText;
    }

    requestAnimationFrame(renderFrame);
  }

  // Multi-touch pointer bindings
  function bindHold(button, set, options = {}) {
    const release = (ev) => {
      if (set.delete(ev.pointerId)) sendPedals();
    };
    button.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (options.startAudio && !audioRunning && !starting) startAudio();
      if (options.takeOver && autoDrive) { setAutoDrive(false); say('Auto-drive off, you have the pedals'); }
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
  bindHold(el.pedalBrake, ptrBrake, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.cBrake, ptrBrake, { startAudio: true, takeOver: true, clearLatch: true });
  bindHold(el.pedalClutch, ptrClutch);
  bindHold(el.cClutch, ptrClutch);
  bindHold(el.btnSteerLeft, ptrSteerL);
  bindHold(el.btnSteerRight, ptrSteerR);

  const bindBlip = (btn) => {
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!audioRunning && !starting) startAudio();
      if (autoDrive) setAutoDrive(false);
      blipUntil = performance.now() + 240;
      sendPedals();
    });
  };
  bindBlip(el.btnBlip);
  bindBlip(el.cBlip);

  const bindShift = (btn, dir) => {
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (!audioRunning && !starting) startAudio();
      btn.classList.add('pressed');
      post({ type: 'shift', dir });
    });
    const up = () => btn.classList.remove('pressed');
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
  };
  bindShift(el.btnShiftUp, 1);
  bindShift(el.cShiftUp, 1);
  bindShift(el.btnShiftDown, -1);
  bindShift(el.cShiftDown, -1);

  // Topbar & toolbar controls
  el.btnModeTui.addEventListener('click', () => setMode('tui'));
  el.btnModeCruise.addEventListener('click', () => setMode('cruise'));
  el.btnAudio.addEventListener('click', startAudio);
  el.btnPrev.addEventListener('click', () => selectEngine(currentEngine - 1));
  el.btnNext.addEventListener('click', () => selectEngine(currentEngine + 1));
  el.cruisePrev.addEventListener('click', () => selectEngine(currentEngine - 1));
  el.cruiseNext.addEventListener('click', () => selectEngine(currentEngine + 1));
  el.cruiseSelect.addEventListener('change', () => {
    selectEngine(Number(el.cruiseSelect.value));
    if (!audioRunning && !starting) startAudio();
  });

  el.btnVolDown.addEventListener('click', () => setVolume(volume - 0.1));
  el.btnVolUp.addEventListener('click', () => setVolume(volume + 0.1));
  el.volSlider.addEventListener('input', () => setVolume(Number(el.volSlider.value) / 100));

  const toggleIgn = () => { if (!audioRunning && !starting) startAudio(); else post({ type: 'ignition' }); };
  el.btnIgnition.addEventListener('click', toggleIgn);
  el.cruiseIgn.addEventListener('click', toggleIgn);
  el.btnGearbox.addEventListener('click', () => setAutoGear(!autoGear));
  el.cruiseGearbox.addEventListener('click', () => setAutoGear(!autoGear));
  el.btnTraction.addEventListener('click', () => setTraction(!traction));
  el.cruiseTraction.addEventListener('click', () => setTraction(!traction));
  el.btnMic.addEventListener('click', cyclePerspective);
  el.cruiseCam.addEventListener('click', cyclePerspective);

  const toggleAuto = () => {
    setAutoDrive(!autoDrive);
    if (autoDrive && !audioRunning && !starting) startAudio();
  };
  el.btnAuto.addEventListener('click', toggleAuto);
  el.cruiseAuto.addEventListener('click', toggleAuto);
  el.btnRecord.addEventListener('click', toggleRecording);
  el.cruiseRec.addEventListener('click', toggleRecording);
  el.cruiseHudToggle.addEventListener('click', () => {
    hudVisible = !hudVisible;
    el.cruiseHud.classList.toggle('hidden-hud', !hudVisible);
    el.cruiseHudToggle.classList.toggle('active', hudVisible);
  });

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

  // Unified conflict-free keyboard bindings
  window.addEventListener('keydown', (ev) => {
    const tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (ev.key === 'Control' && !ev.repeat) {
      plainCtrlDown = true;
      ctrlUsedAsMod = false;
      return;
    }
    if (ev.ctrlKey) {
      ctrlUsedAsMod = true;
      return;
    }
    if (ev.metaKey || ev.altKey) return;

    const k = ev.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab'].includes(k)) {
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
    if (k === 'a') {
      keySteerL = true;
      sendPedals();
      return;
    }
    if (k === 'd') {
      keySteerR = true;
      sendPedals();
      return;
    }
    if (k === 'v') {
      if (!keyClutch) { keyClutch = true; sendPedals(); }
      return;
    }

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
      // Only trigger downshift on plain Control tap (never interferes with Ctrl+C/R/W/T)
      if (plainCtrlDown && !ctrlUsedAsMod) {
        if (!audioRunning && !starting) startAudio();
        post({ type: 'shift', dir: -1 });
      }
      plainCtrlDown = false;
      ctrlUsedAsMod = false;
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
    padSteer = 0; padGas = 0; padBrake = 0; padClutch = false;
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
