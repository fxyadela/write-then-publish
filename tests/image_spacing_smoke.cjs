const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('src/app.js', 'utf8');
const css = fs.readFileSync('src/styles.css', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const layoutJs = fs.readFileSync('src/workspace-layout.js', 'utf8');

function section(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `missing ${start} -> ${end}`);
  return source.slice(first, last);
}

const ctx = {
  window: { Intl },
  Intl,
  CSS: { supports: () => false },
  document: {
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext() {
            return {
              font: '',
              measureText(text) {
                return { width: String(text || '').length * 20 };
              },
            };
          },
        };
      }
      return { style: {} };
    },
  },
  FONT_STACKS: {
    'zh-system': '"PingFang SC", sans-serif',
    'en-system': 'Inter, sans-serif',
  },
  PAIR_RATIOS: { '16:9': 16 / 9, '3:2': 1.5, '4:3': 4 / 3, '1:1': 1 },
  normalizePairRatio: (ratio) => ratio || '16:9',
  clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
  clampCropRect: (crop, img) => crop || { x: 0, y: 0, width: img.width, height: img.height },
  verifiedBadgeSrc: 'badge.svg',
  loadImage: async () => ({ width: 800, height: 450 }),
  findMatchingMarkerClose: () => -1,
  collectMultilineInlineMarkers: () => [],
  parseInlineSourceRange: (src, start, end) => ctx.parseInline(src.slice(start, end), start),
  sliceInlineTokensBySourceRange: (tokens) => tokens,
  resolveInternalImagePairBlock(line) {
    const m = line.match(/^\[\[pair:([\w-]+),([\w-]+)(?:\|([\d:]+))?\]\]$/);
    return m ? { ids: [m[1], m[2]], ratio: m[3] || '16:9' } : null;
  },
  isMarkdownImageBlock: (line) => /^\[\[image:[\w-]+\]\]$/.test(line),
  resolveMarkdownImageBlock: (line) => line.match(/^\[\[image:([\w-]+)\]\]$/)?.[1] || null,
  buildImageReferenceLookup: () => new Map(),
};

vm.createContext(ctx);
vm.runInContext([
  section('const CANVAS_WIDTH =', 'const EXPORT_IMAGE_MIME ='),
  section('function parseBlocks(', 'function renderPage('),
].join('\n'), ctx);

const baseSettings = (content, overrides = {}) => ({
  content,
  images: {
    img1: { src: 'data:image/png;base64,a', layout: { widthPercent: 100, align: 'center' } },
    img2: { src: 'data:image/png;base64,b', layout: { widthPercent: 100, align: 'center' } },
  },
  fontSize: 35,
  lineHeight: 1.85,
  imageHeight: 1048,
  headerMode: 'none',
  zhFont: 'zh-system',
  enFont: 'en-system',
  textColor: '#111111',
  avatar: '',
  ...overrides,
});

(async () => {
  // 1. Default margins (16/16) apply identically for 0 blank lines and 1 blank line
  const [noBlank] = await ctx.buildPages(baseSettings('第一段文字\n[[image:img1]]\n第二段文字'));
  const [p1a, img1a, p2a] = noBlank.items;
  assert.equal(img1a.y - (p1a.y + p1a.lineHeight), 16);
  // 16 - 6px baseline leading skew = 10px layout offset (visually identical ~28px top & bottom)
  assert.equal(p2a.y - (img1a.y + img1a.height), 10);

  const [oneBlank] = await ctx.buildPages(baseSettings('第一段文字\n\n[[image:img1]]\n\n第二段文字'));
  const [p1b, img1b, p2b] = oneBlank.items;
  assert.equal(img1b.y - (p1b.y + p1b.lineHeight), 16);
  assert.equal(p2b.y - (img1b.y + img1b.height), 10);

  // 2. Custom user-configured top/bottom spacing (including 0 and asymmetric values)
  const [zeroGap] = await ctx.buildPages(baseSettings('第一段文字\n\n[[image:img1]]\n\n第二段文字', {
    imageMarginTop: 0,
    imageMarginBottom: 0,
  }));
  const [p1z, img1z, p2z] = zeroGap.items;
  assert.equal(img1z.y - (p1z.y + p1z.lineHeight), 0);
  assert.equal(p2z.y - (img1z.y + img1z.height), -6);

  const [customGap] = await ctx.buildPages(baseSettings('第一段文字\n\n[[image:img1]]\n\n第二段文字', {
    imageMarginTop: 32,
    imageMarginBottom: 8,
  }));
  const [p1u, img1u, p2u] = customGap.items;
  assert.equal(img1u.y - (p1u.y + p1u.lineHeight), 32);
  assert.equal(p2u.y - (img1u.y + img1u.height), 2);

  // 3. Extra blank lines still expand spacing deliberately by blankLineGap(28)
  const [twoBlanks] = await ctx.buildPages(baseSettings('第一段文字\n\n\n[[image:img1]]\n\n\n第二段文字', {
    imageMarginTop: 20,
    imageMarginBottom: 20,
  }));
  const [p1c, img1c, p2c] = twoBlanks.items;
  assert.equal(img1c.y - (p1c.y + p1c.lineHeight), 20 + 28);
  assert.equal(p2c.y - (img1c.y + img1c.height), (20 - 6) + 28);

  // 4. Image-to-image spacing uses max(top, bottom) without doubling
  const [stack0] = await ctx.buildPages(baseSettings('[[image:img1]]\n[[image:img2]]', {
    imageMarginTop: 12,
    imageMarginBottom: 24,
  }));
  assert.equal(stack0.items[1].y - (stack0.items[0].y + stack0.items[0].height), 24);

  const [stack1] = await ctx.buildPages(baseSettings('[[image:img1]]\n\n[[image:img2]]', {
    imageMarginTop: 12,
    imageMarginBottom: 24,
  }));
  assert.equal(stack1.items[1].y - (stack1.items[0].y + stack1.items[0].height), 24);

  const [stack2] = await ctx.buildPages(baseSettings('[[image:img1]]\n\n\n[[image:img2]]', {
    imageMarginTop: 12,
    imageMarginBottom: 24,
  }));
  assert.equal(stack2.items[1].y - (stack2.items[0].y + stack2.items[0].height), 24 + 28);

  // 5. Pure text paragraph spacing remains untouched
  const [pureText] = await ctx.buildPages(baseSettings('第一段\n\n第二段'));
  assert.equal(pureText.items[1].y - (pureText.items[0].y + pureText.items[0].lineHeight), 10 + 28);

  // 6. Image pair respects user-configured spacing
  const [pairBlock] = await ctx.buildPages(baseSettings('第一段\n\n[[pair:img1,img2|16:9]]\n\n第二段', {
    imageMarginTop: 10,
    imageMarginBottom: 22,
  }));
  const [pp1, pairItem, pp2] = pairBlock.items;
  assert.equal(pairItem.type, 'imagePair');
  assert.equal(pairItem.y - (pp1.y + pp1.lineHeight), 10);
  assert.equal(pp2.y - (pairItem.y + pairItem.height), 16);

  // 7. UI controls & Article CSS custom properties are wired
  assert.match(html, /id="imageMarginTopInput"/);
  assert.match(html, /id="imageMarginBottomInput"/);
  assert.match(html, /id="articleImageMarginTopInput"/);
  assert.match(html, /id="articleImageMarginBottomInput"/);
  assert.match(layoutJs, /reference-image-spacing/);
  assert.match(css, /\.article-preview figure\s*\{[^}]*--article-image-gap-bottom/);
  assert.match(css, /:has\(\+ figure\)\s*\{[^}]*--article-image-gap-top/);

  console.log('OK: editable card and article image top/bottom spacing work across 0/1/2+ blank lines, zero values, pairs, and pure text');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
