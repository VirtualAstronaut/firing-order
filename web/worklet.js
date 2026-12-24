'use strict';

const SIM_RATE = 48000;
const MAX_BLOCK = 512;

function readCString(memory, ptr) {
  const bytes = new Uint8Array(memory.buffer);
  let end = ptr;
  while (end < bytes.length && bytes[end] !== 0) end++;
  let out = '';
  for (let i = ptr; i < end; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < end) {
      const b1 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const u = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 0x3ff));
    }
  }
  return out;
}

const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

class FiringOrderProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.exports = null;
    this.ready = false;
    this.failed = false;
    this.cpu = 0;
    this.framesSinceTelemetry = 0;
    this.scope = new Float32Array(64);
    this.scopeIdx = 0;
    this.scopeDecim = 0;

    // Resampler state (only used when AudioContext sampleRate !== 48000)
    this.ringL = new Float32Array(4096);
    this.ringR = new Float32Array(4096);
    this.ringRead = 0;
    this.ringWrite = 0;
    this.ringCount = 0;
    this.frac = 0;
    this.ratio = SIM_RATE / sampleRate;

    // Recorder buffer (48 kHz interleaved stereo)
    this.recording = false;
    this.recBuf = new Float32Array(12000 * 2);
    this.recLen = 0;

    this.port.onmessage = (ev) => this.handleMessage(ev.data);

    const opts = (options && options.processorOptions) || {};
    this.initWasm(opts).catch((err) => {
      this.failed = true;
      this.port.postMessage({ type: 'error', message: String(err && err.message ? err.message : err) });
    });
  }

  async initWasm(opts) {
    if (!opts.wasmBytes) throw new Error('Missing WebAssembly binary');
    const mod = await WebAssembly.compile(opts.wasmBytes);
    const imports = {};
    for (const imp of WebAssembly.Module.imports(mod)) {
      if (imp.kind !== 'function') continue;
      if (!imports[imp.module]) imports[imp.module] = {};
      if (imp.module === 'wasi_snapshot_preview1' && imp.name === 'proc_exit') {
        imports[imp.module][imp.name] = (code) => {
          throw new Error('WASM exited with code ' + code);
        };
      } else {
        imports[imp.module][imp.name] = () => 0;
      }
    }
    const instance = await WebAssembly.instantiate(mod, imports);
    const e = instance.exports;
    if (e._initialize) e._initialize();
    e.fo_init();

    if (typeof opts.volume === 'number') e.fo_set_volume(opts.volume);
    if (typeof opts.mic === 'number') e.fo_set_mic(opts.mic);
    if (typeof opts.traction === 'boolean') e.fo_set_traction(opts.traction ? 1 : 0);
    if (typeof opts.autoGear === 'boolean') e.fo_set_auto_gear(opts.autoGear ? 1 : 0);
    if (typeof opts.autoDrive === 'boolean') e.fo_set_auto_drive(opts.autoDrive ? 1 : 0);
    if (typeof opts.engineIndex === 'number' && opts.engineIndex > 0) {
      e.fo_set_engine(opts.engineIndex);
    }

    const count = e.fo_engine_count();
    const engines = [];
    for (let i = 0; i < count; i++) {
      engines.push({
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

    this.exports = e;
    this.ready = true;
    this.port.postMessage({ type: 'ready', engines, sampleRate });
  }

  flushRecording() {
    if (this.recLen <= 0) return;
    const chunk = this.recBuf.slice(0, this.recLen);
    this.recLen = 0;
    this.port.postMessage({ type: 'recChunk', data: chunk }, [chunk.buffer]);
  }

  handleMessage(msg) {
    if (!msg) return;
    if (msg.type === 'record') {
      if (msg.on) {
        this.recording = true;
        this.recLen = 0;
      } else {
        this.recording = false;
        this.flushRecording();
        this.port.postMessage({ type: 'recDone' });
      }
      return;
    }
    if (!this.ready || !this.exports) return;
    const e = this.exports;
    switch (msg.type) {
      case 'engine':
        e.fo_set_engine(msg.index | 0);
        break;
      case 'pedals':
        e.fo_set_pedals(msg.gas, msg.brake, msg.clutch);
        break;
      case 'shift':
        e.fo_shift(msg.dir | 0);
        break;
      case 'ignition':
        e.fo_toggle_ignition();
        break;
      case 'autoDrive':
        e.fo_set_auto_drive(msg.on ? 1 : 0);
        break;
      case 'autoGear':
        e.fo_set_auto_gear(msg.on ? 1 : 0);
        break;
      case 'traction':
        e.fo_set_traction(msg.on ? 1 : 0);
        break;
      case 'mic':
        e.fo_set_mic(msg.mic | 0);
        break;
      case 'volume':
        e.fo_set_volume(msg.volume);
        break;
      case 'world':
        if (e.fo_set_world) e.fo_set_world(msg.grade || 0, msg.tunnel || 0, msg.wall || 0);
        break;
      case 'flyby':
        if (e.fo_set_flyby) e.fo_set_flyby(msg.active ? 1 : 0, msg.dist || 8, msg.pan || 0);
        break;
    }
  }

  renderSim(frames) {
    const e = this.exports;
    const n = e.fo_render(Math.min(frames, MAX_BLOCK));
    const ptr = e.fo_get_buffer();
    const buf = new Float32Array(e.memory.buffer, ptr, n * 2);

    // Downsample mono signal into 64-point oscilloscope ring
    for (let i = 0; i < n; i++) {
      if (++this.scopeDecim >= 4) {
        this.scopeDecim = 0;
        this.scope[this.scopeIdx] = 0.5 * (buf[2 * i] + buf[2 * i + 1]);
        this.scopeIdx = (this.scopeIdx + 1) & 63;
      }
    }

    if (this.recording) {
      const need = n * 2;
      if (this.recLen + need > this.recBuf.length) this.flushRecording();
      this.recBuf.set(buf, this.recLen);
      this.recLen += need;
    }

    return { buf, n };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : null;
    const frames = outL.length;

    if (!this.ready || this.failed) {
      outL.fill(0);
      if (outR) outR.fill(0);
      return true;
    }

    const t0 = nowMs();
    if (sampleRate === SIM_RATE) {
      const { buf, n } = this.renderSim(frames);
      for (let i = 0; i < n; i++) {
        outL[i] = buf[2 * i];
        if (outR) outR[i] = buf[2 * i + 1];
      }
      for (let i = n; i < frames; i++) {
        outL[i] = 0;
        if (outR) outR[i] = 0;
      }
    } else {
      // Linear resampling when the device runs at 44.1 kHz / 96 kHz / etc.
      const needed = Math.ceil(frames * this.ratio) + 4;
      while (this.ringCount < needed) {
        const { buf, n } = this.renderSim(128);
        for (let i = 0; i < n; i++) {
          this.ringL[this.ringWrite] = buf[2 * i];
          this.ringR[this.ringWrite] = buf[2 * i + 1];
          this.ringWrite = (this.ringWrite + 1) & 4095;
          this.ringCount++;
        }
      }
      for (let i = 0; i < frames; i++) {
        const i0 = this.ringRead;
        const i1 = (i0 + 1) & 4095;
        const f = this.frac;
        outL[i] = this.ringL[i0] * (1 - f) + this.ringL[i1] * f;
        if (outR) outR[i] = this.ringR[i0] * (1 - f) + this.ringR[i1] * f;
        this.frac += this.ratio;
        const adv = Math.floor(this.frac);
        if (adv > 0) {
          this.frac -= adv;
          this.ringRead = (this.ringRead + adv) & 4095;
          this.ringCount = Math.max(0, this.ringCount - adv);
        }
      }
    }
    const elapsedMs = nowMs() - t0;
    const budgetMs = (frames / sampleRate) * 1000;
    this.cpu = this.cpu * 0.94 + 0.06 * (elapsedMs / Math.max(0.01, budgetMs));

    this.framesSinceTelemetry += frames;
    if (this.framesSinceTelemetry >= sampleRate / 30) {
      this.framesSinceTelemetry = 0;
      const e = this.exports;
      const ptr = e.fo_get_telemetry();
      const tm = new Float64Array(e.memory.buffer, ptr, 24);
      const data = new Array(24);
      for (let i = 0; i < 24; i++) data[i] = tm[i];
      const scope = new Float32Array(64);
      for (let i = 0; i < 64; i++) scope[i] = this.scope[(this.scopeIdx + i) & 63];
      this.port.postMessage({ type: 'telemetry', data, cpu: this.cpu, scope }, [scope.buffer]);
    }

    return true;
  }
}

registerProcessor('firing-order-processor', FiringOrderProcessor);
