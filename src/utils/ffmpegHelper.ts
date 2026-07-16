import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL, fetchFile } from '@ffmpeg/util';
import { LUT3D, SliderValues } from '../types';
import { generateCombinedLUTText } from './lutParser';

let ffmpegInstance: FFmpeg | null = null;
let activeOnLog: ((msg: string) => void) | undefined;
let activeOnProgress: ((progress: number) => void) | undefined;

export async function getFFmpeg(
  onLog?: (msg: string) => void,
  onProgress?: (progress: number) => void
): Promise<FFmpeg> {
  activeOnLog = onLog;
  activeOnProgress = onProgress;

  if (ffmpegInstance) {
    return ffmpegInstance;
  }

  const ffmpeg = new FFmpeg();

  ffmpeg.on('log', ({ message }) => {
    if (activeOnLog) activeOnLog(message);
  });
  
  ffmpeg.on('progress', ({ progress }) => {
    if (activeOnProgress) activeOnProgress(progress);
  });

  // Use the local self-hosted ffmpeg-core files copied directly into public folder!
  // This is extremely fast, reliable, offline-ready, and never blocked by CDN regions.
  const baseURL = window.location.origin;
  
  await ffmpeg.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
  });

  ffmpegInstance = ffmpeg;
  return ffmpeg;
}

export async function terminateFFmpeg() {
  if (ffmpegInstance) {
    try {
      await ffmpegInstance.terminate();
    } catch (e) {
      console.warn('Error terminating FFmpeg:', e);
    }
    ffmpegInstance = null;
  }
}

export interface ExportOptions {
  videoFile: File;
  trimStart: number;
  trimEnd: number;
  sliders: SliderValues;
  baseLUT: LUT3D | null;
  rotation: number;
  stabilization: 'none' | 'standard' | 'aggressive';
  onLog: (msg: string) => void;
  onProgress: (progress: number) => void;
}

export async function exportGradedVideo(options: ExportOptions): Promise<Blob> {
  const { videoFile, trimStart, trimEnd, sliders, baseLUT, rotation, stabilization, onLog, onProgress } = options;
  
  onLog('正在加载 FFmpeg 核心组件...');
  const ffmpeg = await getFFmpeg(onLog, onProgress);

  const inputName = 'input_' + videoFile.name;
  const lutName = 'grade.cube';
  const outputName = 'graded_output.mp4';

  onLog('正在写入视频 file to 虚拟内存...');
  const videoData = await fetchFile(videoFile);
  await ffmpeg.writeFile(inputName, videoData);

  onLog('正在生成合并的调色 LUT 矩阵 (Pre-baked 3D LUT)...');
  // Bake all slider adjustments (exposure, brightness, contrast, saturation, temperature, tint)
  // directly into the 3D LUT so FFmpeg applies it in a single ultra-fast operation!
  const combinedLUTText = generateCombinedLUTText(baseLUT, sliders, 33);
  await ffmpeg.writeFile(lutName, new TextEncoder().encode(combinedLUTText));

  // Determine duration
  const duration = trimEnd - trimStart;

  // Build the FFmpeg command
  // Fast cutting (-ss and -to), grading filter, and compression options
  const args: string[] = [];

  // Input positioning for fast seeking (before input is much faster!)
  args.push('-ss', trimStart.toFixed(4));
  args.push('-to', trimEnd.toFixed(4));
  args.push('-i', inputName);

  // Apply filters
  // 1. lut3d to apply the pre-baked sliders and Sony LUT.
  // 2. vignette filter if vignette slider is > 0
  // 3. transpose filters for video rotation
  let filterChain = `lut3d=${lutName}`;
  if (sliders.vignette > 0) {
    // Map vignette strength (0 to 1) to angle (smaller angle = stronger vignette, usually 0.1 to 0.7)
    // In FFmpeg vignette filter, 'angle' is the size of the lens opening.
    // Let's use vignette filter with default or custom formula
    const angleValue = (0.7 - sliders.vignette * 0.55).toFixed(4);
    filterChain += `,vignette=angle=${angleValue}`;
  }

  if (rotation === 90) {
    filterChain += `,transpose=1`;
  } else if (rotation === 180) {
    filterChain += `,hflip,vflip`;
  } else if (rotation === 270) {
    filterChain += `,transpose=2`;
  }

  // Apply video stabilization (deshake) filter
  if (stabilization === 'standard') {
    filterChain += `,deshake=edge=mirror:rx=16:ry=16`;
  } else if (stabilization === 'aggressive') {
    filterChain += `,deshake=edge=mirror:rx=32:ry=32`;
  }

  args.push('-vf', filterChain);

  // Video encoding settings - use highly compatible libx264, medium preset,
  // and AAC for audio. This will produce beautiful outputs.
  args.push('-c:v', 'libx264');
  args.push('-preset', 'fast');
  args.push('-crf', '21'); // Beautiful high-quality balance
  args.push('-c:a', 'aac');
  args.push('-b:a', '128k');

  args.push(outputName);

  onLog(`开始执行 FFmpeg 剪辑与调色，视频片段：${trimStart.toFixed(2)}s - ${trimEnd.toFixed(2)}s (共 ${duration.toFixed(2)}s)...`);
  onLog(`执行指令: ffmpeg ${args.join(' ')}`);

  await ffmpeg.exec(args);

  onLog('读取输出结果...');
  const outputData = await ffmpeg.readFile(outputName);
  
  // Cleanup files in FFmpeg memory
  try {
    await ffmpeg.deleteFile(inputName);
    await ffmpeg.deleteFile(lutName);
    await ffmpeg.deleteFile(outputName);
  } catch (e) {
    console.warn('Cleanup warning:', e);
  }

  onLog('导出成功！视频流加载中...');
  return new Blob([outputData], { type: 'video/mp4' });
}
