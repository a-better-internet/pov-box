// Extracts <script id="pure"> from index.html and evaluates it in a VM context.
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function loadPure() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = /<script id="pure">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('pure script not found');
  const ctx = vm.createContext({ Math, console, Float32Array, Float64Array, Int16Array, Uint8Array, ArrayBuffer, DataView, Map, JSON, Date, String, Number, Array, Object, isFinite });
  vm.runInContext(m[1], ctx);
  return ctx.POV;
};
// Evaluate the worklet source with fake AudioWorklet globals; returns {PovRing, PovBody}.
module.exports.loadWorklets = function (POV) {
  const reg = {};
  const ctx = vm.createContext({ Math, Float64Array, sampleRate: 48000, AudioWorkletProcessor: class {}, registerProcessor: (n, c) => { reg[n] = c; } });
  vm.runInContext(POV.WORKLET_SRC, ctx);
  return reg;
};
