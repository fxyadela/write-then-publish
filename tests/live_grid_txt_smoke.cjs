const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const BrowserZip = require('./helpers/browser_zip.cjs');

const source = fs.readFileSync('src/app.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const liveBrowserSource = fs.readFileSync('src/live-photo-browser.js', 'utf8');

function section(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `missing section: ${start} -> ${end}`);
  return source.slice(first, last);
}

// 1. Verify HTML entry points & controls exist
for (const expectedId of [
  'id="txtCardToolbarBtn"',
  'id="livePhotoGridOverviewCanvas"',
  'id="livePhotoGridSlots"',
  'id="livePhotoGridBatchInput"',
  'id="livePhotoTrimStartNum"',
  'id="livePhotoTrimEndNum"',
  'id="livePhotoOverallBadgeInput"',
  'id="livePhotoTxtEnableInput"',
  'id="livePhotoTxtFileInput"',
  'id="livePhotoTxtShowPreviewInput"',
  'id="livePhotoTxtRemarkInput"',
  'id="txtCardModal"',
  'data-live-mode="grid-2x2"',
  'data-live-mode="grid-4x1"',
  'data-live-duration="original"',
  'data-live-label-pos="top-left"',
  'data-live-label-pos="bottom"',
]) {
  assert.ok(html.includes(expectedId), `index.html missing ${expectedId}`);
}
assert.ok(liveBrowserSource.includes('composeMultiCellLiveVideo'), 'browser live engine supports multi-cell composition');

// 2. Test layout math, vector TXT card drawing, and Portable ZIP 4-video + TXT round-trip
const drawnTexts = [];
function createMockCanvasContext() {
  return {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    scale() {},
    drawImage() {},
    measureText(text) {
      return { width: Array.from(String(text || '')).length * 14 };
    },
    fillText(text) {
      drawnTexts.push(String(text));
    },
  };
}

const fixture = (name) => fs.readFileSync(`tests/fixtures/portable/${name}`);
const imageStore = new Map();
const videoStore = new Map();
const liveMediaFiles = new Map();
const state = { projects: [], currentProjectId: null, historyFilter: 'cards', historyOpen: false };
let nextId = 0;

const ctx = {
  Blob,
  TextEncoder,
  fetch,
  Date,
  JSON,
  String,
  Number,
  Object,
  Array,
  Map,
  Set,
  Math,
  Error,
  RegExp,
  state,
  liveMediaFiles,
  activeStorageScope: 'guest',
  MAX_PROJECTS: 24,
  CARD_CONTENT_WIDTH: 780,
  window: { JSZip: BrowserZip },
  cloudState: { user: null },
  els: { status: {}, projectHistory: { scrollTop: 0 } },
  document: {
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: createMockCanvasContext,
          toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        };
      }
      return { style: {} };
    },
  },
  clamp: (v, min, max) => Math.min(max, Math.max(min, v)),
  finiteNumber: (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  },
  roundedRect() {},
  clampText(context, text, maxWidth) {
    const raw = String(text || '');
    if (context.measureText(raw).width <= maxWidth) return raw;
    const maxChars = Math.max(1, Math.floor(maxWidth / 14) - 1);
    return `${raw.slice(0, maxChars)}…`;
  },
  isDarkHexColor(hex) {
    return String(hex).toLowerCase() === '#17202f';
  },
  readForm: () => ({ bgColor: '#ffffff', textColor: '#202938', accentColor: '#2563eb' }),
  isBuiltInProject: () => false,
  createProject: (data) => ({ id: `import-${++nextId}`, title: '四宫格测试', updatedAt: Date.now(), data: JSON.parse(JSON.stringify(data)) }),
  imageSourceKey: (project, image) => `${project}::${image}`,
  writeImageSource: async (key, data) => imageStore.set(key, data),
  readImageSource: async (key) => imageStore.get(key),
  readFileAsDataURL: async (blob) => `data:${blob.type || 'image/png'};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`,
  writeLiveMediaBlob: async (key, blob) => videoStore.set(key, blob),
  readLiveMediaBlob: async (key) => videoStore.get(key),
  replaceLiveMediaCache: (key, blob, name) => liveMediaFiles.set(key, { blob, name }),
  cloudApi: () => null,
  saveState: () => true,
  applyForm() {},
  syncGuideReadOnlyMode() {},
  resetTextHistory() {},
  render: async () => {},
  saveProjectStore() {},
  setHistoryFilter(f) { state.historyFilter = f; },
  setHistoryOpen(o) { state.historyOpen = o; },
};

vm.createContext(ctx);
vm.runInContext([
  section('function projectCreatedAt(', 'function loadProjectStore('),
  section('function normalizeObsidianImagePath(', 'function countMarkdownImageReferences('),
  section('function portableMediaExtension(', 'async function exportPortableProject('),
  section('async function inspectPortableProject(', 'async function inspectPortableFolder('),
  section('const LIVE_PHOTO_DURATIONS =', 'const imageCache = new Map();'),
  section('const LIVE_CROP_MIN_SIZE = 32;', 'function livePhotoDuration()'),
].join('\n'), ctx);

(async () => {
  // Test A: 2x2 grid layout with top-left labels + overall task badge + TXT prompt card
  const layout2x2 = ctx.computeLiveCompositeLayout({
    mode: 'grid-2x2',
    aspect: '1.777778',
    labelPosition: 'top-left',
    overallBadge: '同一任务 · 4 模型横评',
    cells: [
      { label: 'Seedance 2.0', start: 0, end: 5 },
      { label: 'Kling 2.1', start: 0.5, end: 4.5 },
      { label: 'Veo 3', start: 1.0, end: 6.0 },
      { label: 'Sora', start: 0, end: 3.8 },
    ],
    txtCard: {
      enabled: true,
      fileName: '宇航员猫咪_多模型实测提示词.txt',
      rawText: '一只穿着复古宇航服的橘猫在月球表面慢动作跳跃，电影级逆光镜头。\n4K 超高清细节，尘土飞扬，真实物理重力感。\n第三行不会在两行微缩预览里直接完整展示。',
      showPreview: true,
      tagText: '私发提示词',
      remarkText: '需要这个提示词文档的话可评论/私信，我私发给你们',
    },
  });

  assert.equal(layout2x2.cells.length, 4);
  assert.ok(layout2x2.topHeaderRect, 'uses non-overlapping top header bar when per-cell badges are top-left');
  assert.equal(layout2x2.gridOverlayBadge, '');
  assert.ok(layout2x2.txtRect && layout2x2.txtRect.height > 150, 'reserves exact space for attached TXT card');
  assert.equal(layout2x2.cells[0].x, 0);
  assert.ok(layout2x2.cells[1].x > layout2x2.cells[0].width);
  assert.equal(layout2x2.cells[2].x, 0);
  assert.ok(layout2x2.cells[2].y > layout2x2.cells[0].y);

  // Test B: 4x1 horizontal 4-in-a-row layout ("竖着的四宫格，意思是4×1，四个横向排列") with bottom labels
  const layout4x1 = ctx.computeLiveCompositeLayout({
    mode: 'grid-4x1',
    aspect: '0.5625',
    labelPosition: 'bottom',
    overallBadge: '竖屏 4×1 横向对比',
    cells: [
      { label: '模型 A' },
      { label: '模型 B' },
      { label: '模型 C' },
      { label: '模型 D' },
    ],
    txtCard: { enabled: false },
  });

  assert.equal(layout4x1.cells.length, 4);
  assert.equal(layout4x1.captionRects.length, 4, 'renders 4 bottom captions under the 4 horizontal cells');
  assert.equal(layout4x1.gridOverlayBadge, '竖屏 4×1 横向对比', 'places overall badge at grid top-left when cells use bottom captions');
  for (let i = 1; i < 4; i++) {
    assert.equal(layout4x1.cells[i].y, layout4x1.cells[0].y, 'all 4 cells sit on the same horizontal row');
    assert.ok(layout4x1.cells[i].x > layout4x1.cells[i - 1].x, 'cells progress left-to-right');
    assert.ok(layout4x1.cells[i].height > layout4x1.cells[i].width, 'each 9:16 cell is portrait/vertical');
  }

  // Test C: Vector TXT Card rendering (preview ON vs preview OFF, light vs dark card)
  drawnTexts.length = 0;
  const mockCtx = createMockCanvasContext();
  ctx.drawTxtAttachmentCardAtRect(
    mockCtx,
    { x: 0, y: 0, width: 780, height: 210 },
    layout2x2.txtRect ? {
      fileName: '宇航员猫咪_多模型实测提示词.txt',
      rawText: '第一行提示词内容\n第二行镜头语言描述\n第三行隐藏内容',
      showPreview: true,
      tagText: '私发提示词',
      remarkText: '需要完整提示词文档我私发给你们',
    } : {},
    { bgColor: '#17202f', textColor: '#f8fafc', accentColor: '#38bdf8' },
  );
  assert.ok(drawnTexts.includes('TXT'));
  assert.ok(drawnTexts.some((t) => t.includes('.txt')), 'preserves .txt filename suffix');
  assert.ok(drawnTexts.some((t) => t.includes('第一行提示词内容')), 'renders 2-line preview when enabled');
  assert.ok(drawnTexts.some((t) => t.includes('私发提示词')), 'renders custom remark tag');
  assert.ok(drawnTexts.some((t) => t.includes('私发给你们')), 'renders custom remark note');

  drawnTexts.length = 0;
  ctx.drawTxtAttachmentCardAtRect(
    mockCtx,
    { x: 0, y: 0, width: 780, height: 140 },
    {
      fileName: '不剧透提示词.txt',
      rawText: '机密提示词正文不应露出',
      showPreview: false,
      tagText: '评论领取',
      remarkText: '评论区扣 1 私发 TXT 原件',
    },
    { bgColor: '#ffffff', textColor: '#202938', accentColor: '#2563eb' },
  );
  assert.ok(!drawnTexts.some((t) => t.includes('机密提示词正文不应露出')), 'hides prompt body when showPreview is unchecked');
  assert.ok(drawnTexts.some((t) => t.includes('正文已折叠防剧透')));

  // Test D: Portable Original ZIP lossless roundtrip for 4-video grid Live Photo + standalone TXT card
  const mp4Bytes = fixture('source.mp4');
  const pngDataUrl = `data:image/png;base64,${fixture('still.png').toString('base64')}`;
  for (let idx = 0; idx < 4; idx++) {
    // Give each slot a slightly distinguishable valid buffer length check or same valid mp4
    const key = idx === 0 ? 'gridLive' : `gridLive::slot${idx}`;
    liveMediaFiles.set(key, {
      blob: new Blob([mp4Bytes], { type: 'video/mp4' }),
      name: `model-${idx + 1}.mp4`,
    });
  }

  const projectToExport = {
    id: 'proj-grid-1',
    title: '四模型实况对比测试',
    createdAt: Date.UTC(2026, 11, 23, 1),
    updatedAt: Date.UTC(2026, 11, 23, 2),
    data: {
      content: '# 四模型同任务实测\n\n[[image:gridLive]]\n\n[[image:standaloneTxt]]',
      fontSize: 35,
      lineHeight: 1.85,
      images: {
        gridLive: {
          kind: 'live',
          name: '4×1 横向四联实况 + TXT提示词',
          src: pngDataUrl,
          videoKey: 'gridLive',
          videoName: 'model-1.mp4',
          videoDuration: 6.0,
          videoWidth: 720,
          videoHeight: 1280,
          liveSettings: ctx.normalizeLiveMediaSettings({
            mode: 'grid-4x1',
            durationMode: 'original',
            duration: 14.6,
            coverOffset: 9.8,
            speed: 1,
            aspect: '0.5625',
            labelPosition: 'top-left',
            overallBadge: '同一任务 4 模型跑测',
            cells: [
              { slotIndex: 0, videoKey: 'gridLive', videoName: 'Seedance.mp4', start: 0.2, end: 4.8, label: 'Seedance', crop: { x: 0.1, y: 0, width: 0.8, height: 1 } },
              { slotIndex: 1, videoKey: 'gridLive::slot1', videoName: 'Kling.mp4', start: 0.5, end: 5.5, label: 'Kling', crop: { x: 0, y: 0.05, width: 1, height: 0.9 } },
              { slotIndex: 2, videoKey: 'gridLive::slot2', videoName: 'Veo3.mp4', start: 1.0, end: 6.0, label: 'Veo 3', crop: { x: 0.05, y: 0.05, width: 0.9, height: 0.9 } },
              { slotIndex: 3, videoKey: 'gridLive::slot3', videoName: 'Sora.mp4', start: 0.0, end: 3.6, label: 'Sora', crop: { x: 0, y: 0, width: 1, height: 1 } },
            ],
            txtCard: {
              enabled: true,
              fileName: 'prompt.txt',
              rawText: 'Prompt line 1\nPrompt line 2',
              showPreview: true,
              tagText: '提示词',
              remarkText: '私信发送完整 TXT',
            },
          }),
        },
        standaloneTxt: {
          kind: 'txt',
          name: '独立提示词.txt · 提示词展示卡',
          src: pngDataUrl,
          txtSettings: ctx.normalizeTxtCardSettings({
            enabled: true,
            fileName: '独立提示词.txt',
            rawText: '镜头推进，光影细腻',
            showPreview: false,
            tagText: '备注',
            remarkText: '需要 TXT 私发',
          }),
        },
      },
    },
  };

  assert.equal(ctx.portableProjectMigrationUnits(projectToExport), 1 + (2 + 3) + 1, 'counts 4-video live grid + standalone TXT units accurately');

  const outZip = new BrowserZip();
  const folder = outZip.folder('四模型实况对比测试');
  await ctx.writePortableProject(projectToExport, (p, data) => folder.file(p, data), false);
  const zipBlob = await outZip.generateAsync({ type: 'blob' });

  liveMediaFiles.clear();
  videoStore.clear();
  imageStore.clear();

  const inspected = await ctx.inspectPortableZip(zipBlob);
  await ctx.importPortableProject(inspected);

  const restored = state.projects[0];
  const restoredGrid = restored.data.images.gridLive;
  const restoredTxt = restored.data.images.standaloneTxt;
  assert.equal(restoredGrid.kind, 'live');
  assert.equal(restoredGrid.liveSettings.mode, 'grid-4x1');
  assert.equal(restoredGrid.liveSettings.durationMode, 'original');
  assert.equal(restoredGrid.liveSettings.duration, 14.6);
  assert.equal(restoredGrid.liveSettings.coverOffset, 9.8);
  assert.equal(ctx.normalizeLiveMediaSettings({ durationMode: 'original', duration: 95 }).duration, 60);
  assert.equal(ctx.normalizeLiveMediaSettings({ durationMode: 'fixed', duration: 14.6 }).duration, 5);
  assert.equal(restoredGrid.liveSettings.cells.length, 4);
  assert.equal(restoredGrid.liveSettings.cells[2].label, 'Veo 3');
  assert.equal(restoredGrid.liveSettings.cells[3].end, 3.6);
  assert.equal(restoredGrid.liveSettings.txtCard.enabled, true);
  assert.equal(restoredGrid.liveSettings.txtCard.remarkText, '私信发送完整 TXT');
  for (let idx = 0; idx < 4; idx++) {
    const restoredKey = restoredGrid.liveSettings.cells[idx].videoKey;
    assert.ok(restoredKey && videoStore.has(restoredKey), `restored slot ${idx} video blob into IndexedDB`);
    assert.equal(videoStore.get(restoredKey).size, mp4Bytes.length);
  }
  assert.equal(restoredTxt.kind, 'txt');
  assert.equal(restoredTxt.txtSettings.fileName, '独立提示词.txt');
  assert.equal(restoredTxt.txtSettings.showPreview, false);

  console.log('OK: 2x2 & 4x1 live video grids, per-cell crop/start-end trim, top-left/bottom annotations, TXT prompt showcase card, and Portable ZIP roundtrip');
})();
