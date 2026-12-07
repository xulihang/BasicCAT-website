// Layout analysis with PP-DocLayoutV3 (ONNX Runtime Web).
// Port of the web-sdk-PP-DocLayoutV3 preprocessing and postprocessing, cut
// down to the boxes used to group OCR lines into panels before merging.
// Detected text regions (paragraphs, captions, balloons) become the panels
// PanelMerger groups the lines by, so neighbouring paragraphs and speech
// balloons stay separate.
//
// The model is the 74 MB fp16 export (input 1x3x800x800). It is loaded and
// cached through the same IndexedDB store as the PaddleOCR models.

const DocLayout = (function() {
  'use strict';

  // ModelScope is the primary source; the GitHub Pages mirror is the fallback.
  const MODEL_URLS = [
    'https://modelscope.cn/models/chenmohan/web-sdk-pp-doclayoutv3/resolve/master/model-fp16.onnx',
    'https://chenmohan123.github.io/web-sdk-PP-DocLayoutV3/models/model-fp16.onnx'
  ];

  const INPUT_SIZE = 800;
  const SCORE_THRESHOLD = 0.5;
  const MIN_BOX_SIZE = 4;

  // The model's 25 output classes, in manifest order. Some names repeat
  // because the model has duplicate class slots.
  const LABELS = [
    'abstract', 'algorithm', 'aside_text', 'chart', 'content',
    'formula', 'doc_title', 'figure_title', 'footer', 'footer',
    'footnote', 'formula_number', 'header', 'header', 'image',
    'formula', 'number', 'paragraph_title', 'reference', 'reference_content',
    'seal', 'table', 'text', 'text', 'vision_footnote'
  ];

  // Only regions that hold running text make useful panels. Figures, tables,
  // charts, seals and formulas are skipped: the lines over them are then
  // clustered by proximity like the lines no region covers.
  const TEXT_LABELS = {
    abstract: true, algorithm: true, aside_text: true, content: true,
    doc_title: true, figure_title: true, footer: true, footnote: true,
    header: true, number: true, paragraph_title: true, reference: true,
    reference_content: true, text: true, vision_footnote: true
  };

  // The worker script sits next to this one, so the path also works from the
  // localized pages that load this file by absolute URL.
  function findScriptUrl() {
    if (typeof document === 'undefined') return '';
    if (document.currentScript && document.currentScript.src) return document.currentScript.src;
    const scripts = document.getElementsByTagName('script');
    for (let i = scripts.length - 1; i >= 0; i--) {
      if (/\/doclayout\.js(\?|$)/.test(scripts[i].src)) return scripts[i].src;
    }
    return '';
  }
  const SCRIPT_URL = findScriptUrl();
  const WORKER_URL = SCRIPT_URL
    ? new URL('doclayout.worker.js', SCRIPT_URL).href
    : 'js/doclayout.worker.js';

  let session = null;
  let sessionPromise = null;
  // Set when WebGPU cannot run the model, so later detections use WASM.
  let forceWasm = false;
  // Inference runs in an isolated worker; null until needed.
  let worker = null;
  let workerReady = false;
  let workerBackend = null;
  // ONNX Runtime sessions are not guaranteed to accept concurrent runs (the
  // tall-image path starts several OCR parts at once), so detections queue up.
  let queue = Promise.resolve();

  function sigmoid(value) {
    if (value >= 0) return 1 / (1 + Math.exp(-value));
    const exponential = Math.exp(value);
    return exponential / (1 + exponential);
  }

  // order_logits[q][r] is the model's vote that query q comes before query r.
  // The SDK turns those pairwise votes into one reading-order rank per query.
  function readingOrderRanks(orderLogits, queries) {
    const votes = new Float64Array(queries);
    for (let query = 0; query < queries; query++) {
      let vote = 0;
      for (let previous = 0; previous < query; previous++) {
        vote += sigmoid(orderLogits[previous * queries + query]);
      }
      for (let next = query + 1; next < queries; next++) {
        vote += 1 - sigmoid(orderLogits[query * queries + next]);
      }
      votes[query] = vote;
    }

    const pointers = [];
    for (let query = 0; query < queries; query++) pointers.push(query);
    pointers.sort(function(left, right) {
      return votes[left] - votes[right] || left - right;
    });

    const ranks = new Int32Array(queries);
    for (let rank = 0; rank < pointers.length; rank++) ranks[pointers[rank]] = rank;
    return ranks;
  }

  async function loadModelBuffer() {
    for (let i = 0; i < MODEL_URLS.length; i++) {
      try {
        return await OCR.loadModelBuffer(MODEL_URLS[i]);
      } catch (e) {
        if (i === MODEL_URLS.length - 1) throw e;
        console.warn('[DocLayout] Model download failed, trying mirror:', e);
      }
    }
    return null;
  }

  // The main-thread session always uses WASM. The WebGPU attempt runs in the
  // worker so that a failing WebGPU kernel cannot poison PaddleOCR's ORT
  // instance (ORT's WebGPU backend keeps its reentrancy guard set when a
  // kernel throws, after which every following kernel errors out).
  async function createSession() {
    if (!window.ort) throw new Error('ONNX Runtime is not loaded');
    const modelBuffer = await loadModelBuffer();
    session = await window.ort.InferenceSession.create(modelBuffer, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all'
    });
    return session;
  }

  async function ensureSession() {
    if (session) return session;
    if (sessionPromise) return sessionPromise;
    sessionPromise = createSession().catch(function(e) {
      // Let a later run retry (e.g. the network came back).
      sessionPromise = null;
      throw e;
    });
    return sessionPromise;
  }

  async function runOnce(ortSession, data) {
    const input = new window.ort.Tensor('float32', data, [1, 3, INPUT_SIZE, INPUT_SIZE]);
    const feeds = {};
    feeds[ortSession.inputNames[0]] = input;
    try {
      return await ortSession.run(feeds);
    } finally {
      if (input.dispose) input.dispose();
    }
  }

  function disposeOutputs(outputs) {
    const seen = [];
    for (const name in outputs) {
      const tensor = outputs[name];
      if (tensor && tensor.dispose && seen.indexOf(tensor) === -1) {
        seen.push(tensor);
        tensor.dispose();
      }
    }
  }

  // WebGPU session creation and inference occasionally never settle on some
  // drivers. The timeouts make sure a stuck worker falls back to WASM instead
  // of leaving the detection (and every queued detection after it) waiting.
  const WORKER_INIT_TIMEOUT = 30000;
  const WORKER_GPU_RUN_TIMEOUT = 15000;
  const WORKER_WASM_RUN_TIMEOUT = 60000;

  function callWorker(message, transfer, timeoutMs) {
    return new Promise(function(resolve, reject) {
      if (!worker) {
        reject(new Error('Layout worker is not running'));
        return;
      }
      let settled = false;
      const timer = setTimeout(function() {
        if (settled) return;
        settled = true;
        reject(new Error('Layout worker ' + message.type + ' timed out'));
      }, timeoutMs);
      const settle = function(fn, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      worker.onmessage = function(e) {
        const data = e.data || {};
        if (data.type === 'error') settle(reject, new Error(data.message));
        else settle(resolve, data);
      };
      worker.onerror = function(e) {
        settle(reject, new Error((e && e.message) || 'Layout worker error'));
      };
      worker.postMessage(message, transfer || []);
    });
  }

  async function ensureWorker(backend) {
    if (worker && workerReady && workerBackend === backend) return worker;
    if (worker) terminateWorker();
    if (typeof Worker === 'undefined') throw new Error('Web Workers are not supported');

    const info = OCR.getOrtInfo();
    // The buffer is transferred to the worker; the main thread re-reads it
    // from the IndexedDB cache if the main-thread fallback is needed.
    const modelBuffer = await loadModelBuffer();

    worker = new Worker(WORKER_URL);
    workerBackend = backend;
    workerReady = false;
    await callWorker({
      type: 'init',
      scripts: info.scripts,
      wasmPaths: info.wasmPaths,
      backend: backend,
      modelBuffer: modelBuffer
    }, [modelBuffer], WORKER_INIT_TIMEOUT);
    workerReady = true;
    return worker;
  }

  function terminateWorker() {
    if (worker) {
      try { worker.terminate(); } catch (e) {}
    }
    worker = null;
    workerReady = false;
    workerBackend = null;
  }

  function workerResult(result) {
    return {
      logits: { data: result.logits, dims: result.logitsDims },
      boxes: { data: result.boxes, dims: result.boxesDims },
      orderRanks: result.orderRanks || null,
      dispose: function() {}
    };
  }

  async function runOnWorker(backend, data) {
    await ensureWorker(backend);
    const result = await callWorker({
      type: 'run',
      data: data,
      dims: [1, 3, INPUT_SIZE, INPUT_SIZE]
    }, null, backend === 'wasm' ? WORKER_WASM_RUN_TIMEOUT : WORKER_GPU_RUN_TIMEOUT);
    return workerResult(result);
  }

  // Run on the backend selected for OCR, in the worker so inference never
  // blocks the main thread: WebGPU first when chosen, then a WASM worker, and
  // finally a main-thread WASM session if workers cannot run at all.
  async function runWithFallback(data) {
    const wantsWebgpu = !forceWasm && typeof OCR !== 'undefined'
      && OCR.getBackend && OCR.getBackend() === 'webgpu';

    if (wantsWebgpu) {
      try {
        return await runOnWorker('webgpu', data);
      } catch (e) {
        console.warn('[DocLayout] WebGPU failed, using WASM:', e);
        forceWasm = true;
        terminateWorker();
      }
    }

    try {
      return await runOnWorker('wasm', data);
    } catch (e) {
      console.warn('[DocLayout] WASM worker failed, using main-thread WASM:', e);
      terminateWorker();
    }

    const ortSession = await ensureSession();
    const outputs = await runOnce(ortSession, data);
    const orderLogits = findOutput(outputs, ortSession, 'order_logits', 2);
    return {
      logits: findOutput(outputs, ortSession, 'logits', 0),
      boxes: findOutput(outputs, ortSession, 'pred_boxes', 1),
      orderRanks: orderLogits ? readingOrderRanks(orderLogits.data, orderLogits.dims[1]) : null,
      dispose: function() { disposeOutputs(outputs); }
    };
  }

  // Resize the whole image to the model's square input (as the SDK's
  // preprocessor does) and return a normalized NCHW float32 tensor.
  function preprocess(img) {
    const canvas = document.createElement('canvas');
    canvas.width = INPUT_SIZE;
    canvas.height = INPUT_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, INPUT_SIZE, INPUT_SIZE);

    const pixels = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
    const plane = INPUT_SIZE * INPUT_SIZE;
    const data = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      data[i] = pixels[i * 4] / 255;
      data[plane + i] = pixels[i * 4 + 1] / 255;
      data[2 * plane + i] = pixels[i * 4 + 2] / 255;
    }
    return data;
  }

  function findOutput(outputs, ortSession, name, index) {
    if (outputs[name]) return outputs[name];
    const fallback = ortSession.outputNames && ortSession.outputNames[index];
    return fallback ? outputs[fallback] : null;
  }

  // logits: [1, queries, classes], boxes: [1, queries, 4] normalized
  // center-x/center-y/width/height. Scores are sigmoid logits; the boxes are
  // scaled to the original image size. Each region keeps the model's reading
  // order rank.
  function postprocess(logits, boxes, orderRanks, width, height) {
    const queries = logits.dims[1];
    const classes = logits.dims[2];
    const scores = logits.data;
    const coords = boxes.data;
    const regions = [];

    for (let q = 0; q < queries; q++) {
      let best = -Infinity;
      let bestClass = 0;
      const offset = q * classes;
      for (let c = 0; c < classes; c++) {
        const value = scores[offset + c];
        if (value > best) {
          best = value;
          bestClass = c;
        }
      }
      const score = sigmoid(best);
      if (score < SCORE_THRESHOLD) continue;
      const label = LABELS[bestClass];
      if (!TEXT_LABELS[label]) continue;

      const b = q * 4;
      const boxWidth = coords[b + 2] * width;
      const boxHeight = coords[b + 3] * height;
      let left = (coords[b] - coords[b + 2] / 2) * width;
      let top = (coords[b + 1] - coords[b + 3] / 2) * height;
      let rightEdge = left + boxWidth;
      let bottomEdge = top + boxHeight;

      left = Math.max(0, Math.min(width, left));
      top = Math.max(0, Math.min(height, top));
      rightEdge = Math.max(0, Math.min(width, rightEdge));
      bottomEdge = Math.max(0, Math.min(height, bottomEdge));

      if (rightEdge - left < MIN_BOX_SIZE || bottomEdge - top < MIN_BOX_SIZE) continue;

      regions.push({
        left: left,
        top: top,
        width: rightEdge - left,
        height: bottomEdge - top,
        label: label,
        score: score,
        order: orderRanks ? orderRanks[q] : undefined
      });
    }
    if (orderRanks) regions.sort(function(a, b) { return a.order - b.order; });
    return regions;
  }

  // Reorder merged blocks by the reading order PP-DocLayout assigned to the
  // detected regions: a block goes to the smallest region containing its
  // centre, and regions are visited in the model's order. Blocks outside
  // every region keep their geometric order and come last.
  function orderBlocks(blocks, panels) {
    if (!blocks || blocks.length < 2 || !panels || panels.length === 0) return blocks;

    const ranked = [];
    for (let i = 0; i < panels.length; i++) {
      if (typeof panels[i].order === 'number') ranked.push(panels[i]);
    }
    if (ranked.length === 0) return blocks;

    ranked.sort(function(a, b) { return a.order - b.order; });
    const byArea = ranked.slice().sort(function(a, b) {
      return a.width * a.height - b.width * b.height;
    });
    const groups = ranked.map(function() { return []; });
    const outside = [];

    blocks.forEach(function(block) {
      const b = block.box;
      const left = Math.min(b[0][0], b[3][0]);
      const top = Math.min(b[0][1], b[1][1]);
      const right = Math.max(b[1][0], b[2][0]);
      const bottom = Math.max(b[2][1], b[3][1]);
      const centerX = (left + right) / 2;
      const centerY = (top + bottom) / 2;

      let group = -1;
      for (let i = 0; i < byArea.length; i++) {
        const panel = byArea[i];
        if (centerX >= panel.left && centerX <= panel.left + panel.width
            && centerY >= panel.top && centerY <= panel.top + panel.height) {
          group = ranked.indexOf(panel);
          break;
        }
      }
      if (group >= 0) groups[group].push(block);
      else outside.push(block);
    });

    const ordered = [];
    for (let g = 0; g < groups.length; g++) {
      for (let i = 0; i < groups[g].length; i++) ordered.push(groups[g][i]);
    }
    for (let i = 0; i < outside.length; i++) ordered.push(outside[i]);
    return ordered;
  }

  // Detect the text regions of an image. Resolves with
  // [{ left, top, width, height, label, score }] in the image's own pixels.
  function detectPanels(imageDataURL, onProgress) {
    const operation = queue.then(function() {
      return detectOnce(imageDataURL, onProgress);
    });
    queue = operation.then(function() {}, function() {});
    return operation;
  }

  async function detectOnce(imageDataURL, onProgress) {
    const img = new Image();
    img.src = imageDataURL;
    await new Promise(function(resolve, reject) {
      img.onload = resolve;
      img.onerror = function() { reject(new Error('Failed to load image for layout analysis')); };
    });

    if (onProgress) onProgress(t('layout_model_loading'));

    if (onProgress) onProgress(t('layout_analyzing'));
    const data = preprocess(img);
    const result = await runWithFallback(data);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    let regions = [];
    try {
      if (result.logits && result.boxes) {
        regions = postprocess(result.logits, result.boxes, result.orderRanks, width, height);
      }
    } finally {
      result.dispose();
    }
    return regions;
  }

  return {
    detectPanels: detectPanels,
    orderBlocks: orderBlocks
  };
})();
