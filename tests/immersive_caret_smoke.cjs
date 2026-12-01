const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const writing = fs.readFileSync(path.join(root, 'src/card-writing.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const pointsCode = writing.slice(writing.indexOf('  function linePoints(item){'), writing.indexOf('  function caretInk('));
const segmentsCode = app.slice(app.indexOf('const graphemeSegmenter ='), app.indexOf('function isNoLineStartPunctuation('));
const measure = { font: '', measureText(text) { return { width: [...text].length * (this.font === 'bold' ? 12 : 10) }; } };
const linePoints = vm.runInNewContext(`${segmentsCode}\n${pointsCode}\nlinePoints`, {
  window: { Intl }, Intl, measure,
  glyphWidth(ctx, token) { ctx.font = token.bold ? 'bold' : 'normal'; return ctx.measureText(token.text).width; },
  tokenLetterSpacing() { return 1; },
});
const points = (line, x = 100) => Array.from(linePoints({ line, x, style: {} }), point => ({ ...point }));
const offsets = line => points(line).map(point => point.offset);

assert.deepEqual(offsets([{ text: '1/Stop', sourceStart: 0, sourceEnd: 6 }]), [0, 1, 2, 3, 4, 5, 6], '数字、斜杠和英文之间都能定位光标');
const word = points([{ text: '1/Stop', sourceStart: 0, sourceEnd: 6 }]);
assert.equal(word[2].x, 120, '斜杠后的位置位于单词内部');
const address = 'https://a.b/x_1-2:3';
assert.deepEqual(offsets([{ text: address, sourceStart: 7, sourceEnd: 7 + address.length }]), Array.from({ length: address.length + 1 }, (_, i) => i + 7), '网址、数字和标点按字符定位');
assert.deepEqual(offsets([{ text: 'A👩‍💻e\u0301B', sourceStart: 0, sourceEnd: 9 }]), [0, 1, 6, 8, 9], '不把组合表情、代理对或组合字符拆开');
assert.deepEqual(offsets([{ text: '&', sourceStart: 3, sourceEnd: 8 }]), [3, 8], '实体文本沿用完整原稿范围');
assert.deepEqual(offsets([{ text: '• ', sourceStart: 0, sourceEnd: 3 }]), [0, 3], '生成的列表符号不虚构原稿中的字符位置');
assert.deepEqual(points([{ text: 'AB', sourceStart: 2, sourceEnd: 4, bold: true }, { text: 'C', sourceStart: 6, sourceEnd: 7 }]), [
  { offset: 2, x: 100 }, { offset: 3, x: 112 }, { offset: 4, x: 124 },
  { offset: 6, x: 125 }, { offset: 7, x: 135 },
], '保留样式、标记跳跃和排版间距');
console.log('OK: immersive caret boundaries within words, punctuation, graphemes, styles and source mappings');
