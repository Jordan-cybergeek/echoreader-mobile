/* Compact mono speech storage for Kokoro narration.
 * 4-bit IMA ADPCM at 8, 16 or 24 kHz gives 32, 64 or 96 kbps.
 * The same decoder works in every browser, with no external library. */
(function () {
  'use strict';

  var MAGIC = 0x44415245; // "ERAD" in little-endian bytes
  var HEADER = 16;
  var STEP = [
    7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,
    130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,
    1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,
    6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,
    29794,32767
  ];
  var INDEX = [-1,-1,-1,-1,2,4,6,8];
  var PRESETS = {
    32: { kbps: 32, rate: 8000 },
    64: { kbps: 64, rate: 16000 },
    96: { kbps: 96, rate: 24000 }
  };
  var QUALITY_KEY = 'echoreader-audio-quality';

  function clamp16(value) { return value > 32767 ? 32767 : value < -32768 ? -32768 : value; }

  function encodeSamples(input, inputRate, targetRate) {
    var range = inputRate > targetRate ? inputRate / targetRate : 1;
    var count = range > 1 ? Math.floor(input.length / range) : input.length;
    var codes = new Uint8Array((count + 1) >> 1);
    var predictor = 0, index = 0, i, byte = 0, high = false;
    for (i = 0; i < count; i++) {
      var sample;
      if (range > 1) {
        var from = Math.floor(i * range), to = Math.floor((i + 1) * range), total = 0, n = 0;
        for (var j = from; j < to && j < input.length; j++) { total += input[j]; n++; }
        sample = n ? total / n : 0;
      } else {
        sample = input[i];
      }
      var pcm = clamp16(Math.round(sample * 32767));
      var step = STEP[index];
      var diff = pcm - predictor;
      var sign = diff < 0 ? 8 : 0;
      if (sign) diff = -diff;
      var code = 0;
      if (diff >= step) { code |= 4; diff -= step; }
      if (diff >= (step >> 1)) { code |= 2; diff -= step >> 1; }
      if (diff >= (step >> 2)) { code |= 1; diff -= step >> 2; }
      var delta = (step >> 3) + ((code & 4) ? step : 0) + ((code & 2) ? (step >> 1) : 0) + ((code & 1) ? (step >> 2) : 0);
      predictor = clamp16(sign ? predictor - delta : predictor + delta);
      code |= sign;
      index = Math.max(0, Math.min(88, index + INDEX[code & 7]));
      if (!high) {
        byte = code & 15;
        high = true;
      } else {
        codes[i >> 1] = byte | ((code & 15) << 4);
        high = false;
      }
    }
    return { codes: codes, count: count };
  }

  function decodeSamples(codes, count) {
    var samples = new Float32Array(count);
    var predictor = 0, index = 0;
    for (var i = 0; i < count; i++) {
      var byte = codes[i >> 1] || 0;
      var code = (i & 1) ? (byte >> 4) : (byte & 15);
      var step = STEP[index];
      var delta = (step >> 3) + ((code & 4) ? step : 0) + ((code & 2) ? (step >> 1) : 0) + ((code & 1) ? (step >> 2) : 0);
      predictor = clamp16((code & 8) ? predictor - delta : predictor + delta);
      index = Math.max(0, Math.min(88, index + INDEX[code & 7]));
      samples[i] = predictor / 32768;
    }
    return samples;
  }

  function getQuality() {
    var value = 64;
    try {
      var stored = Number(localStorage.getItem(QUALITY_KEY));
      if (PRESETS[stored]) value = stored;
    } catch (ignore) {}
    return value;
  }

  function setQuality(kbps) {
    var value = PRESETS[Number(kbps)] ? Number(kbps) : 64;
    try { localStorage.setItem(QUALITY_KEY, String(value)); } catch (ignore) {}
    return value;
  }

  function encode(samples, inputRate, quality) {
    var preset = PRESETS[PRESETS[Number(quality)] ? Number(quality) : getQuality()] || PRESETS[64];
    var size = samples.length;
    var rate = Number(inputRate) || 24000;
    var made = encodeSamples(samples, rate, preset.rate);
    var buffer = new ArrayBuffer(HEADER + made.codes.length);
    var view = new DataView(buffer);
    view.setUint32(0, MAGIC, true);
    view.setUint8(4, 1);
    view.setUint8(5, preset.kbps);
    view.setUint16(6, 0, true);
    view.setUint32(8, preset.rate, true);
    view.setUint32(12, made.count, true);
    new Uint8Array(buffer, HEADER).set(made.codes);
    return {
      buffer: buffer, rate: preset.rate, sourceRate: rate, kbps: preset.kbps,
      sampleCount: made.count, samples: size, bytes: buffer.byteLength,
      seconds: made.count / preset.rate
    };
  }

  function decode(buffer) {
    if (!buffer || buffer.byteLength < 4) return null;
    var view = new DataView(buffer);
    if (view.getUint32(0, true) !== MAGIC) {
      // Earlier EchoReader cache entries were raw [rate float32][samples float32].
      if (buffer.byteLength >= 8) {
        var oldRate = new Float32Array(buffer, 0, 1)[0];
        var oldSamples = new Float32Array(buffer, 4);
        if (oldRate >= 4000 && oldRate <= 96000 && oldSamples.length) return { rate: oldRate, kbps: 0, samples: oldSamples, bytes: buffer.byteLength };
      }
      return null;
    }
    if (buffer.byteLength < HEADER || view.getUint8(4) !== 1) return null;
    var rate = view.getUint32(8, true);
    var count = view.getUint32(12, true);
    var codes = new Uint8Array(buffer, HEADER);
    if (!rate || !count || codes.length < ((count + 1) >> 1)) return null;
    return {
      rate: rate, kbps: view.getUint8(5), sampleCount: count,
      samples: decodeSamples(codes, count), bytes: buffer.byteLength,
      seconds: count / rate
    };
  }

  function estimateBytes(seconds, kbps) {
    var value = PRESETS[Number(kbps)] ? Number(kbps) : getQuality();
    return Math.max(0, Number(seconds) || 0) * value * 1000 / 8;
  }

  window.EchoAudioCodec = Object.freeze({
    encode: encode,
    decode: decode,
    getQuality: getQuality,
    setQuality: setQuality,
    estimateBytes: estimateBytes,
    presets: PRESETS,
    bytesPerSecond: function (kbps) { return (PRESETS[Number(kbps)] ? Number(kbps) : getQuality()) * 1000 / 8; }
  });
})();
