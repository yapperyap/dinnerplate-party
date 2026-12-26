const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {webcrypto} = require('node:crypto');
const scope={window:{}, crypto:webcrypto, Uint8Array, ArrayBuffer, DataView, TextEncoder, TextDecoder, setTimeout};
const context=vm.createContext(scope);
for (const file of ['daw-mixer.js','daw-core.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../site-overlay',file),'utf8'),context);
const C=scope.window.DAWCore,M=scope.window.DAWMixer;
test('Mixer dB faders map zero to silence, unity to 0 dB, and round trip',()=>{
  assert.equal(M.db(1),0); assert.equal(M.db(0),-Infinity);assert.equal(M.gain(-60),0);
  for(const value of [-48,-12,-6,0,6,12]) assert.ok(Math.abs(M.db(M.gain(value))-value)<1e-10);
});
test('Legacy projects still validate; new mix/envelope automation validates',()=>{
  const p=C.blank();C.validate(p);
  const t=p.tracks[0];p.buses=[M.bus('Shared FX')];t.bus=p.buses[0].id;t.sends={[p.buses[0].id]:.5};
  t.envelope={enabled:true,attack:.1,decay:.3,sustain:.5,release:.4};
  t.fx.midHz=1800;t.fx.midQ=2;t.fx.compRatio=4;t.recordArmed=false;t.automation.highpass=[{beat:0,value:40},{beat:2,value:100}];t.automation.mid=[{beat:0,value:-7}]; C.validate(p);
  t.envelope.sustain=2;assert.throws(()=>C.validate(p),/envelope/i);t.envelope.sustain=.5;
  t.fx.midQ=0;assert.throws(()=>C.validate(p),/effect/i);t.fx.midQ=2;
  t.automation.mid[0].value=30;assert.throws(()=>C.validate(p),/automation/i);
});
test('Mixer channel routing never allows a missing bus',()=>{
  const p=C.blank();p.buses=[M.bus('Reverb')];p.tracks[0].bus='absent';assert.throws(()=>C.validate(p),/missing bus/i);
});
test('24 bit stereo WAV has exact common frame duration and correct data size',()=>{
  const b={numberOfChannels:2,sampleRate:48000,length:48000,getChannelData:()=>new Float32Array(48000)};
  const a=C.wav(b,24),v=new DataView(a);assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(24,true),48000);assert.equal(v.getUint16(34,true),24);assert.equal(v.getUint32(40,true),48000*6);
});

test('K-weighted integrated loudness matches calibrated 1 kHz stereo reference',async()=>{
  const rate=48000,n=rate*3,a=new Float32Array(n);
  for(let i=0;i<n;i++)a[i]=10**(-23/20)*Math.sin(2*Math.PI*1000*i/rate);
  const report=await C.loudness({sampleRate:rate,length:n,numberOfChannels:2,getChannelData:()=>a});
  // FFmpeg ebur128 measures this test signal as -23.0 LUFS and -23.0 dBTP.
  assert.ok(Math.abs(report.lufs+23)<.05);
  assert.ok(Math.abs(report.samplePeak+23)<.05);
  assert.ok(Math.abs(report.truePeakEstimate+23)<.05);
  const normal=C.normalizationGain(report,-14,-1);
  assert.ok(Math.abs(report.lufs+normal.db+14)<1e-5);
  assert.equal(normal.limited,false);
});
test('Loudness gating ignores long silence and refuses ungated clips',async()=>{
  const rate=48000,n=rate*6,a=new Float32Array(n);
  for(let i=0;i<rate*3;i++)a[i]=10**(-23/20)*Math.sin(2*Math.PI*1000*i/rate);
  const report=await C.loudness({sampleRate:rate,length:n,numberOfChannels:2,getChannelData:()=>a});
  assert.ok(Math.abs(report.lufs+23)<.5);
  const silent=await C.loudness({sampleRate:rate,length:rate,numberOfChannels:1,getChannelData:()=>new Float32Array(rate)});
  assert.equal(silent.lufs,-Infinity);assert.equal(C.normalizationGain(silent,-14,-1).available,false);
  const limited=C.normalizationGain({lufs:-27,samplePeak:-2,truePeakEstimate:-.5},-14,-1);
  assert.equal(limited.limited,true);assert.ok(limited.db<0);assert.ok(-.5+limited.db<=-1);
});
