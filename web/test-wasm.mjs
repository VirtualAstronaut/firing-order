import fs from 'node:fs';
import path from 'node:path';

const wasmPath = process.argv[2] || path.join('web', 'firing-order.wasm');
const fast = process.argv.includes('--fast');
const wasmBytes = fs.readFileSync(wasmPath);

const mod = await WebAssembly.compile(wasmBytes);
const imports = {};
for (const imp of WebAssembly.Module.imports(mod)) {
  if (imp.kind !== 'function') continue;
  if (!imports[imp.module]) imports[imp.module] = {};
  if (imp.module === 'wasi_snapshot_preview1' && imp.name === 'proc_exit') {
    imports[imp.module][imp.name] = (code) => {
      throw new Error(`proc_exit(${code})`);
    };
  } else {
    imports[imp.module][imp.name] = () => 0;
  }
}

const instance = await WebAssembly.instantiate(mod, imports);
const e = instance.exports;
if (e._initialize) e._initialize();

const readStr = (ptr) => {
  const u8 = new Uint8Array(e.memory.buffer);
  let end = ptr;
  while (u8[end] !== 0) end++;
  return Buffer.from(u8.subarray(ptr, end)).toString('utf8');
};

const count = e.fo_load_specs();
if (count < 1) {
  console.error('No engines reported by fo_load_specs()');
  process.exit(1);
}

e.fo_init();
const blocksPerSec = 48000 / 128;
const runSeconds = fast ? 3 : 15;
let failed = 0;

for (let i = 0; i < count; i++) {
  const name = readStr(e.fo_engine_name(i));
  const idleTarget = e.fo_engine_idle(i);
  const redline = e.fo_engine_redline(i);
  const isProp = e.fo_engine_is_prop(i) !== 0;

  e.fo_set_engine(i);
  e.fo_set_pedals(0, 0, 0);
  e.fo_set_auto_drive(0);
  e.fo_set_auto_gear(0);
  e.fo_render(128);
  e.fo_render(128);

  let idle = 0, idleN = 0, top = 0, power = 0, finite = true;
  const totalBlocks = Math.floor(runSeconds * blocksPerSec);
  const gasAt = fast ? Math.floor(1.5 * blocksPerSec) : Math.floor(11 * blocksPerSec);

  const t0 = performance.now();
  for (let b = 0; b < totalBlocks; b++) {
    if (b === gasAt) e.fo_set_pedals(1, 0, 0);
    e.fo_render(128);
    const buf = new Float32Array(e.memory.buffer, e.fo_get_buffer(), 256);
    const tm = new Float64Array(e.memory.buffer, e.fo_get_telemetry(), 24);
    if (!fast && b >= 7 * blocksPerSec && b < 11 * blocksPerSec) {
      idle += tm[0];
      idleN++;
    }
    if (b >= gasAt) {
      for (let k = 0; k < 256; k++) power += buf[k] * buf[k];
    }
    if (tm[0] > top) top = tm[0];
    for (let k = 0; k < 256; k++) {
      if (!Number.isFinite(buf[k]) || Math.abs(buf[k]) > 1.0) finite = false;
    }
  }
  const cpuPct = ((performance.now() - t0) / 1000 / runSeconds) * 100;
  const rms = Math.sqrt(power / ((totalBlocks - gasAt) * 256));
  const ok = fast
    ? finite && rms > 0.01 && top > idleTarget * 0.5
    : finite && Math.abs(idle / idleN - idleTarget) < 0.12 * idleTarget && rms > 0.03
      && top > redline * (isProp ? 0.80 : 0.95) && top < redline * 1.05;
  if (!ok) failed++;
  const idleStr = fast ? '  -  ' : (idle / idleN).toFixed(0).padStart(5);
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(22)} idle ${idleStr} (${idleTarget.toFixed(0).padStart(5)})  top ${top.toFixed(0).padStart(6)} (${redline.toFixed(0).padStart(6)})  rms ${rms.toFixed(2)}  cpu ${cpuPct.toFixed(1).padStart(4)}%`
  );
}

console.log(failed ? `${failed} FAILED` : `All ${count} WebAssembly engines passed.`);
process.exit(failed ? 1 : 0);
