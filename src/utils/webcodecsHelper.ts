import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { LUT3D, SliderValues } from '../types';

export interface WebCodecsExportOptions {
  videoFile: File;
  trimStart: number;
  trimEnd: number;
  sliders: SliderValues;
  baseLUT: LUT3D | null;
  rotation: number;
  stabilization: 'none' | 'standard' | 'aggressive';
  codec: 'h264' | 'h265' | 'av1';
  fps: number;
  resolution: 'original' | '1080p' | '720p' | '480p';
  bitrateMbps: number;
  onLog: (msg: string) => void;
  onProgress: (progress: number) => boolean | void;
}

// Check codec support helper
export async function checkCodecSupport(codec: 'h264' | 'h265' | 'av1', width = 1280, height = 720): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  
  const codecStrings = {
    h264: 'avc1.64002a', // High Profile, Level 4.2
    h265: 'hvc1.1.6.L120.90', // Main Profile, Level 4.0, Main Tier
    av1: 'av01.0.05M.08', // Main Profile, Level 3.0, Main Tier, 8-bit
  };

  try {
    const support = await VideoEncoder.isConfigSupported({
      codec: codecStrings[codec],
      width,
      height,
      bitrate: 5_000_000,
      framerate: 30,
      hardwareAcceleration: 'prefer-hardware',
    });
    return !!support.supported;
  } catch (e) {
    return false;
  }
}

export function isWebCodecsSupported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

export async function exportGradedVideoWebCodecs(options: WebCodecsExportOptions): Promise<Blob> {
  const {
    videoFile,
    trimStart,
    trimEnd,
    sliders,
    baseLUT,
    rotation,
    stabilization,
    codec,
    fps,
    resolution,
    bitrateMbps,
    onLog,
    onProgress,
  } = options;

  onLog('初始化 WebCodecs 导出配置...');

  // 1. Create a video element to extract frames
  const video = document.createElement('video');
  video.src = URL.createObjectURL(videoFile);
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('视频加载失败'));
  });

  const origW = video.videoWidth;
  const origH = video.videoHeight;
  onLog(`原始分辨率: ${origW}x${origH}`);

  // Calculate rotated canvas dimensions
  const isRotated = rotation === 90 || rotation === 270;
  
  // Calculate base display size based on chosen resolution option
  let targetW = origW;
  let targetH = origH;

  if (resolution === '1080p') {
    const scale = Math.min(1920 / origW, 1080 / origH);
    targetW = Math.round(origW * scale);
    targetH = Math.round(origH * scale);
  } else if (resolution === '720p') {
    const scale = Math.min(1280 / origW, 720 / origH);
    targetW = Math.round(origW * scale);
    targetH = Math.round(origH * scale);
  } else if (resolution === '480p') {
    const scale = Math.min(854 / origW, 480 / origH);
    targetW = Math.round(origW * scale);
    targetH = Math.round(origH * scale);
  }

  // Final dimensions for the encoder (if rotated, swap width and height)
  const encoderW = isRotated ? targetH : targetW;
  const encoderH = isRotated ? targetW : targetH;

  // Make sure dimensions are even numbers (requirement for many video hardware encoders)
  const finalEncoderW = encoderW % 2 === 0 ? encoderW : encoderW - 1;
  const finalEncoderH = encoderH % 2 === 0 ? encoderH : encoderH - 1;

  onLog(`目标导出分辨率: ${finalEncoderW}x${finalEncoderH}`);

  // 2. Negotiate the best supported profile configuration with automatic safe fallbacks
  let chosenCodec = '';
  const pixels = finalEncoderW * finalEncoderH;

  if (codec === 'h264') {
    // Determine the minimum required Level based on total resolution pixel count (macroblocks limits)
    let minLevelHex = 0x2a; // default to 4.2
    if (pixels > 8294400) {
      minLevelHex = 0x3e; // Level 6.2 for > 4K
    } else if (pixels > 2073600) {
      minLevelHex = 0x33; // Level 5.1/5.2 for 4K
    } else if (pixels > 921600) {
      minLevelHex = 0x28; // Level 4.0/4.1/4.2 for 1080p
    } else {
      minLevelHex = 0x1f; // Level 3.1 for 720p
    }

    const h264AllProfiles = [
      { profile: 'avc1.64003e', level: 0x3e }, // High Profile, Level 6.2 (8K support)
      { profile: 'avc1.640034', level: 0x34 }, // High Profile, Level 5.2 (4K @ 60fps)
      { profile: 'avc1.640033', level: 0x33 }, // High Profile, Level 5.1 (4K @ 30fps)
      { profile: 'avc1.64002a', level: 0x2a }, // High Profile, Level 4.2 (1080p @ 60fps)
      { profile: 'avc1.640028', level: 0x28 }, // High Profile, Level 4.0 (1080p @ 30fps)
      { profile: 'avc1.4d0034', level: 0x34 }, // Main Profile, Level 5.2
      { profile: 'avc1.4d002a', level: 0x2a }, // Main Profile, Level 4.2
      { profile: 'avc1.4d0028', level: 0x28 }, // Main Profile, Level 4.0
      { profile: 'avc1.42e01f', level: 0x1f }, // Baseline Profile, Level 3.1
    ];

    // Filter candidate profiles to ensure their declared level is sufficient for the target frame size
    const candidates = h264AllProfiles.filter(p => p.level >= minLevelHex);
    const finalCandidates = candidates.length > 0 ? candidates : h264AllProfiles;

    for (const item of finalCandidates) {
      try {
        const support = await VideoEncoder.isConfigSupported({
          codec: item.profile,
          width: finalEncoderW,
          height: finalEncoderH,
          bitrate: bitrateMbps * 1_000_000,
          framerate: fps,
          hardwareAcceleration: 'prefer-hardware',
        });
        if (support.supported) {
          chosenCodec = item.profile;
          onLog(`[WebCodecs] 已匹配到支持的 H.264 编码配置文件: ${item.profile}`);
          break;
        }
      } catch (e) {
        // Continue to next profile
      }
    }
    if (!chosenCodec) {
      chosenCodec = pixels > 2073600 ? 'avc1.640034' : 'avc1.64002a';
    }
  } else if (codec === 'h265') {
    const h265Profiles = [
      'hvc1.1.6.L153.90', // Main Profile, Level 5.1 (Supports 4K)
      'hvc1.1.6.L150.90', // Main Profile, Level 5.0 (Supports 4K)
      'hvc1.1.6.L123.90', // Main Profile, Level 4.1 (Supports 2K)
      'hvc1.1.6.L120.90', // Main Profile, Level 4.0
      'hev1.1.6.L153.90',
      'hev1.1.6.L150.90',
      'hev1.1.6.L120.90',
    ];
    for (const profile of h265Profiles) {
      try {
        const support = await VideoEncoder.isConfigSupported({
          codec: profile,
          width: finalEncoderW,
          height: finalEncoderH,
          bitrate: bitrateMbps * 1_000_000,
          framerate: fps,
          hardwareAcceleration: 'prefer-hardware',
        });
        if (support.supported) {
          chosenCodec = profile;
          onLog(`[WebCodecs] 已匹配到支持的 H.265 编码配置文件: ${profile}`);
          break;
        }
      } catch (e) {}
    }
    if (!chosenCodec) {
      chosenCodec = pixels > 2073600 ? 'hvc1.1.6.L153.90' : 'hvc1.1.6.L120.90';
    }
  } else if (codec === 'av1') {
    const av1Profiles = [
      'av01.0.13M.08', // Main Profile, Level 5.1, 8-bit (4K @ 60fps)
      'av01.0.12M.08', // Main Profile, Level 5.0, 8-bit (4K @ 30fps)
      'av01.0.08M.08', // Main Profile, Level 4.0, 8-bit (2K @ 30fps)
      'av01.0.05M.08', // Main Profile, Level 3.0, 8-bit (1080p)
    ];
    for (const profile of av1Profiles) {
      try {
        const support = await VideoEncoder.isConfigSupported({
          codec: profile,
          width: finalEncoderW,
          height: finalEncoderH,
          bitrate: bitrateMbps * 1_000_000,
          framerate: fps,
          hardwareAcceleration: 'prefer-hardware',
        });
        if (support.supported) {
          chosenCodec = profile;
          onLog(`[WebCodecs] 已匹配到支持的 AV1 编码配置文件: ${profile}`);
          break;
        }
      } catch (e) {}
    }
    if (!chosenCodec) {
      chosenCodec = pixels > 2073600 ? 'av01.0.12M.08' : 'av01.0.05M.08';
    }
  }

  onLog(`正在配置编码器: ${codec.toUpperCase()} (${chosenCodec})`);

  // Create an offline Canvas for drawing and processing
  const canvas = document.createElement('canvas');
  canvas.width = finalEncoderW;
  canvas.height = finalEncoderH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('无法创建 2D Canvas 上下文');
  }

  // 3. Initialize MP4 Muxer
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: codec === 'h264' ? 'avc' : codec === 'h265' ? 'hevc' : 'av1',
      width: finalEncoderW,
      height: finalEncoderH,
    },
    fastStart: 'in-memory',
  });

  // 4. Initialize VideoEncoder
  let encodedChunksCount = 0;
  let activeEncoderError: any = null;

  const encoderInstance = new VideoEncoder({
    output: (chunk, metadata) => {
      muxer.addVideoChunk(chunk, metadata);
      encodedChunksCount++;
    },
    error: (err) => {
      console.error('[WebCodecs] VideoEncoder asynchronous error:', err);
      activeEncoderError = err;
    },
  });

  try {
    encoderInstance.configure({
      codec: chosenCodec,
      width: finalEncoderW,
      height: finalEncoderH,
      bitrate: bitrateMbps * 1_000_000,
      framerate: fps,
      hardwareAcceleration: 'prefer-hardware',
    });
  } catch (configErr) {
    console.error('[WebCodecs] Configuration error synchronously:', configErr);
    throw new Error(`编码器配置失败 (浏览器或显卡可能不支持 ${codec.toUpperCase()} 格式): ${(configErr as Error).message}`);
  }

  // Prepare color grading parameters
  const hasLUT = !!(baseLUT && baseLUT.data && baseLUT.data.length > 0);
  const lutSize = baseLUT?.size || 0;
  const lutData = baseLUT?.data;

  const exposure = sliders.exposure;
  const brightness = sliders.brightness;
  const contrast = sliders.contrast;
  const saturation = sliders.saturation;
  const temp = sliders.temperature;
  const tint = sliders.tint;

  const width = finalEncoderW;
  const height = finalEncoderH;
  const centerX = width / 2;
  const centerY = height / 2;

  // 5. Walk frame-by-frame and encode
  const duration = trimEnd - trimStart;
  const frameInterval = 1 / fps;
  const totalFrames = Math.max(1, Math.floor(duration * fps));

  onLog(`导出段长度: ${duration.toFixed(2)}s, 帧率: ${fps}fps, 总帧数: ${totalFrames} 帧`);
  onLog('开始提取视频帧并进行色彩分级渲染...');

  let frameCount = 0;
  
  // Seek function helper
  const seekTo = (time: number): Promise<void> => {
    return new Promise((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = time;
    });
  };

  for (let f = 0; f < totalFrames; f++) {
    // 1. Check for manual cancel request
    if (onProgress(-1) === false) {
      onLog('❌ 导出流程已被用户手动取消终止。');
      try {
        encoderInstance.close();
      } catch (closeErr) {}
      throw new Error('EXPORT_CANCELLED');
    }

    // 2. Check for codec asynchronous errors
    if (activeEncoderError) {
      throw new Error(`编码器发生内部错误 (硬件驱动报错/暂不支持): ${activeEncoderError.message || activeEncoderError}`);
    }

    const time = trimStart + f * frameInterval;
    if (time > trimEnd) break;

    await seekTo(time);

    // Draw video frame with optional rotation, stabilization and sizing
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, finalEncoderW, finalEncoderH);

    if (stabilization !== 'none') {
      const zoomScale = stabilization === 'aggressive' ? 1.15 : 1.08;
      ctx.translate(finalEncoderW / 2, finalEncoderH / 2);
      ctx.scale(zoomScale, zoomScale);
      ctx.translate(-finalEncoderW / 2, -finalEncoderH / 2);
    }

    if (rotation === 90) {
      ctx.translate(finalEncoderW, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(video, 0, 0, finalEncoderH, finalEncoderW);
    } else if (rotation === 180) {
      ctx.translate(finalEncoderW, finalEncoderH);
      ctx.rotate(Math.PI);
      ctx.drawImage(video, 0, 0, finalEncoderW, finalEncoderH);
    } else if (rotation === 270) {
      ctx.translate(0, finalEncoderH);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(video, 0, 0, finalEncoderH, finalEncoderW);
    } else {
      ctx.drawImage(video, 0, 0, finalEncoderW, finalEncoderH);
    }
    ctx.restore();

    // Read pixel buffer to apply adjustments
    const imgData = ctx.getImageData(0, 0, finalEncoderW, finalEncoderH);
    const pixels = imgData.data;
    const len = pixels.length;

    // Direct color grading loop
    for (let i = 0; i < len; i += 4) {
      let r = pixels[i] / 255;
      let g = pixels[i + 1] / 255;
      let b = pixels[i + 2] / 255;

      // 1. Exposure and Brightness
      if (exposure !== 0) {
        const expFactor = Math.pow(2, exposure);
        r *= expFactor; g *= expFactor; b *= expFactor;
      }
      if (brightness !== 0) {
        r += brightness; g += brightness; b += brightness;
      }
      if (contrast !== 1) {
        r = (r - 0.5) * contrast + 0.5;
        g = (g - 0.5) * contrast + 0.5;
        b = (b - 0.5) * contrast + 0.5;
      }

      // 2. White Balance
      if (temp !== 0 || tint !== 0) {
        r += temp * 0.1;
        g += tint * 0.05;
        b -= temp * 0.1;
      }

      // 3. Saturation
      if (saturation !== 1) {
        const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = gray + (r - gray) * saturation;
        g = gray + (g - gray) * saturation;
        b = gray + (b - gray) * saturation;
      }

      // Clamp
      if (r < 0) r = 0; else if (r > 1) r = 1;
      if (g < 0) g = 0; else if (g > 1) g = 1;
      if (b < 0) b = 0; else if (b > 1) b = 1;

      // 4. LUT Interpolation
      if (hasLUT && lutData) {
        const x = r * (lutSize - 1);
        const y = g * (lutSize - 1);
        const z = b * (lutSize - 1);

        const x0 = x | 0;
        const x1 = x0 + 1 < lutSize ? x0 + 1 : lutSize - 1;
        const y0 = y | 0;
        const y1 = y0 + 1 < lutSize ? y0 + 1 : lutSize - 1;
        const z0 = z | 0;
        const z1 = z0 + 1 < lutSize ? z0 + 1 : lutSize - 1;

        const dx = x - x0;
        const dy = y - y0;
        const dz = z - z0;

        // Trilinear Interpolation
        const idx = (xVal: number, yVal: number, zVal: number) => {
          return (xVal + yVal * lutSize + zVal * lutSize * lutSize) * 3;
        };

        const c000_r = lutData[idx(x0, y0, z0)];
        const c000_g = lutData[idx(x0, y0, z0) + 1];
        const c000_b = lutData[idx(x0, y0, z0) + 2];

        const c100_r = lutData[idx(x1, y0, z0)];
        const c100_g = lutData[idx(x1, y0, z0) + 1];
        const c100_b = lutData[idx(x1, y0, z0) + 2];

        const c010_r = lutData[idx(x0, y1, z0)];
        const c010_g = lutData[idx(x0, y1, z0) + 1];
        const c010_b = lutData[idx(x0, y1, z0) + 2];

        const c110_r = lutData[idx(x1, y1, z0)];
        const c110_g = lutData[idx(x1, y1, z0) + 1];
        const c110_b = lutData[idx(x1, y1, z0) + 2];

        const c001_r = lutData[idx(x0, y0, z1)];
        const c001_g = lutData[idx(x0, y0, z1) + 1];
        const c001_b = lutData[idx(x0, y0, z1) + 2];

        const c101_r = lutData[idx(x1, y0, z1)];
        const c101_g = lutData[idx(x1, y0, z1) + 1];
        const c101_b = lutData[idx(x1, y0, z1) + 2];

        const c011_r = lutData[idx(x0, y1, z1)];
        const c011_g = lutData[idx(x0, y1, z1) + 1];
        const c011_b = lutData[idx(x0, y1, z1) + 2];

        const c111_r = lutData[idx(x1, y1, z1)];
        const c111_g = lutData[idx(x1, y1, z1) + 1];
        const c111_b = lutData[idx(x1, y1, z1) + 2];

        // Interpolate along X
        const c00_r = c000_r * (1 - dx) + c100_r * dx;
        const c00_g = c000_g * (1 - dx) + c100_g * dx;
        const c00_b = c000_b * (1 - dx) + c100_b * dx;

        const c10_r = c010_r * (1 - dx) + c110_r * dx;
        const c10_g = c010_g * (1 - dx) + c110_g * dx;
        const c10_b = c010_b * (1 - dx) + c110_b * dx;

        const c01_r = c001_r * (1 - dx) + c101_r * dx;
        const c01_g = c001_g * (1 - dx) + c101_g * dx;
        const c01_b = c001_b * (1 - dx) + c101_b * dx;

        const c11_r = c011_r * (1 - dx) + c111_r * dx;
        const c11_g = c011_g * (1 - dx) + c111_g * dx;
        const c11_b = c011_b * (1 - dx) + c111_b * dx;

        // Interpolate along Y
        const c0_r = c00_r * (1 - dy) + c10_r * dy;
        const c0_g = c00_g * (1 - dy) + c10_g * dy;
        const c0_b = c00_b * (1 - dy) + c10_b * dy;

        const c1_r = c01_r * (1 - dy) + c11_r * dy;
        const c1_g = c01_g * (1 - dy) + c11_g * dy;
        const c1_b = c01_b * (1 - dy) + c11_b * dy;

        // Interpolate along Z
        r = c0_r * (1 - dz) + c1_r * dz;
        g = c0_g * (1 - dz) + c1_g * dz;
        b = c0_b * (1 - dz) + c1_b * dz;
      }

      // Re-apply to buffer
      pixels[i] = (r * 255) | 0;
      pixels[i + 1] = (g * 255) | 0;
      pixels[i + 2] = (b * 255) | 0;
    }

    ctx.putImageData(imgData, 0, 0);

    // Create VideoFrame and encode
    // Timestamp in microseconds
    const timestampUs = Math.round((time - trimStart) * 1_000_000);
    const frame = new VideoFrame(canvas, { timestamp: timestampUs });
    
    // Check for any codec asynchronous errors or closed state before encoding
    if (activeEncoderError) {
      frame.close();
      throw new Error(`编码器发生内部错误 (硬件驱动报错或暂不支持): ${activeEncoderError.message || activeEncoderError}`);
    }
    if (encoderInstance.state === 'closed') {
      frame.close();
      throw new Error(`编码器已被关闭，可能由于编码配置不受硬件支持。`);
    }

    encoderInstance.encode(frame, { keyFrame: f % 30 === 0 });
    frame.close(); // Clean up GPU memory immediately!

    frameCount++;
    if (frameCount % 5 === 0 || frameCount === totalFrames) {
      const progress = frameCount / totalFrames;
      const keepGoing = onProgress(progress);
      if (keepGoing === false) {
        onLog('❌ 导出流程已被用户手动取消终止。');
        try {
          encoderInstance.close();
        } catch (closeErr) {}
        throw new Error('EXPORT_CANCELLED');
      }
      onLog(`已处理并渲染: ${frameCount} / ${totalFrames} 帧 (${Math.round(progress * 100)}%)`);
    }
  }

  onLog('视频帧处理完毕，正在刷新编码器并等待缓冲块写入...');
  await encoderInstance.flush();
  encoderInstance.close();

  onLog('正在打包合并 MP4 封装...');
  muxer.finalize();

  const { buffer } = muxer.target as ArrayBufferTarget;
  onLog(`导出成功！文件大小: ${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB`);

  // Release object URLs
  URL.revokeObjectURL(video.src);

  return new Blob([buffer], { type: 'video/mp4' });
}
