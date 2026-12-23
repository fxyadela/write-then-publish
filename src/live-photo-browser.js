/**
 * 浏览器端实况生成。
 *
 * 线上版原本要把原视频传到 Supabase、再借一台云端 Mac 跑 ffmpeg + makelive，
 * 光是排队和装环境就 35-40 秒。这里用浏览器自带的 WebCodecs 把同样的活做完：
 * 视频不出设备，实测合成一张 5 秒实况约 0.6 秒。
 *
 * iPhone 判定“这张图和这段视频是一对实况”，只看两个文件里是否写着同一个 UUID：
 *   JPG  —— EXIF MakerNote 里的 Apple 私有结构，tag 0x0011
 *   MOV  —— moov/meta 里的 com.apple.quicktime.content.identifier
 * 这两处都是固定字节结构，不需要 macOS 接口，所以整条链路可以离开 Mac。
 */
(function initializeBrowserLivePhoto() {
  "use strict";

  const OUTPUT_WIDTH = 1080;
  const OUTPUT_HEIGHT = 1440;
  const OUTPUT_FPS = 30;
  const LIVE_DURATIONS = [3, 5, 8];
  const MIN_LIVE_DURATION = 0.5;
  const MAX_LIVE_DURATION = 60;
  const LIVE_SPEEDS = [1, 1.5, 2, 3];
  const WELL_RADIUS = 26;
  // 服务端等价设置是 libx264 CRF 18；1080x1440 30fps 下约 6Mbps 与之体积相当。
  const VIDEO_BITRATE = 6_000_000;
  const CODEC_CANDIDATES = ["avc1.4d0028", "avc1.640028", "avc1.42e01e"];
  // 分批交付样本，够用就停；批次太大等于一次性提取整段，大文件会卡住主线程。
  const VIDEO_BATCH = 120;
  const AUDIO_BATCH = 400;

  function supported() {
    return Boolean(
      typeof window.VideoEncoder === "function" &&
        typeof window.VideoDecoder === "function" &&
        typeof window.OffscreenCanvas === "function" &&
        window.MP4Box &&
        window.Mp4Muxer &&
        window.JSZip,
    );
  }

  /* ---------------------------------------------------------------- 解复用 */

  async function demuxVideo(blob, windowStart = 0, windowEnd = Infinity) {
    const buffer = await blob.arrayBuffer();
    const file = window.MP4Box.createFile();
    const samples = [];
    const audioSamples = [];
    let track = null;
    let audioTrack = null;
    let description = null;
    let audioDescription = null;
    let movieMatrix = null;
    let paspRatio = 1;

    await new Promise((resolve, reject) => {
      let settled = false;
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        try { file.stop(); } catch { /* 已经停了就算了 */ }
      };
      const finish = () => { if (!settled) { settled = true; stop(); resolve(); } };
      const fail = (message) => { if (!settled) { settled = true; stop(); reject(new Error(message)); } };
      // 样本分批到达，批与批之间可能隔很久（大文件尤其明显），
      // 所以既不拿计数也不拿「安静多久」当完成条件，而是看需要的时间窗有没有覆盖到。
      let idleTimer = 0;
      const markIdle = () => {
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(finish, 400);
      };
      const covered = (bucket) => bucket.length
        && bucket[bucket.length - 1].cts / bucket[bucket.length - 1].timescale >= windowEnd;

      file.onError = (error) => fail(`无法解析这段视频：${error}`);
      file.onReady = (info) => {
        track = info.videoTracks?.[0];
        if (!track) {
          fail("这个文件里没有找到画面轨道。");
          return;
        }
        movieMatrix = file.moov?.mvhd?.matrix || null;
        const entries = file.getTrackById(track.id).mdia.minf.stbl.stsd.entries;
        for (const entry of entries) {
          if (entry.pasp && entry.pasp.hSpacing > 0 && entry.pasp.vSpacing > 0) {
            paspRatio = entry.pasp.hSpacing / entry.pasp.vSpacing;
          }
          const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
          if (!box) continue;
          const stream = new window.DataStream(undefined, 0, window.DataStream.BIG_ENDIAN);
          box.write(stream);
          description = new Uint8Array(stream.buffer, 8); // 去掉 box header
        }
        // 实况是带声音的，音轨照原样搬过去（不重新编码，所以没有音质损失）。
        audioTrack = info.audioTracks?.[0] || null;
        if (audioTrack) {
          try {
            const audioEntries = file.getTrackById(audioTrack.id).mdia.minf.stbl.stsd.entries;
            for (const entry of audioEntries) {
              const esds = entry.esds;
              const config = esds?.esd?.descs?.[0]?.descs?.[0]?.data;
              if (config) audioDescription = new Uint8Array(config);
            }
          } catch {
            audioDescription = null;
          }
          file.setExtractionOptions(audioTrack.id, "audio", { nbSamples: AUDIO_BATCH });
        }
        // 小批交付、取够就停：一次性提取整段（nbSamples 给很大）会让 mp4box 把所有样本
        // 复制一遍，106MB / 40 秒的视频实测要 39 秒且全程阻塞主线程，而我们只要其中几秒。
        file.setExtractionOptions(track.id, null, { nbSamples: VIDEO_BATCH });
        file.start();
        markIdle();
      };
      file.onSamples = (_id, user, chunk) => {
        const bucket = user === "audio" ? audioSamples : samples;
        for (const sample of chunk) bucket.push(sample);
        if (covered(samples) && (!audioTrack || covered(audioSamples))) {
          window.clearTimeout(idleTimer);
          finish();
          return;
        }
        markIdle();
      };
      buffer.fileStart = 0;
      file.appendBuffer(buffer);
      file.flush();
      // 兜底：只有在完全没拿到画面时才判失败；大文件解析慢不该被误判成坏文件。
      window.setTimeout(() => (samples.length ? finish() : fail("这段视频的画面无法读取，请换一段视频。")), 90000);
    });

    if (!samples.length) throw new Error("这段视频没有可用的画面帧。");
    return { samples, track, description, movieMatrix, paspRatio, audioSamples, audioTrack, audioDescription };
  }

  /* ------------------------------------------------- 逐帧合成并编码成 MP4 */

  function snapAxis(value) {
    if (Math.abs(value - 1) < 1e-3) return 1;
    if (Math.abs(value + 1) < 1e-3) return -1;
    if (Math.abs(value) < 1e-3) return 0;
    return value;
  }

  function parseIso2x2Matrix(matrix) {
    if (!matrix || matrix.length < 5) return { a: 1, b: 0, c: 0, d: 1 };
    const a = Number(matrix[0]) / 65536;
    const b = Number(matrix[1]) / 65536;
    const c = Number(matrix[3]) / 65536;
    const d = Number(matrix[4]) / 65536;
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c) || !Number.isFinite(d)) {
      return { a: 1, b: 0, c: 0, d: 1 };
    }
    if (Math.abs(a * d - b * c) < 1e-4) {
      return { a: 1, b: 0, c: 0, d: 1 };
    }
    return { a, b, c, d };
  }

  /**
   * 手机竖屏实拍视频（如 iPhone / Android 9:16 MOV、MP4）底层编码帧通常是横置的 1920×1080，
   * 依靠容器里的 tkhd.matrix（或 mvhd.matrix）声明 90°/180°/270° 旋转或前置镜头镜像。
   * HTML5 <video> 预览时会自动应用该矩阵，而 WebCodecs VideoDecoder 解出的是未旋转原始帧；
   * 这里将 ISO 14496-12 行向量矩阵还原为正立显示宽高与单次 Canvas 仿射变换。
   */
  function resolveTrackOrientation(track, movieMatrix = null, paspRatio = 1) {
    const codedW = Math.max(1, Number(track?.video?.width) || 1);
    const codedH = Math.max(1, Number(track?.video?.height) || 1);
    const par = Number.isFinite(paspRatio) && paspRatio > 0 ? paspRatio : 1;
    const rawWidth = Math.max(1, Math.round(codedW * par));
    const rawHeight = codedH;

    const tk = parseIso2x2Matrix(track?.matrix);
    const mv = parseIso2x2Matrix(movieMatrix);
    const A = tk.a * mv.a + tk.b * mv.c;
    const B = tk.a * mv.b + tk.b * mv.d;
    const C = tk.c * mv.a + tk.d * mv.c;
    const D = tk.c * mv.b + tk.d * mv.d;

    const uLen = Math.hypot(A, B);
    const vLen = Math.hypot(C, D);
    const a = uLen > 1e-4 ? snapAxis(A / uLen) : 1;
    const b = uLen > 1e-4 ? snapAxis(B / uLen) : 0;
    const c = vLen > 1e-4 ? snapAxis(C / vLen) : 0;
    const d = vLen > 1e-4 ? snapAxis(D / vLen) : 1;

    const displayWidth = Math.max(1, Math.round(Math.abs(a) * rawWidth + Math.abs(c) * rawHeight));
    const displayHeight = Math.max(1, Math.round(Math.abs(b) * rawWidth + Math.abs(d) * rawHeight));
    const e = -Math.min(0, a * rawWidth, c * rawHeight, a * rawWidth + c * rawHeight);
    const f = -Math.min(0, b * rawWidth, d * rawHeight, b * rawHeight + d * rawHeight);
    const swapsAxes = Math.abs(b) > Math.abs(a);
    const isIdentity = a === 1 && b === 0 && c === 0 && d === 1;

    return {
      codedWidth: codedW,
      codedHeight: codedH,
      rawWidth,
      rawHeight,
      displayWidth,
      displayHeight,
      a,
      b,
      c,
      d,
      e,
      f,
      swapsAxes,
      isIdentity,
    };
  }

  function drawOrientedSourceToWell(ctx, source, sourceW, sourceH, orientation, rect, wellW, wellH) {
    const alreadyOriented = Boolean(
      orientation.swapsAxes &&
      orientation.rawWidth !== orientation.rawHeight &&
      sourceW > 0 &&
      sourceH > 0 &&
      Math.sign(sourceW - sourceH) === Math.sign(orientation.displayWidth - orientation.displayHeight),
    );
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (orientation.isIdentity || alreadyOriented) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, wellW, wellH);
      return;
    }
    const sx = wellW / rect.width;
    const sy = wellH / rect.height;
    ctx.setTransform(
      sx * orientation.a,
      sy * orientation.b,
      sx * orientation.c,
      sy * orientation.d,
      sx * (orientation.e - rect.x),
      sy * (orientation.f - rect.y),
    );
    ctx.drawImage(source, 0, 0, orientation.rawWidth, orientation.rawHeight);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** 复刻服务端的取景逻辑：有裁剪框就按裁剪框，否则按 focus 百分比做 cover。 */
  function sourceRect(videoWidth, videoHeight, crop, focusX, focusY, targetWidth, targetHeight) {
    if (crop) {
      return {
        x: videoWidth * crop.x,
        y: videoHeight * crop.y,
        width: videoWidth * crop.width,
        height: videoHeight * crop.height,
      };
    }
    const scale = Math.max(targetWidth / videoWidth, targetHeight / videoHeight);
    const width = targetWidth / scale;
    const height = targetHeight / scale;
    return {
      x: (videoWidth - width) * (focusX / 100),
      y: (videoHeight - height) * (focusY / 100),
      width,
      height,
    };
  }

  function clampNumber(value, min, max) {
    const num = Number(value);
    if (!Number.isFinite(num)) return min;
    return Math.min(max, Math.max(min, num));
  }

  function fitBadgeText(ctx, text, maxWidth) {
    const raw = String(text || "").trim();
    if (!raw) return "";
    if (ctx.measureText(raw).width <= maxWidth) return raw;
    let low = 0;
    let high = raw.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (ctx.measureText(`${raw.slice(0, mid)}…`).width <= maxWidth) low = mid;
      else high = mid - 1;
    }
    return low > 0 ? `${raw.slice(0, low)}…` : "";
  }

  function drawCornerBadge(ctx, well, label, options = {}) {
    const raw = String(label || "").trim();
    if (!raw || !well || well.width < 36 || well.height < 28) return;
    const prominent = Boolean(options.prominent);
    const inset = clampInt(Math.round(Math.min(well.width, well.height) * (prominent ? 0.035 : 0.045)), 6, 16);
    const fontSize = prominent
      ? clampInt(Math.round(well.width * 0.032), 18, 26)
      : clampInt(Math.round(well.width * 0.066), 14, 23);
    const padX = Math.round(fontSize * 0.58);
    const badgeHeight = Math.round(fontSize * 1.62);
    const maxBadgeWidth = Math.max(24, well.width - inset * 2);
    ctx.save();
    ctx.font = `700 ${fontSize}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif`;
    const fitted = fitBadgeText(ctx, raw, Math.max(12, maxBadgeWidth - padX * 2));
    if (!fitted) {
      ctx.restore();
      return;
    }
    const textWidth = ctx.measureText(fitted).width;
    const badgeWidth = Math.min(maxBadgeWidth, Math.ceil(textWidth + padX * 2));
    const bx = well.x + inset;
    const by = well.y + inset;
    const radius = Math.min(badgeHeight / 2, 10);
    ctx.beginPath();
    ctx.roundRect(bx, by, badgeWidth, badgeHeight, radius);
    ctx.fillStyle = prominent ? "rgba(15, 23, 42, 0.84)" : "rgba(15, 23, 42, 0.72)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.26)";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(fitted, bx + padX, by + badgeHeight / 2 + 0.5);
    ctx.restore();
  }

  function resolveCellTiming(cell, durationSeconds, globalSpeed) {
    const start = Math.max(0, Number(cell.start) || 0);
    const hasExplicitEnd = Number.isFinite(Number(cell.end)) && Number(cell.end) > start + 0.05;
    const nominalSpan = durationSeconds * globalSpeed;
    const rawEnd = hasExplicitEnd ? Number(cell.end) : start + nominalSpan;
    const clipSpan = Math.max(0.05, rawEnd - start);
    // 如果用户把片段终点拉得比「成片时长 × 倍速」更长，自动把整段起落平滑压缩进成片时长；
    // 如果片段比成片短（或某模型生成的视频较短），按设定倍速播放并在片段终点自然定格。
    const effectiveSpeed = hasExplicitEnd && clipSpan > nominalSpan + 0.05
      ? clipSpan / durationSeconds
      : globalSpeed;
    return {
      start,
      end: rawEnd,
      hasExplicitEnd,
      clipSpan,
      effectiveSpeed,
    };
  }

  function targetSourceTimeForCell(timing, outputSeconds, maxAvailableSeconds) {
    const upper = Number.isFinite(maxAvailableSeconds) && maxAvailableSeconds > 0
      ? Math.min(timing.end, Math.max(timing.start, maxAvailableSeconds - 0.001))
      : timing.end;
    return Math.min(upper, timing.start + outputSeconds * timing.effectiveSpeed);
  }

  /** WebM 等非 MP4 容器的兜底抽帧器：用离屏 <video> 逐帧取景并缩放至单格尺寸。 */
  async function createVideoElementCellSampler(cell, timing) {
    const url = URL.createObjectURL(cell.videoBlob);
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.style.cssText = "position:fixed;left:-9999px;width:2px;height:2px;opacity:0;pointer-events:none";
    document.body.appendChild(video);
    try {
      await Promise.race([
        new Promise((resolve, reject) => {
          video.onloadeddata = resolve;
          video.onerror = () => reject(new Error("无法加载这段视频画面。"));
        }),
        new Promise((_, reject) => window.setTimeout(() => reject(new Error("视频画面读取超时。")), 15000)),
      ]);
    } catch (error) {
      video.removeAttribute("src");
      video.remove();
      URL.revokeObjectURL(url);
      throw error;
    }

    const available = Number(video.duration) || 0;
    const vw = Number(video.videoWidth) || 1;
    const vh = Number(video.videoHeight) || 1;
    const wellW = Math.max(2, Math.round(cell.well.width));
    const wellH = Math.max(2, Math.round(cell.well.height));
    const rect = sourceRect(vw, vh, cell.crop, cell.focusX ?? 50, cell.focusY ?? 50, wellW, wellH);
    const cellCanvas = new OffscreenCanvas(wellW, wellH);
    const cellCtx = cellCanvas.getContext("2d", { alpha: false });
    cellCtx.imageSmoothingEnabled = true;
    cellCtx.imageSmoothingQuality = "high";
    let lastSeekTime = -1;

    async function seekTo(seconds) {
      const clamped = clampNumber(seconds, 0, Math.max(0, available - 0.01));
      if (lastSeekTime >= 0 && Math.abs(clamped - lastSeekTime) < 0.45 / OUTPUT_FPS) {
        return cellCanvas;
      }
      lastSeekTime = clamped;
      if (Math.abs(video.currentTime - clamped) >= 0.012) {
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            video.removeEventListener("seeked", finish);
            resolve();
          };
          video.addEventListener("seeked", finish, { once: true });
          video.currentTime = clamped;
          window.setTimeout(finish, 900);
        });
      }
      cellCtx.drawImage(video, rect.x, rect.y, rect.width, rect.height, 0, 0, wellW, wellH);
      return cellCanvas;
    }

    return {
      available,
      audio: null,
      async frameAt(outputSeconds) {
        const target = targetSourceTimeForCell(timing, outputSeconds, available);
        return seekTo(target);
      },
      close() {
        video.pause();
        video.removeAttribute("src");
        video.remove();
        URL.revokeObjectURL(url);
      },
    };
  }

  /**
   * 按需背压解码单格视频：每次把硬件 VideoFrame 立即裁切进单格尺寸的 ImageBitmap 并立刻 close，
   * 内存里每格最多只留几帧小位图，4 路 4K 视频并行合成也不会占满硬件解码器帧池。
   */
  async function createWebCodecsCellSampler(cell, timing, enforceFullSpan) {
    let demuxed = null;
    try {
      demuxed = await demuxVideo(cell.videoBlob, timing.start, timing.end + 2 / OUTPUT_FPS);
    } catch (error) {
      // MP4Box 只解 ISO-BMFF（MP4 / MOV）；WebM 等格式自动回退到 <video> 抽帧合成。
      if (/webm/i.test(cell.videoBlob?.type || "") || !cell.videoBlob?.type) {
        return createVideoElementCellSampler(cell, timing);
      }
      try {
        return await createVideoElementCellSampler(cell, timing);
      } catch {
        throw error;
      }
    }

    const { samples, track, description, movieMatrix, paspRatio, audioSamples, audioTrack, audioDescription } = demuxed;
    const available = track.duration / track.timescale;
    if (enforceFullSpan && timing.start + timing.clipSpan > available + 0.35) {
      throw new Error(
        `${timing.effectiveSpeed === 1 ? "" : `${Number(timing.effectiveSpeed.toFixed(2))}× 倍速的 `}实况需要 ${timing.clipSpan.toFixed(1)} 秒素材，但视频从当前起点只剩 ${Math.max(0, available - timing.start).toFixed(2)} 秒。`,
      );
    }

    const orientation = resolveTrackOrientation(track, movieMatrix, paspRatio);
    const expectedW = Number(cell.videoWidth) || 0;
    const expectedH = Number(cell.videoHeight) || 0;
    const seiAxisMismatch =
      orientation.isIdentity &&
      orientation.displayWidth !== orientation.displayHeight &&
      expectedW > 0 &&
      expectedH > 0 &&
      expectedW !== expectedH &&
      Math.sign(orientation.displayWidth - orientation.displayHeight) !== Math.sign(expectedW - expectedH);
    if (seiAxisMismatch && typeof document !== "undefined") {
      try {
        const videoSampler = await createVideoElementCellSampler(cell, timing);
        videoSampler.audio = {
          audioSamples,
          audioTrack,
          audioDescription,
          startSeconds: timing.start,
          endSeconds: timing.end,
          effectiveSpeed: timing.effectiveSpeed,
        };
        return videoSampler;
      } catch {
        // 若离屏 <video> 抽帧不可用，则继续走下方 WebCodecs 并按解码帧宽高自适应。
      }
    }

    const wellW = Math.max(2, Math.round(cell.well.width));
    const wellH = Math.max(2, Math.round(cell.well.height));
    const rect = sourceRect(
      orientation.displayWidth,
      orientation.displayHeight,
      cell.crop,
      cell.focusX ?? 50,
      cell.focusY ?? 50,
      wellW,
      wellH,
    );
    const scratchCanvas = new OffscreenCanvas(wellW, wellH);
    const scratchCtx = scratchCanvas.getContext("2d", { alpha: false });

    const readyQueue = [];
    let preStartEntry = null;
    let decoderError = null;
    let feedFinished = false;
    let closed = false;
    let wakeConsumer = null;
    let wakeFeeder = null;

    const notifyConsumer = () => {
      if (wakeConsumer) {
        const resolve = wakeConsumer;
        wakeConsumer = null;
        resolve();
      }
    };
    const notifyFeeder = () => {
      if (wakeFeeder) {
        const resolve = wakeFeeder;
        wakeFeeder = null;
        resolve();
      }
    };

    const renderFrameBitmap = (frame) => {
      const fw = Number(frame.displayWidth || frame.codedWidth || orientation.rawWidth);
      const fh = Number(frame.displayHeight || frame.codedHeight || orientation.rawHeight);
      const activeRect = (
        orientation.isIdentity &&
        fw > 0 &&
        fh > 0 &&
        orientation.displayWidth !== orientation.displayHeight &&
        Math.sign(fw - fh) !== Math.sign(orientation.displayWidth - orientation.displayHeight)
      )
        ? sourceRect(fw, fh, cell.crop, cell.focusX ?? 50, cell.focusY ?? 50, wellW, wellH)
        : rect;
      drawOrientedSourceToWell(scratchCtx, frame, fw, fh, orientation, activeRect, wellW, wellH);
      return scratchCanvas.transferToImageBitmap();
    };

    const decoder = new window.VideoDecoder({
      output: (frame) => {
        try {
          if (closed) return;
          const ts = frame.timestamp / 1_000_000;
          if (ts + 1e-4 < timing.start) {
            preStartEntry?.bitmap?.close?.();
            preStartEntry = { ts, bitmap: renderFrameBitmap(frame) };
            return;
          }
          if (preStartEntry) {
            // 若第一帧时间戳晚于 start，保留紧邻 start 前那一帧打底，避免首帧空白。
            if (!readyQueue.length && ts > timing.start + 1e-4) {
              readyQueue.push(preStartEntry);
            } else {
              preStartEntry.bitmap?.close?.();
            }
            preStartEntry = null;
          }
          readyQueue.push({ ts, bitmap: renderFrameBitmap(frame) });
          notifyConsumer();
        } finally {
          frame.close();
        }
      },
      error: (error) => {
        decoderError = error;
        feedFinished = true;
        notifyConsumer();
        notifyFeeder();
      },
    });

    decoder.configure({
      codec: track.codec,
      codedWidth: track.video.width,
      codedHeight: track.video.height,
      ...(description ? { description } : {}),
    });

    let firstIndex = 0;
    for (let index = 0; index < samples.length; index += 1) {
      const seconds = samples[index].cts / samples[index].timescale;
      if (seconds > timing.start) break;
      if (samples[index].is_sync) firstIndex = index;
    }
    const maxEndSeconds = Math.min(available + 0.1, timing.end) + 2 / OUTPUT_FPS;

    const feederPromise = (async () => {
      try {
        for (let index = firstIndex; index < samples.length; index += 1) {
          if (closed || decoderError) break;
          const sample = samples[index];
          if (sample.cts / sample.timescale > maxEndSeconds) break;
          while (!closed && !decoderError && (readyQueue.length >= 6 || decoder.decodeQueueSize >= 8)) {
            await new Promise((resolve) => { wakeFeeder = resolve; });
          }
          if (closed || decoderError) break;
          decoder.decode(new EncodedVideoChunk({
            type: sample.is_sync ? "key" : "delta",
            timestamp: Math.round((sample.cts * 1_000_000) / sample.timescale),
            duration: Math.round((sample.duration * 1_000_000) / sample.timescale),
            data: sample.data,
          }));
        }
        if (!closed && !decoderError && decoder.state === "configured") {
          await decoder.flush();
        }
      } catch (error) {
        if (!closed) decoderError = error;
      } finally {
        if (!readyQueue.length && preStartEntry) {
          readyQueue.push(preStartEntry);
          preStartEntry = null;
        } else if (preStartEntry) {
          preStartEntry.bitmap?.close?.();
          preStartEntry = null;
        }
        feedFinished = true;
        notifyConsumer();
      }
    })();

    let currentEntry = null;

    return {
      available,
      audio: {
        audioSamples,
        audioTrack,
        audioDescription,
        startSeconds: timing.start,
        endSeconds: timing.end,
        effectiveSpeed: timing.effectiveSpeed,
      },
      async frameAt(outputSeconds) {
        const target = targetSourceTimeForCell(timing, outputSeconds, available);
        while (true) {
          if (decoderError) throw new Error("这段视频的画面无法解码，请换一段视频。");
          if (readyQueue.length) {
            if (!currentEntry) {
              currentEntry = readyQueue.shift();
              notifyFeeder();
              continue;
            }
            if (readyQueue[0].ts <= target + 1e-4) {
              currentEntry.bitmap?.close?.();
              currentEntry = readyQueue.shift();
              notifyFeeder();
              continue;
            }
            return currentEntry.bitmap;
          }
          if (feedFinished) {
            if (currentEntry) return currentEntry.bitmap;
            throw new Error("所选片段没有取到画面，请调整起止时间后重试。");
          }
          await new Promise((resolve) => { wakeConsumer = resolve; });
        }
      },
      async close() {
        closed = true;
        notifyFeeder();
        notifyConsumer();
        await feederPromise.catch(() => undefined);
        try {
          if (decoder.state !== "closed") decoder.close();
        } catch { /* ignore */ }
        currentEntry?.bitmap?.close?.();
        currentEntry = null;
        preStartEntry?.bitmap?.close?.();
        preStartEntry = null;
        while (readyQueue.length) {
          readyQueue.shift()?.bitmap?.close?.();
        }
      },
    };
  }

  async function pickCodec() {
    for (const codec of CODEC_CANDIDATES) {
      try {
        const support = await window.VideoEncoder.isConfigSupported({
          codec,
          width: OUTPUT_WIDTH,
          height: OUTPUT_HEIGHT,
          bitrate: VIDEO_BITRATE,
          framerate: OUTPUT_FPS,
        });
        if (support.supported) return codec;
      } catch {
        // 换下一个候选。
      }
    }
    throw new Error("当前浏览器不支持在本地生成实况视频。");
  }

  async function composeMultiCellLiveVideo(options) {
    const {
      cells,
      samplers,
      pageBitmap,
      durationSeconds,
      speed = 1,
      coverOffsetSeconds,
      keepSound,
      gridTopLeftLabel = "",
      gridBounds = null,
      onProgress,
    } = options;
    const codec = await pickCodec();
    const wantFrames = Math.max(1, Math.round(durationSeconds * OUTPUT_FPS));
    const coverFrameIndex = clampInt(Math.round(coverOffsetSeconds * OUTPUT_FPS), 0, wantFrames - 1);
    let coverBlobPromise = null;

    const canvas = new OffscreenCanvas(OUTPUT_WIDTH, OUTPUT_HEIGHT);
    const context = canvas.getContext("2d", { alpha: false });
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    const primaryAudio = samplers[0]?.audio || null;
    const canCopyAudio = Boolean(
      keepSound &&
      speed === 1 &&
      primaryAudio &&
      Math.abs((primaryAudio.effectiveSpeed || 1) - 1) < 0.02 &&
      primaryAudio.audioTrack &&
      primaryAudio.audioSamples?.length &&
      primaryAudio.audioDescription &&
      /mp4a/i.test(String(primaryAudio.audioTrack.codec || "")),
    );

    const muxer = new window.Mp4Muxer.Muxer({
      target: new window.Mp4Muxer.ArrayBufferTarget(),
      video: { codec: "avc", width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, frameRate: OUTPUT_FPS },
      ...(canCopyAudio ? {
        audio: {
          codec: "aac",
          numberOfChannels: primaryAudio.audioTrack.audio?.channel_count || 2,
          sampleRate: primaryAudio.audioTrack.audio?.sample_rate || 44100,
        },
      } : {}),
      fastStart: false,
    });

    let encoderError = null;
    const encoder = new window.VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (error) => { encoderError = error; },
    });
    encoder.configure({
      codec,
      width: OUTPUT_WIDTH,
      height: OUTPUT_HEIGHT,
      bitrate: VIDEO_BITRATE,
      framerate: OUTPUT_FPS,
      latencyMode: "quality",
    });

    let kept = 0;
    for (let frameIndex = 0; frameIndex < wantFrames; frameIndex += 1) {
      if (encoderError) break;
      const outputSeconds = frameIndex / OUTPUT_FPS;
      const bitmaps = await Promise.all(samplers.map((sampler) => sampler.frameAt(outputSeconds)));

      context.drawImage(pageBitmap, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
      for (let cellIndex = 0; cellIndex < cells.length; cellIndex += 1) {
        const cell = cells[cellIndex];
        const well = cell.well;
        const bitmap = bitmaps[cellIndex];
        const radius = Number.isFinite(Number(well.radius)) ? Number(well.radius) : WELL_RADIUS;
        context.save();
        context.beginPath();
        context.roundRect(well.x, well.y, well.width, well.height, Math.max(0, radius));
        context.clip();
        context.drawImage(bitmap, 0, 0, well.width, well.height, well.x, well.y, well.width, well.height);
        if (cell.topLeftLabel) {
          drawCornerBadge(context, well, cell.topLeftLabel);
        }
        context.restore();
      }
      if (gridTopLeftLabel && gridBounds) {
        drawCornerBadge(context, gridBounds, gridTopLeftLabel, { prominent: true });
      }

      if (frameIndex === coverFrameIndex) {
        coverBlobPromise = canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 });
      }
      while (encoder.encodeQueueSize > 10 && !encoderError) {
        await new Promise((resolve) => window.setTimeout(resolve, 4));
      }
      const composed = new VideoFrame(canvas, {
        timestamp: Math.round((frameIndex * 1_000_000) / OUTPUT_FPS),
        duration: Math.round(1_000_000 / OUTPUT_FPS),
      });
      encoder.encode(composed, { keyFrame: frameIndex % OUTPUT_FPS === 0 });
      composed.close();
      kept += 1;
      if (kept % 12 === 0) onProgress?.(kept / wantFrames);
    }

    if (!kept) throw new Error("所选片段没有取到画面，请调整开始时间后重试。");
    await encoder.flush();
    encoder.close();
    if (encoderError) throw new Error("实况视频编码失败，请重试。");

    if (canCopyAudio) {
      const audioStart = primaryAudio.startSeconds;
      const audioEnd = Math.min(primaryAudio.endSeconds, audioStart + durationSeconds);
      const keptAudio = primaryAudio.audioSamples.filter((sample) => {
        const seconds = sample.cts / sample.timescale;
        return seconds >= audioStart && seconds < audioEnd;
      });
      if (keptAudio.length) {
        const baseSeconds = keptAudio[0].cts / keptAudio[0].timescale;
        keptAudio.forEach((sample, index) => {
          const chunk = new EncodedAudioChunk({
            type: "key",
            timestamp: Math.round(((sample.cts / sample.timescale) - baseSeconds) * 1_000_000),
            duration: Math.round((sample.duration / sample.timescale) * 1_000_000),
            data: sample.data,
          });
          muxer.addAudioChunk(
            chunk,
            index === 0 ? { decoderConfig: { description: primaryAudio.audioDescription } } : undefined,
          );
        });
      }
    }

    muxer.finalize();
    onProgress?.(1);
    if (!coverBlobPromise) coverBlobPromise = canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 });
    return { buffer: muxer.target.buffer, frames: kept, coverBlob: await coverBlobPromise };
  }

  function clampInt(value, min, max) {
    return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  }

  /* ------------------------------------------- 往 MOV 里写 content identifier */

  function boxHeader(type, payloadLength) {
    const header = new Uint8Array(8);
    new DataView(header.buffer).setUint32(0, payloadLength + 8);
    for (let index = 0; index < 4; index += 1) header[4 + index] = type.charCodeAt(index);
    return header;
  }

  function concatBytes(parts) {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) { out.set(part, offset); offset += part.length; }
    return out;
  }

  const ascii = (text) => new TextEncoder().encode(text);

  /** moov/meta 里的 keys + ilst，Apple 就是从这里读实况身份码的。 */
  function buildMetaBox(contentId) {
    const key = "com.apple.quicktime.content.identifier";
    const keyBytes = ascii(key);

    const hdlrPayload = concatBytes([
      new Uint8Array(4),            // version + flags
      new Uint8Array(4),            // predefined
      ascii("mdta"),                // handler type
      new Uint8Array(12),           // reserved
      new Uint8Array(1),            // 空名字
    ]);
    const hdlr = concatBytes([boxHeader("hdlr", hdlrPayload.length), hdlrPayload]);

    const keyEntry = concatBytes([
      (() => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, keyBytes.length + 8); return b; })(),
      ascii("mdta"),
      keyBytes,
    ]);
    const keysPayload = concatBytes([
      new Uint8Array(4),            // version + flags
      (() => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, 1); return b; })(),
      keyEntry,
    ]);
    const keys = concatBytes([boxHeader("keys", keysPayload.length), keysPayload]);

    const valueBytes = ascii(contentId);
    const dataPayload = concatBytes([
      (() => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, 1); return b; })(), // type = UTF-8
      new Uint8Array(4),            // locale
      valueBytes,
    ]);
    const dataBox = concatBytes([boxHeader("data", dataPayload.length), dataPayload]);
    const item = concatBytes([
      (() => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, dataBox.length + 8); return b; })(),
      (() => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, 1); return b; })(), // 对应 keys 第 1 项
      dataBox,
    ]);
    const ilst = concatBytes([boxHeader("ilst", item.length), item]);

    // 注意：QuickTime 的 meta 不是 fullbox，开头不能有 version/flags。
    // 按 ISO 规范多写这 4 个字节，ffprobe 仍读得出来，但 AVFoundation 会直接读不到，
    // 实况就退化成一张普通图加一段视频。
    const metaPayload = concatBytes([hdlr, keys, ilst]);
    return concatBytes([boxHeader("meta", metaPayload.length), metaPayload]);
  }

  function injectContentIdentifier(buffer, contentId) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(bytes.buffer);
    const meta = buildMetaBox(contentId);

    let offset = 0;
    while (offset + 8 <= bytes.length) {
      const size = view.getUint32(offset);
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
      if (size < 8) break;
      if (type === "moov") {
        const end = offset + size;
        const patched = concatBytes([bytes.subarray(0, end), meta, bytes.subarray(end)]);
        new DataView(patched.buffer).setUint32(offset, size + meta.length);
        return patched;
      }
      offset += size;
    }
    throw new Error("生成的实况视频结构异常，请重试。");
  }

  /* ------------------------------------------- 往 JPG 里写 Apple MakerNote */

  /**
   * Apple MakerNote 是一段固定的小结构：
   *   "Apple iOS\0" + 版本 + "MM" + 一条 IFD(tag 0x0011 = ContentIdentifier)
   * 值放在 MakerNote 起点 +32 处。总共约 50 字节，与 macOS 接口无关。
   */
  function buildAppleMakerNote(contentId) {
    const value = concatBytes([ascii(contentId), new Uint8Array(1)]);
    const head = new Uint8Array(32);
    const view = new DataView(head.buffer);
    head.set(ascii("Apple iOS\0"), 0);
    view.setUint16(10, 1);          // 版本
    head.set(ascii("MM"), 12);      // 大端
    view.setUint16(14, 1);          // IFD 条目数
    view.setUint16(16, 0x0011);     // tag: ContentIdentifier
    view.setUint16(18, 2);          // type: ASCII
    view.setUint32(20, value.length);
    view.setUint32(24, 32);         // 值相对 MakerNote 起点的偏移
    view.setUint32(28, 0);          // 没有下一个 IFD
    return concatBytes([head, value]);
  }

  function buildExifApp1(makerNote) {
    const tiff = concatBytes([ascii("MM"), new Uint8Array([0, 0x2a]), (() => {
      const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, 8); return b;
    })()]);

    const ifd0 = new Uint8Array(2 + 12 + 4);
    const ifd0View = new DataView(ifd0.buffer);
    ifd0View.setUint16(0, 1);
    ifd0View.setUint16(2, 0x8769);  // ExifIFDPointer
    ifd0View.setUint16(4, 4);       // LONG
    ifd0View.setUint32(6, 1);
    ifd0View.setUint32(10, 26);     // ExifIFD 位置 = 8 + ifd0 长度
    ifd0View.setUint32(14, 0);

    const exifIfd = new Uint8Array(2 + 12 + 4);
    const exifView = new DataView(exifIfd.buffer);
    exifView.setUint16(0, 1);
    exifView.setUint16(2, 0x927c);  // MakerNote
    exifView.setUint16(4, 7);       // UNDEFINED
    exifView.setUint32(6, makerNote.length);
    exifView.setUint32(10, 26 + exifIfd.length);
    exifView.setUint32(14, 0);

    const body = concatBytes([tiff, ifd0, exifIfd, makerNote]);
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint16(0, 0xffe1);
    new DataView(header.buffer).setUint16(2, body.length + 2 + 6);
    return concatBytes([header, ascii("Exif\0\0"), body]);
  }

  function insertExif(jpegBytes, app1) {
    if (jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) throw new Error("封面帧不是有效的 JPEG。");
    const view = new DataView(jpegBytes.buffer, jpegBytes.byteOffset, jpegBytes.byteLength);
    let offset = 2;
    while (offset + 4 <= jpegBytes.length) {
      const marker = view.getUint16(offset);
      if (marker !== 0xffe0 && marker !== 0xffe1) break;   // 跳过既有 APP0/APP1
      offset += 2 + view.getUint16(offset + 2);
    }
    return concatBytes([jpegBytes.subarray(0, offset), app1, jpegBytes.subarray(offset)]);
  }

  /* ------------------------------------------------------------------ 入口 */

  /**
   * @returns {Promise<{blob: Blob, archiveName: string, assetId: string, stem: string}>}
   */
  async function renderLivePhoto(options) {
    const {
      videoBlob,
      pageCanvas,
      well,
      cells: rawCells = null,
      durationSeconds: requestedDuration = 5,
      speed: requestedSpeed = 1,
      start = 0,
      end = null,
      coverOffset = 0.2,
      focusX = 50,
      focusY = 50,
      crop = null,
      videoWidth = 0,
      videoHeight = 0,
      topLeftLabel = "",
      gridTopLeftLabel = "",
      gridBounds = null,
      sound = true,
      title = "live-photo",
      onProgress = null,
    } = options;

    if (!supported()) throw new Error("当前浏览器不支持在本地生成实况，请改用本机服务生成。");
    const parsedDuration = Number(requestedDuration);
    const durationSeconds = Number.isFinite(parsedDuration) && parsedDuration >= 0.4
      ? clampNumber(parsedDuration, MIN_LIVE_DURATION, MAX_LIVE_DURATION)
      : 5;
    const speed = LIVE_SPEEDS.includes(Number(requestedSpeed)) ? Number(requestedSpeed) : 1;
    const durLabel = String(Number(durationSeconds.toFixed(1))).replace(".", "_");
    const suffix = `${durLabel}S${speed === 1 ? "" : `_${String(speed).replace(".", "_")}X`}`;

    const isMultiCell = Array.isArray(rawCells) && rawCells.length > 0;
    const cells = isMultiCell
      ? rawCells
      : [{
          videoBlob,
          well,
          start,
          end,
          crop,
          focusX,
          focusY,
          videoWidth,
          videoHeight,
          topLeftLabel,
        }];

    if (!cells.length || cells.some((item) => !item?.videoBlob || !item?.well)) {
      throw new Error("实况视频素材不完整，请重新检查已上传的视频。");
    }

    onProgress?.({
      stage: "demux",
      progress: 6,
      detail: cells.length > 1 ? `正在读取 ${cells.length} 段拼图视频画面…` : "正在读取视频画面…",
    });

    const enforceLegacySingleSpan = !isMultiCell && !(Number.isFinite(Number(end)) && Number(end) > Number(start) + 0.05);
    const samplers = [];
    let pageBitmap = null;
    let composed;
    try {
      for (const cell of cells) {
        const timing = resolveCellTiming(cell, durationSeconds, speed);
        const sampler = await createWebCodecsCellSampler(cell, timing, enforceLegacySingleSpan);
        samplers.push(sampler);
      }

      onProgress?.({
        stage: "compose",
        progress: 16,
        detail: cells.length > 1 ? "正在合成四宫格卡片与实况画面…" : "正在合成卡片与实况画面…",
      });
      pageBitmap = await createImageBitmap(pageCanvas);
      composed = await composeMultiCellLiveVideo({
        cells,
        samplers,
        pageBitmap,
        durationSeconds,
        speed,
        coverOffsetSeconds: coverOffset,
        keepSound: sound,
        gridTopLeftLabel,
        gridBounds,
        onProgress: (ratio) => onProgress?.({
          stage: "compose",
          progress: 16 + Math.round(ratio * 58),
          detail: cells.length > 1 ? "正在合成四宫格卡片与实况画面…" : "正在合成卡片与实况画面…",
        }),
      });
    } finally {
      pageBitmap?.close?.();
      await Promise.all(samplers.map((sampler) => Promise.resolve(sampler.close?.()).catch(() => undefined)));
    }

    onProgress?.({ stage: "package", progress: 80, detail: "正在写入实况标记…" });
    const assetId = (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`).toUpperCase();
    const movieBytes = injectContentIdentifier(composed.buffer, assetId);

    const coverBytes = new Uint8Array(await composed.coverBlob.arrayBuffer());
    const photoBytes = insertExif(coverBytes, buildExifApp1(buildAppleMakerNote(assetId)));

    onProgress?.({ stage: "package", progress: 92, detail: "正在打包 .pvt…" });
    const stem = `${safeStem(title)}_${suffix}_LIVE`;
    // 批量导出要把多页拼进同一个 ZIP，所以把散件也一并交出去，避免再拆一次压缩包。
    const parts = [
      { path: `${stem}.pvt/${stem}.MOV`, bytes: movieBytes },
      { path: `${stem}.pvt/${stem}.JPG`, bytes: photoBytes },
      { path: `${stem}.pvt/metadata.plist`, bytes: ascii(PLIST) },
    ];
    const zip = new window.JSZip();
    for (const part of parts) zip.file(part.path, part.bytes);
    // 媒体本身已经压缩过，STORE 省掉一次无谓的再压缩。
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });

    onProgress?.({ stage: "complete", progress: 100, detail: "实况发布包已完成。" });
    return { blob, archiveName: `${stem}.zip`, assetId, stem, parts, frames: composed.frames };
  }

  function safeStem(value) {
    const cleaned = String(value || "")
      .replace(/[^\w㐀-鿿-]+/gu, "-")
      .replace(/-+/g, "-")
      .replace(/^[-_]+|[-_]+$/g, "");
    return cleaned.slice(0, 36) || "live-photo";
  }

  const PLIST = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
    + '<plist version="1.0">\n<dict>\n\t<key>PFVideoComplementMetadataVersionKey</key>\n\t<string>1</string>\n</dict>\n</plist>\n';

  /* ------------------------------------------------------------ 直接分享 */

  /**
   * iOS 是靠 JPG 和 MOV 里同一个身份码把两个文件认成一张实况的，
   * 所以分享时要把这两个散件一起交出去；.pvt 是 macOS 的目录包，浏览器造不出来，
   * 而且 AirDrop 到 iPhone 也不会被识别。
   */
  function liveFilesFromParts(parts, stem) {
    const pick = (suffix, type) => {
      const part = parts.find((item) => item.path.endsWith(suffix));
      return part ? new File([part.bytes], `${stem}${suffix}`, { type }) : null;
    };
    return [pick(".JPG", "image/jpeg"), pick(".MOV", "video/quicktime")].filter(Boolean);
  }

  function canShareLive(parts, stem) {
    if (typeof navigator.canShare !== "function" || typeof navigator.share !== "function") return false;
    try {
      return navigator.canShare({ files: liveFilesFromParts(parts, stem) });
    } catch {
      return false;
    }
  }

  /** 打开系统分享面板；在 macOS / iOS 上里面就有「隔空投送」。 */
  async function shareLive(parts, stem, title = "实况照片") {
    const files = liveFilesFromParts(parts, stem);
    if (!files.length) throw new Error("实况文件已经失效，请重新生成。");
    if (typeof navigator.share !== "function") {
      throw new Error("当前浏览器不支持直接分享，请改用下载。");
    }
    try {
      await navigator.share({ files, title });
      return true;
    } catch (error) {
      if (error?.name === "AbortError") return false;   // 用户自己取消了
      throw new Error("系统分享面板没有打开，请改用下载。");
    }
  }

  window.WriteThenPublishBrowserLivePhoto = {
    supported, renderLivePhoto, canShareLive, shareLive, drawCornerBadge,
    resolveTrackOrientation, drawOrientedSourceToWell, sourceRect,
    OUTPUT_WIDTH, OUTPUT_HEIGHT,
  };
})();
