const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const MP4Box = require("../src/vendor/mp4box.all.min.js");

const browserLiveCode = fs.readFileSync(path.join(__dirname, "../src/live-photo-browser.js"), "utf8");
const sandbox = {
  window: { MP4Box },
  Number,
  Math,
  String,
  Boolean,
  Array,
  Uint8Array,
  DataView,
  TextEncoder,
};
vm.runInNewContext(browserLiveCode, sandbox);
const engine = sandbox.window.WriteThenPublishBrowserLivePhoto;
assert(engine && typeof engine.resolveTrackOrientation === "function", "resolveTrackOrientation must be exported");
assert(typeof engine.drawOrientedSourceToWell === "function", "drawOrientedSourceToWell must be exported");
assert(typeof engine.sourceRect === "function", "sourceRect must be exported");

/**
 * Software 2D affine rasterizer mock for CanvasRenderingContext2D:
 * Verifies exact pixel-coordinate mapping produced by setTransform + drawImage.
 */
function makePixelCanvas(width, height) {
  const pixels = Array.from({ length: height }, () => Array.from({ length: width }, () => "EMPTY"));
  let transform = [1, 0, 0, 1, 0, 0]; // [a, b, c, d, e, f]

  const ctx = {
    imageSmoothingEnabled: true,
    imageSmoothingQuality: "high",
    setTransform(a, b, c, d, e, f) {
      transform = [a, b, c, d, e, f];
    },
    drawImage(source, ...args) {
      let sx = 0;
      let sy = 0;
      let sw = source.width;
      let sh = source.height;
      let dx = 0;
      let dy = 0;
      let dw = source.width;
      let dh = source.height;
      if (args.length === 4) {
        [dx, dy, dw, dh] = args;
      } else if (args.length === 8) {
        [sx, sy, sw, sh, dx, dy, dw, dh] = args;
      } else {
        throw new Error(`Unexpected drawImage arg count: ${args.length}`);
      }
      const [a, b, c, d, e, f] = transform;
      const det = a * d - b * c;
      assert(Math.abs(det) > 1e-8, "Affine transform determinant must be non-zero");

      for (let outY = 0; outY < height; outY += 1) {
        for (let outX = 0; outX < width; outX += 1) {
          const px = outX + 0.5 - e;
          const py = outY + 0.5 - f;
          const localX = (d * px - c * py) / det;
          const localY = (-b * px + a * py) / det;
          const u = (localX - dx) / dw;
          const v = (localY - dy) / dh;
          if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
            const srcX = sx + u * sw;
            const srcY = sy + v * sh;
            pixels[outY][outX] = source.sample(srcX, srcY);
          }
        }
      }
    },
  };
  return {
    ctx,
    cornerColors() {
      return {
        TL: pixels[0][0],
        TR: pixels[0][width - 1],
        BL: pixels[height - 1][0],
        BR: pixels[height - 1][width - 1],
      };
    },
  };
}

// Raw 640x360 unrotated frame: TL=RED, TR=GREEN, BL=YELLOW, BR=BLUE
const raw640x360Frame = {
  width: 640,
  height: 360,
  sample(x, y) {
    const right = x >= 320;
    const bottom = y >= 180;
    if (!right && !bottom) return "RED";
    if (right && !bottom) return "GREEN";
    if (!right && bottom) return "YELLOW";
    return "BLUE";
  },
};

function parseTrackWithMp4Box(filePath) {
  const buf = fs.readFileSync(filePath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  ab.fileStart = 0;
  let resolved = null;
  const file = MP4Box.createFile();
  file.onReady = (info) => {
    resolved = {
      track: info.videoTracks[0],
      movieMatrix: file.moov?.mvhd?.matrix || null,
    };
  };
  file.appendBuffer(ab);
  file.flush();
  assert(resolved && resolved.track, `Failed to parse video track from ${filePath}`);
  return resolved;
}

function ffmpegAutorotatedCorners(filePath) {
  const rawRgb = execFileSync("ffmpeg", [
    "-v", "quiet",
    "-i", filePath,
    "-frames:v", "1",
    "-vf", "scale=4:4:flags=neighbor",
    "-f", "rawvideo",
    "-pix_fmt", "rgb24",
    "-",
  ]);
  function classify(x, y) {
    const idx = (y * 4 + x) * 3;
    const r = rawRgb[idx];
    const g = rawRgb[idx + 1];
    const b = rawRgb[idx + 2];
    if (r > 180 && g < 80 && b < 80) return "RED";
    if (r < 80 && g > 100 && b < 80) return "GREEN";
    if (r > 180 && g > 180 && b < 80) return "YELLOW";
    if (r < 80 && g < 80 && b > 180) return "BLUE";
    return `RGB(${r},${g},${b})`;
  }
  const streamJson = JSON.parse(execFileSync("ffprobe", [
    "-v", "quiet",
    "-print_format", "json",
    "-show_streams",
    filePath,
  ], { encoding: "utf8" })).streams[0];
  return {
    corners: {
      TL: classify(0, 0),
      TR: classify(3, 0),
      BL: classify(0, 3),
      BR: classify(3, 3),
    },
    streamJson,
  };
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wtp-orient-"));
try {
  const rawPath = path.join(tmpDir, "raw.mp4");
  execFileSync("ffmpeg", [
    "-y", "-v", "error",
    "-f", "lavfi",
    "-i", [
      "color=c=white:s=640x360:d=0.5:r=10",
      "drawbox=x=0:y=0:w=320:h=180:c=red:t=fill",
      "drawbox=x=320:y=0:w=320:h=180:c=green:t=fill",
      "drawbox=x=0:y=180:w=320:h=180:c=yellow:t=fill",
      "drawbox=x=320:y=180:w=320:h=180:c=blue:t=fill",
    ].join(","),
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    rawPath,
  ]);

  // Test 0 deg, 90 deg, 180 deg, and 270 deg (iPhone 9:16 portrait MOV!) against FFmpeg ground truth
  for (const rot of ["0", "90", "180", "270"]) {
    const movPath = path.join(tmpDir, `rot_${rot}.mov`);
    execFileSync("ffmpeg", [
      "-y", "-v", "error",
      "-i", rawPath,
      "-c", "copy",
      "-metadata:s:v:0", `rotate=${rot}`,
      movPath,
    ]);

    const { corners: expectedCorners } = ffmpegAutorotatedCorners(movPath);
    const { track, movieMatrix } = parseTrackWithMp4Box(movPath);
    const orient = engine.resolveTrackOrientation(track, movieMatrix, 1);

    if (rot === "90" || rot === "270") {
      assert.strictEqual(orient.displayWidth, 360, `rot=${rot} displayWidth must be 360 (9:16 portrait)`);
      assert.strictEqual(orient.displayHeight, 640, `rot=${rot} displayHeight must be 640 (9:16 portrait)`);
      assert.strictEqual(orient.swapsAxes, true);
    } else {
      assert.strictEqual(orient.displayWidth, 640);
      assert.strictEqual(orient.displayHeight, 360);
      assert.strictEqual(orient.swapsAxes, false);
    }

    const wellW = rot === "90" || rot === "270" ? 18 : 32;
    const wellH = rot === "90" || rot === "270" ? 32 : 18;
    const rect = engine.sourceRect(orient.displayWidth, orient.displayHeight, null, 50, 50, wellW, wellH);
    assert.strictEqual(Math.round(rect.width), orient.displayWidth, `Full 9:16 frame must not be cropped horizontally for rot=${rot}`);
    assert.strictEqual(Math.round(rect.height), orient.displayHeight, `Full 9:16 frame must not be cropped vertically for rot=${rot}`);

    const surface = makePixelCanvas(wellW, wellH);
    engine.drawOrientedSourceToWell(surface.ctx, raw640x360Frame, 640, 360, orient, rect, wellW, wellH);
    assert.deepStrictEqual(
      surface.cornerColors(),
      expectedCorners,
      `Corner orientation mismatch for rotate=${rot}`,
    );

    // For iPhone portrait (rotate=270 => upright TL=YELLOW, TR=RED, BL=BLUE, BR=GREEN):
    // Verify user crop in upright display space (top-right quadrant: x=0.55, y=0.05, w=0.4, h=0.4 -> RED)
    if (rot === "270") {
      const croppedRect = engine.sourceRect(
        orient.displayWidth,
        orient.displayHeight,
        { x: 0.55, y: 0.05, width: 0.4, height: 0.4 },
        50,
        50,
        16,
        16,
      );
      const cropSurface = makePixelCanvas(16, 16);
      engine.drawOrientedSourceToWell(cropSurface.ctx, raw640x360Frame, 640, 360, orient, croppedRect, 16, 16);
      assert.deepStrictEqual(cropSurface.cornerColors(), {
        TL: "RED",
        TR: "RED",
        BL: "RED",
        BR: "RED",
      });

      // Verify double-rotation guard: if a browser VideoDecoder already outputs portrait 360x640, do NOT rotate a second time
      const preOrientedFrame = {
        width: 360,
        height: 640,
        sample(x, y) {
          const right = x >= 180;
          const bottom = y >= 320;
          if (!right && !bottom) return "YELLOW";
          if (right && !bottom) return "RED";
          if (!right && bottom) return "BLUE";
          return "GREEN";
        },
      };
      const guardSurface = makePixelCanvas(wellW, wellH);
      engine.drawOrientedSourceToWell(guardSurface.ctx, preOrientedFrame, 360, 640, orient, rect, wellW, wellH);
      assert.deepStrictEqual(guardSurface.cornerColors(), expectedCorners);
    }
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log("OK: 9:16 smartphone portrait MOV/MP4 rotation (0/90/180/270), display-space crop, and double-rotation guard match FFmpeg/HTML5 <video>");
