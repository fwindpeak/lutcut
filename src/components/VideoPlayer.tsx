import React, { useRef, useEffect, useState, useImperativeHandle, forwardRef } from 'react';
import { LUT3D, SliderValues, VideoMetadata } from '../types';
import { Volume2, VolumeX, RefreshCw, ZoomIn } from 'lucide-react';

interface VideoPlayerProps {
  file: File;
  sliders: SliderValues;
  baseLUT: LUT3D | null;
  trimStart: number;
  trimEnd: number;
  currentTime: number;
  isPlaying: boolean;
  rotation: number;
  stabilization: 'none' | 'standard' | 'aggressive';
  onTimeUpdate: (time: number) => void;
  onDurationChange: (duration: number) => void;
  onVideoLoaded: (metadata: VideoMetadata) => void;
  onPlayStateChange: (isPlaying: boolean) => void;
}

export interface VideoPlayerRef {
  seekTo: (time: number) => void;
}

export default forwardRef<VideoPlayerRef, VideoPlayerProps>(function VideoPlayer(
  {
    file,
    sliders,
    baseLUT,
    trimStart,
    trimEnd,
    currentTime,
    isPlaying,
    rotation,
    stabilization,
    onTimeUpdate,
    onDurationChange,
    onVideoLoaded,
    onPlayStateChange,
  },
  ref
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [isMuted, setIsMuted] = useState(false);
  const [videoMeta, setVideoMeta] = useState<VideoMetadata | null>(null);
  const [fps, setFps] = useState<number>(0);

  // Keep slider values and LUT in a ref to avoid recreating the animation loop on every slider change
  const renderConfigRef = useRef({ sliders, baseLUT });
  renderConfigRef.current = { sliders, baseLUT };

  // Sync seek requests from parent
  useImperativeHandle(ref, () => ({
    seekTo: (time: number) => {
      if (videoRef.current) {
        videoRef.current.currentTime = time;
      }
    },
  }));

  // Create Video URL and load video details
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (videoRef.current) {
      videoRef.current.src = url;
      videoRef.current.load();
    }
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // Handle Video Metadata Loaded
  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;

    const meta: VideoMetadata = {
      name: file.name,
      size: file.size,
      url: video.src,
      duration: video.duration,
      width: video.videoWidth,
      height: video.videoHeight,
    };

    setVideoMeta(meta);
    onDurationChange(video.duration);
    onVideoLoaded(meta);

    // Initial seek to start of trim
    video.currentTime = trimStart;
  };

  // Canvas processing loop
  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    let animId: number;
    let lastTime = performance.now();
    let frameCount = 0;
    let fpsInterval = setInterval(() => {
      setFps(frameCount);
      frameCount = 0;
    }, 1000);

    const processFrame = () => {
      if (!video || !canvas || video.paused || video.ended) return;

      renderCurrentFrame();
      
      // Update parent timeline with current playing time
      onTimeUpdate(video.currentTime);

      // Loop / Stop if playing past the trim end
      if (video.currentTime >= trimEnd) {
        if (isPlaying) {
          video.currentTime = trimStart;
          onTimeUpdate(trimStart);
        } else {
          video.pause();
          onPlayStateChange(false);
        }
      }

      frameCount++;
      animId = requestAnimationFrame(processFrame);
    };

    const renderCurrentFrame = () => {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx || !video || video.readyState < 2) return;

      const videoW = video.videoWidth;
      const videoH = video.videoHeight;
      if (videoW === 0 || videoH === 0) return;

      const is90or270 = rotation === 90 || rotation === 270;
      const displayW = is90or270 ? videoH : videoW;
      const displayH = is90or270 ? videoW : videoH;

      // Dynamically optimize canvas internal resolution for real-time performance
      // Cap max canvas width at 640px to ensure silky-smooth 60fps adjustments
      const maxW = 640;
      const scale = Math.min(1, maxW / displayW);
      const canvasW = Math.round(displayW * scale);
      const canvasH = Math.round(displayH * scale);

      if (canvas.width !== canvasW || canvas.height !== canvasH) {
        canvas.width = canvasW;
        canvas.height = canvasH;
      }

      // Draw original frame to canvas with rotation & stabilization support
      ctx.save();
      if (stabilization !== 'none') {
        const zoomScale = stabilization === 'aggressive' ? 1.15 : 1.08;
        ctx.translate(canvasW / 2, canvasH / 2);
        ctx.scale(zoomScale, zoomScale);
        ctx.translate(-canvasW / 2, -canvasH / 2);
      }
      if (rotation === 90) {
        ctx.translate(canvasW, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(video, 0, 0, canvasH, canvasW);
      } else if (rotation === 180) {
        ctx.translate(canvasW, canvasH);
        ctx.rotate(Math.PI);
        ctx.drawImage(video, 0, 0, canvasW, canvasH);
      } else if (rotation === 270) {
        ctx.translate(0, canvasH);
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(video, 0, 0, canvasH, canvasW);
      } else {
        ctx.drawImage(video, 0, 0, canvasW, canvasH);
      }
      ctx.restore();

      // Read pixel buffer
      const imgData = ctx.getImageData(0, 0, canvasW, canvasH);
      const pixels = imgData.data;
      const len = pixels.length;

      // Fetch parameters from ref
      const { sliders: s, baseLUT: lut } = renderConfigRef.current;
      const hasLUT = !!(lut && lut.data && lut.data.length > 0);
      const lutSize = lut?.size || 0;
      const lutSizeSq = lutSize * lutSize;
      const lutData = lut?.data;

      const exposure = s.exposure;
      const brightness = s.brightness;
      const contrast = s.contrast;
      const saturation = s.saturation;
      const temp = s.temperature;
      const tint = s.tint;
      const vignette = s.vignette;

      const width = canvasW;
      const height = canvasH;
      const centerX = width / 2;
      const centerY = height / 2;
      const maxDist = Math.sqrt(centerX * centerX + centerY * centerY);

      // Tight, ultra-optimized nested loop. No function calls, no objects, all float primitives.
      for (let i = 0; i < len; i += 4) {
        let r = pixels[i] / 255;
        let g = pixels[i + 1] / 255;
        let b = pixels[i + 2] / 255;

        // 1. Light and Exposure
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

        // 2. White Balance (Temperature & Tint)
        if (temp !== 0 || tint !== 0) {
          r += temp * 0.1;
          g += tint * 0.05;
          b -= temp * 0.1;
        }

        // 3. Saturation (luminance formula: BT.709)
        if (saturation !== 1) {
          const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          r = gray + (r - gray) * saturation;
          g = gray + (g - gray) * saturation;
          b = gray + (b - gray) * saturation;
        }

        // Clamp pre-LUT
        if (r < 0) r = 0; else if (r > 1) r = 1;
        if (g < 0) g = 0; else if (g > 1) g = 1;
        if (b < 0) b = 0; else if (b > 1) b = 1;

        // 4. 3D LUT Lookup (Interpolated)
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

          const tx = x - x0;
          const ty = y - y0;
          const tz = z - z0;

          const i000 = (x0 + y0 * lutSize + z0 * lutSizeSq) * 3;
          const i100 = (x1 + y0 * lutSize + z0 * lutSizeSq) * 3;
          const i010 = (x0 + y1 * lutSize + z0 * lutSizeSq) * 3;
          const i110 = (x1 + y1 * lutSize + z0 * lutSizeSq) * 3;
          const i001 = (x0 + y0 * lutSize + z1 * lutSizeSq) * 3;
          const i101 = (x1 + y0 * lutSize + z1 * lutSizeSq) * 3;
          const i011 = (x0 + y1 * lutSize + z1 * lutSizeSq) * 3;
          const i111 = (x1 + y1 * lutSize + z1 * lutSizeSq) * 3;

          // Red Ch
          const r00 = lutData[i000] * (1 - tx) + lutData[i100] * tx;
          const r10 = lutData[i010] * (1 - tx) + lutData[i110] * tx;
          const r01 = lutData[i001] * (1 - tx) + lutData[i101] * tx;
          const r11 = lutData[i011] * (1 - tx) + lutData[i111] * tx;
          const r0 = r00 * (1 - ty) + r10 * ty;
          const r1 = r01 * (1 - ty) + r11 * ty;
          r = r0 * (1 - tz) + r1 * tz;

          // Green Ch
          const g00 = lutData[i000 + 1] * (1 - tx) + lutData[i100 + 1] * tx;
          const g10 = lutData[i010 + 1] * (1 - tx) + lutData[i110 + 1] * tx;
          const g01 = lutData[i001 + 1] * (1 - tx) + lutData[i101 + 1] * tx;
          const g11 = lutData[i011 + 1] * (1 - tx) + lutData[i111 + 1] * tx;
          const g0 = g00 * (1 - ty) + g10 * ty;
          const g1 = g01 * (1 - ty) + g11 * ty;
          g = g0 * (1 - tz) + g1 * tz;

          // Blue Ch
          const b00 = lutData[i000 + 2] * (1 - tx) + lutData[i100 + 2] * tx;
          const b10 = lutData[i010 + 2] * (1 - tx) + lutData[i110 + 2] * tx;
          const b01 = lutData[i001 + 2] * (1 - tx) + lutData[i101 + 2] * tx;
          const b11 = lutData[i011 + 2] * (1 - tx) + lutData[i111 + 2] * tx;
          const b0 = b00 * (1 - ty) + b10 * ty;
          const b1 = b01 * (1 - ty) + b11 * ty;
          b = b0 * (1 - tz) + b1 * tz;
        }

        // 5. Apply vignette (radial darken based on pixel distance from center)
        if (vignette > 0) {
          const pixelIndex = i / 4;
          const px = pixelIndex % width;
          const py = (pixelIndex / width) | 0;

          const dx = px - centerX;
          const dy = py - centerY;
          const dist = Math.sqrt(dx * dx + dy * dy);

          const strength = dist / maxDist;
          // Apply quadratic vignette fall-off
          const vignFactor = 1.0 - strength * strength * vignette * 0.85;
          r *= vignFactor;
          g *= vignFactor;
          b *= vignFactor;
        }

        pixels[i] = (r * 255) | 0;
        pixels[i + 1] = (g * 255) | 0;
        pixels[i + 2] = (b * 255) | 0;
      }

      ctx.putImageData(imgData, 0, 0);
    };

    // Watch for manual rendering signals when video is paused (sliders, seeks, or loaded)
    const onManualTrigger = () => {
      if (video.paused) {
        renderCurrentFrame();
      }
    };

    if (isPlaying) {
      video.play().catch((err) => console.log('Playback error:', err));
      animId = requestAnimationFrame(processFrame);
    } else {
      video.pause();
      renderCurrentFrame();
    }

    // Bind listeners to trigger render when video state changes (e.g., seeking while paused)
    video.addEventListener('seeked', onManualTrigger);
    video.addEventListener('timeupdate', onManualTrigger);

    return () => {
      cancelAnimationFrame(animId);
      clearInterval(fpsInterval);
      video.removeEventListener('seeked', onManualTrigger);
      video.removeEventListener('timeupdate', onManualTrigger);
    };
  }, [isPlaying, trimStart, trimEnd, rotation, stabilization]);

  // Hook up slider, LUT & rotation changes to immediately render frame when video is paused
  useEffect(() => {
    const video = videoRef.current;
    if (video && video.paused) {
      // Trigger canvas render manually since parameters updated
      const canvas = canvasRef.current;
      if (canvas && video.readyState >= 2) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          const videoW = video.videoWidth;
          const videoH = video.videoHeight;
          if (videoW === 0 || videoH === 0) return;

          const is90or270 = rotation === 90 || rotation === 270;
          const displayW = is90or270 ? videoH : videoW;
          const displayH = is90or270 ? videoW : videoH;

          const maxW = 640;
          const scale = Math.min(1, maxW / displayW);
          const canvasW = Math.round(displayW * scale);
          const canvasH = Math.round(displayH * scale);

          if (canvas.width !== canvasW || canvas.height !== canvasH) {
            canvas.width = canvasW;
            canvas.height = canvasH;
          }

          ctx.save();
          if (stabilization !== 'none') {
            const zoomScale = stabilization === 'aggressive' ? 1.15 : 1.08;
            ctx.translate(canvasW / 2, canvasH / 2);
            ctx.scale(zoomScale, zoomScale);
            ctx.translate(-canvasW / 2, -canvasH / 2);
          }
          if (rotation === 90) {
            ctx.translate(canvasW, 0);
            ctx.rotate(Math.PI / 2);
            ctx.drawImage(video, 0, 0, canvasH, canvasW);
          } else if (rotation === 180) {
            ctx.translate(canvasW, canvasH);
            ctx.rotate(Math.PI);
            ctx.drawImage(video, 0, 0, canvasW, canvasH);
          } else if (rotation === 270) {
            ctx.translate(0, canvasH);
            ctx.rotate(-Math.PI / 2);
            ctx.drawImage(video, 0, 0, canvasH, canvasW);
          } else {
            ctx.drawImage(video, 0, 0, canvasW, canvasH);
          }
          ctx.restore();

          const imgData = ctx.getImageData(0, 0, canvasW, canvasH);
          const pixels = imgData.data;
          const len = pixels.length;

          const { sliders: s, baseLUT: lut } = renderConfigRef.current;
          const hasLUT = !!(lut && lut.data && lut.data.length > 0);
          const lutSize = lut?.size || 0;
          const lutSizeSq = lutSize * lutSize;
          const lutData = lut?.data;

          const exposure = s.exposure;
          const brightness = s.brightness;
          const contrast = s.contrast;
          const saturation = s.saturation;
          const temp = s.temperature;
          const tint = s.tint;
          const vignette = s.vignette;

          const width = canvasW;
          const height = canvasH;
          const centerX = width / 2;
          const centerY = height / 2;
          const maxDist = Math.sqrt(centerX * centerX + centerY * centerY);

          for (let i = 0; i < len; i += 4) {
            let r = pixels[i] / 255;
            let g = pixels[i + 1] / 255;
            let b = pixels[i + 2] / 255;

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
            if (temp !== 0 || tint !== 0) {
              r += temp * 0.1;
              g += tint * 0.05;
              b -= temp * 0.1;
            }
            if (saturation !== 1) {
              const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
              r = gray + (r - gray) * saturation;
              g = gray + (g - gray) * saturation;
              b = gray + (b - gray) * saturation;
            }

            if (r < 0) r = 0; else if (r > 1) r = 1;
            if (g < 0) g = 0; else if (g > 1) g = 1;
            if (b < 0) b = 0; else if (b > 1) b = 1;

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

              const tx = x - x0;
              const ty = y - y0;
              const tz = z - z0;

              const i000 = (x0 + y0 * lutSize + z0 * lutSizeSq) * 3;
              const i100 = (x1 + y0 * lutSize + z0 * lutSizeSq) * 3;
              const i010 = (x0 + y1 * lutSize + z0 * lutSizeSq) * 3;
              const i110 = (x1 + y1 * lutSize + z0 * lutSizeSq) * 3;
              const i001 = (x0 + y0 * lutSize + z1 * lutSizeSq) * 3;
              const i101 = (x1 + y0 * lutSize + z1 * lutSizeSq) * 3;
              const i011 = (x0 + y1 * lutSize + z1 * lutSizeSq) * 3;
              const i111 = (x1 + y1 * lutSize + z1 * lutSizeSq) * 3;

              const r00 = lutData[i000] * (1 - tx) + lutData[i100] * tx;
              const r10 = lutData[i010] * (1 - tx) + lutData[i110] * tx;
              const r01 = lutData[i001] * (1 - tx) + lutData[i101] * tx;
              const r11 = lutData[i011] * (1 - tx) + lutData[i111] * tx;
              const r0 = r00 * (1 - ty) + r10 * ty;
              const r1 = r01 * (1 - ty) + r11 * ty;
              r = r0 * (1 - tz) + r1 * tz;

              const g00 = lutData[i000 + 1] * (1 - tx) + lutData[i100 + 1] * tx;
              const g10 = lutData[i010 + 1] * (1 - tx) + lutData[i110 + 1] * tx;
              const g01 = lutData[i001 + 1] * (1 - tx) + lutData[i101 + 1] * tx;
              const g11 = lutData[i011 + 1] * (1 - tx) + lutData[i111 + 1] * tx;
              const g0 = g00 * (1 - ty) + g10 * ty;
              const g1 = g01 * (1 - ty) + g11 * ty;
              g = g0 * (1 - tz) + g1 * tz;

              const b00 = lutData[i000 + 2] * (1 - tx) + lutData[i100 + 2] * tx;
              const b10 = lutData[i010 + 2] * (1 - tx) + lutData[i110 + 2] * tx;
              const b01 = lutData[i001 + 2] * (1 - tx) + lutData[i101 + 2] * tx;
              const b11 = lutData[i011 + 2] * (1 - tx) + lutData[i111 + 2] * tx;
              const b0 = b00 * (1 - ty) + b10 * ty;
              const b1 = b01 * (1 - ty) + b11 * ty;
              b = b0 * (1 - tz) + b1 * tz;
            }

            if (vignette > 0) {
              const pixelIndex = i / 4;
              const px = pixelIndex % width;
              const py = (pixelIndex / width) | 0;
              const dx = px - centerX;
              const dy = py - centerY;
              const dist = Math.sqrt(dx * dx + dy * dy);
              const strength = dist / maxDist;
              const vignFactor = 1.0 - strength * strength * vignette * 0.85;
              r *= vignFactor;
              g *= vignFactor;
              b *= vignFactor;
            }

            pixels[i] = (r * 255) | 0;
            pixels[i + 1] = (g * 255) | 0;
            pixels[i + 2] = (b * 255) | 0;
          }

          ctx.putImageData(imgData, 0, 0);
        }
      }
    }
  }, [sliders, baseLUT, rotation, stabilization]);

  const toggleMute = () => {
    if (videoRef.current) {
      const nextMuted = !videoRef.current.muted;
      videoRef.current.muted = nextMuted;
      setIsMuted(nextMuted);
    }
  };

  return (
    <div ref={containerRef} className="relative bg-zinc-950 border border-zinc-900 rounded-2xl flex flex-col items-center justify-center overflow-hidden aspect-video shadow-inner">
      
      {/* Invisible original HTMLVideoElement */}
      <video
        ref={videoRef}
        crossOrigin="anonymous"
        onLoadedMetadata={handleLoadedMetadata}
        className="hidden"
        playsInline
      />

      {/* Render Canvas (WYSIWYG color grading view) */}
      <canvas
        ref={canvasRef}
        className="w-full h-full max-h-[480px] object-contain relative z-10 select-none bg-black rounded-t-2xl"
      />

      {/* Real-time stats HUD overlay */}
      {videoMeta && (
        <div className="absolute top-4 left-4 z-20 flex gap-2 pointer-events-none select-none">
          <div className="bg-zinc-900/80 backdrop-blur border border-zinc-800 text-[10px] text-zinc-400 font-mono px-2 py-1 rounded-md shadow-md flex items-center gap-1.5">
            <RefreshCw className="w-3 h-3 text-amber-500 animate-spin-slow" />
            <span>GPU Preview: {fps} FPS</span>
          </div>
          <div className="bg-zinc-900/80 backdrop-blur border border-zinc-800 text-[10px] text-zinc-400 font-mono px-2 py-1 rounded-md shadow-md flex items-center gap-1.5">
            <ZoomIn className="w-3 h-3 text-emerald-500" />
            <span>{videoMeta.width} × {videoMeta.height}</span>
          </div>
        </div>
      )}

      {/* Embedded Player controls bar */}
      <div className="absolute bottom-4 right-4 z-20 flex items-center gap-2">
        <button
          onClick={toggleMute}
          className="p-2 bg-zinc-900/80 hover:bg-zinc-800/90 border border-zinc-800 text-zinc-300 hover:text-white rounded-lg backdrop-blur transition-all shadow-md cursor-pointer flex items-center justify-center"
          title={isMuted ? '取消静音' : '静音'}
        >
          {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Empty State / Loading State */}
      {!videoMeta && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 p-8 text-center select-none z-30">
          <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4 text-zinc-600 animate-pulse">
            <RefreshCw className="w-8 h-8" />
          </div>
          <h4 className="text-sm font-semibold text-zinc-300">未加载视频</h4>
          <p className="text-xs text-zinc-500 mt-1 max-w-xs">
            请上传一个 MP4、WebM 或 MOV 格式的视频文件以开始调色和剪辑。
          </p>
        </div>
      )}
    </div>
  );
});
