import React, { useState, useRef } from 'react';
import { 
  Sliders, 
  Layers, 
  Upload, 
  Download, 
  Play, 
  Check, 
  Film, 
  FileVideo, 
  HelpCircle, 
  Flame, 
  Sparkles, 
  FileCode, 
  Video, 
  CheckCircle, 
  ChevronRight, 
  X,
  RefreshCw,
  Settings
} from 'lucide-react';
import { LUT3D, SliderValues, VideoMetadata, PresetLUT } from './types';
import ColorSliders from './components/ColorSliders';
import Timeline from './components/Timeline';
import VideoPlayer, { VideoPlayerRef } from './components/VideoPlayer';
import { getPresetLUTData, parseCubeLUT } from './utils/lutParser';
import { exportGradedVideo, terminateFFmpeg } from './utils/ffmpegHelper';
import { isWebCodecsSupported, exportGradedVideoWebCodecs } from './utils/webcodecsHelper';

const presetList: PresetLUT[] = [
  {
    id: 'none',
    name: '原图无色偏 / Standard',
    description: '不套用任何色彩查找表，保持拍摄素材原始画幅与色彩。',
    category: 'Sony S-Log',
  },
  {
    id: 'sony-slog3',
    name: 'SLog3SGamut3.CineToLC-709TypeA.cube',
    description: '官方索尼还原 3D LUT (Type A)。基于经典的类阿莱 Alexa 电影级色彩科学，具备柔和的高光滚降 (Roll-off) 与油润质感的健康肤色。',
    category: 'Sony S-Log',
  },
  {
    id: 'sony-slog2',
    name: 'Sony S-Log2 To Rec.709',
    description: '适用于早期 Alpha 系列 S-Log2 视频格式还原，色彩扎实，动态范围宽广。',
    category: 'Sony S-Log',
  },
  {
    id: 'sony-scinetone',
    name: 'Sony S-Cinetone Film',
    description: '复刻索尼标志性直出电影色彩，高光柔和，肤色通透饱满，极具东方美学。',
    category: 'Sony S-Log',
  },
  {
    id: 'teal-orange',
    name: 'Hollywood Teal & Orange',
    description: '好莱坞工业经典冷暖调色。阴影偏深邃青蓝，高光偏明亮暖橙，立体感爆棚。',
    category: 'Creative',
  },
  {
    id: 'warm-vintage',
    name: 'Warm Nostalgia Vintage',
    description: '复古胶片颗粒感，温润微黄的暖调影调。暗部细节有轻微胶片乳剂褪色效果。',
    category: 'Creative',
  },
  {
    id: 'matrix-green',
    name: 'Cyberpunk Matrix Green',
    description: '赛博朋克黑客帝国深绿。将阴影与中间调渲染出偏诡谲的荧光绿质感。',
    category: 'Creative',
  },
];

const initialSliders: SliderValues = {
  exposure: 0,
  brightness: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
  vignette: 0,
};

export default function App() {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoMeta, setVideoMeta] = useState<VideoMetadata | null>(null);
  const [duration, setDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [trimStart, setTrimStart] = useState<number>(0);
  const [trimEnd, setTrimEnd] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Active tab in Sidebar ('luts' | 'sliders' | 'export')
  const [activeTab, setActiveTab] = useState<'luts' | 'sliders' | 'export'>('luts');

  // WebCodecs Settings State
  const [exportEngine, setExportEngine] = useState<'webcodecs' | 'ffmpeg'>(
    isWebCodecsSupported() ? 'webcodecs' : 'ffmpeg'
  );
  const [exportCodec, setExportCodec] = useState<'h264' | 'h265' | 'av1'>('h264');
  const [exportFps, setExportFps] = useState<number>(30);
  const [exportResolution, setExportResolution] = useState<'original' | '1080p' | '720p' | '480p'>('original');
  const [exportBitrate, setExportBitrate] = useState<number>(5);

  // Video rotation angle (0, 90, 180, 270)
  const [rotation, setRotation] = useState<number>(0);

  // Video stabilization ('none', 'standard', 'aggressive')
  const [stabilization, setStabilization] = useState<'none' | 'standard' | 'aggressive'>('none');

  // Sliders State
  const [sliders, setSliders] = useState<SliderValues>(initialSliders);

  // LUT State
  const [selectedPresetId, setSelectedPresetId] = useState<string>('none');
  const [customLUT, setCustomLUT] = useState<LUT3D | null>(null);
  const [lutCache, setLutCache] = useState<Record<string, LUT3D>>({});
  const [isLoadingPreset, setIsLoadingPreset] = useState<boolean>(false);

  // Exporting States
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportLogs, setExportLogs] = useState<string[]>([]);
  const [exportedUrl, setExportedUrl] = useState<string | null>(null);

  const playerRef = useRef<VideoPlayerRef>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lutInputRef = useRef<HTMLInputElement>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const isCancelledRef = useRef<boolean>(false);

  // Get active LUT (caching procedural generation to prevent interface stutter)
  const getActiveLUT = (): LUT3D | null => {
    if (selectedPresetId === 'custom') {
      return customLUT;
    }
    if (selectedPresetId === 'none') {
      return null;
    }
    if (lutCache[selectedPresetId]) {
      return lutCache[selectedPresetId];
    }
    if (selectedPresetId === 'sony-slog3') {
      return null; // Return null (un-graded / preview standard) while loading
    }
    // Generate and cache
    const generated = getPresetLUTData(selectedPresetId);
    if (generated) {
      setLutCache((prev) => ({ ...prev, [selectedPresetId]: generated }));
      return generated;
    }
    return null;
  };

  const activeLUT = getActiveLUT();

  // Async load official S-Log3 LUT cube file when selected
  React.useEffect(() => {
    if (selectedPresetId === 'sony-slog3' && !lutCache['sony-slog3']) {
      setIsLoadingPreset(true);
      fetch('/SLog3SGamut3.CineToLC-709TypeA.cube')
        .then((res) => {
          if (!res.ok) throw new Error('无法读取 SLog3 配置文件');
          return res.text();
        })
        .then((text) => {
          const parsed = parseCubeLUT(text, 'SLog3SGamut3.CineToLC-709TypeA.cube');
          if (parsed.size > 0 && parsed.data.length > 0) {
            setLutCache((prev) => ({ ...prev, 'sony-slog3': parsed }));
          } else {
            throw new Error('解析内置 SLog3 LUT 文件数据失败');
          }
          setIsLoadingPreset(false);
        })
        .catch((err) => {
          console.error(err);
          alert('无法加载内置的 S-Log3 还原 LUT 文件，请检查项目中的 public 文件夹下是否存在该文件。');
          setIsLoadingPreset(false);
        });
    }
  }, [selectedPresetId, lutCache]);

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setVideoFile(file);
      setIsPlaying(false);
      setSliders(initialSliders);
      setSelectedPresetId('none');
      setCustomLUT(null);
      setRotation(0);
      setStabilization('none');
      setExportedUrl(null);
    }
  };

  const handleCustomLUTUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const text = await file.text();
        const parsed = parseCubeLUT(text, file.name);
        if (parsed.size > 0 && parsed.data.length > 0) {
          setCustomLUT(parsed);
          setSelectedPresetId('custom');
        } else {
          alert('解析失败：未在该 .cube 文件中找到有效的 3D LUT 数据规格（如 LUT_3D_SIZE）。');
        }
      } catch (err) {
        console.error(err);
        alert('文件加载出错，请确保是标准的 .cube 文本文件。');
      }
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('video/')) {
      setVideoFile(file);
      setIsPlaying(false);
      setSliders(initialSliders);
      setSelectedPresetId('none');
      setCustomLUT(null);
      setRotation(0);
      setStabilization('none');
      setExportedUrl(null);
    }
  };

  const handleSeek = (time: number) => {
    setCurrentTime(time);
    if (playerRef.current) {
      playerRef.current.seekTo(time);
    }
  };

  const handleTrimChange = (start: number, end: number) => {
    setTrimStart(start);
    setTrimEnd(end);
  };

  const handleTogglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  // Run Video Export Process
  const handleExport = async () => {
    if (!videoFile) return;
    
    isCancelledRef.current = false; // Reset cancellation
    setIsExporting(true);
    setExportProgress(0);
    setExportLogs([]);
    setExportedUrl(null);

    const logHandler = (msg: string) => {
      setExportLogs((prev) => {
        const next = [...prev, msg];
        // Auto scroll terminal logs
        setTimeout(() => {
          if (logsEndRef.current) {
            logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
          }
        }, 10);
        return next;
      });
    };

    const progressHandler = (progress: number) => {
      if (isCancelledRef.current) {
        return false; // Tells the exporter loop to cancel
      }
      if (progress >= 0) {
        setExportProgress(Math.round(progress * 100));
      }
      return true;
    };

    try {
      let outputBlob: Blob;
      if (exportEngine === 'webcodecs') {
        logHandler('⚡ 已启动 WebCodecs 极速硬件加速引擎 🚀');
        outputBlob = await exportGradedVideoWebCodecs({
          videoFile,
          trimStart,
          trimEnd,
          sliders,
          baseLUT: activeLUT,
          rotation,
          stabilization,
          codec: exportCodec,
          fps: exportFps,
          resolution: exportResolution,
          bitrateMbps: exportBitrate,
          onLog: logHandler,
          onProgress: progressHandler,
        });
      } else {
        logHandler('🎬 已启动 FFmpeg WebAssembly 兼容软解引擎...');
        outputBlob = await exportGradedVideo({
          videoFile,
          trimStart,
          trimEnd,
          sliders,
          baseLUT: activeLUT,
          rotation,
          stabilization,
          onLog: logHandler,
          onProgress: (progress) => {
            progressHandler(progress);
          },
        });
      }

      if (isCancelledRef.current) {
        logHandler('⚠️ 导出已被手动取消终止。');
        return;
      }

      const url = URL.createObjectURL(outputBlob);
      setExportedUrl(url);
    } catch (err) {
      if ((err as Error).message === 'EXPORT_CANCELLED' || isCancelledRef.current) {
        logHandler('⚠️ 导出已手动取消终止。');
        return;
      }
      console.error(err);
      logHandler(`[错误] 导出失败: ${(err as Error).message || err}`);
    }
  };

  const handleCancelExport = async () => {
    isCancelledRef.current = true;
    setIsExporting(false);
    setExportProgress(0);
    setExportedUrl(null);
    
    if (exportEngine === 'ffmpeg') {
      try {
        await terminateFFmpeg();
      } catch (e) {
        console.warn('Error terminating FFmpeg:', e);
      }
    }
  };

  const triggerFileUpload = () => fileInputRef.current?.click();
  const triggerLutUpload = () => lutInputRef.current?.click();

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans custom-scrollbar select-none flex flex-col">
      
      {/* HEADER BANNER */}
      <header className="border-b border-zinc-900 bg-zinc-950 px-6 py-4 flex items-center justify-between z-40 sticky top-0 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-600 via-amber-500 to-yellow-400 flex items-center justify-center shadow-lg shadow-amber-500/10">
            <Film className="w-5.5 h-5.5 text-zinc-950 font-bold" />
          </div>
          <div>
            <h1 className="font-display font-bold text-lg tracking-wide text-zinc-100 flex items-center gap-1.5">
              Sony LUT Web Video Editor
              <span className="text-[10px] bg-zinc-800 border border-zinc-700 text-zinc-400 px-1.5 py-0.5 rounded font-normal font-sans uppercase tracking-widest">
                v1.0 Local
              </span>
            </h1>
            <p className="text-xs text-zinc-500">
              纯本地高速浏览器视频调色与剪辑套件
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 text-xs text-zinc-500 bg-zinc-900/80 px-3 py-1.5 rounded-lg border border-zinc-800">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>WASM 极速沙盒环境</span>
          </div>
          {videoFile && (
            <button
              onClick={handleExport}
              disabled={isLoadingPreset || isExporting}
              className={`flex items-center gap-1.5 font-semibold px-4 py-2 rounded-lg text-sm transition-all shadow-md active:scale-[0.98] cursor-pointer ${
                isLoadingPreset || isExporting
                  ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed border border-zinc-700'
                  : 'bg-amber-500 hover:bg-amber-400 text-zinc-950 hover:shadow-amber-500/20'
              }`}
            >
              {isLoadingPreset ? (
                <RefreshCw className="w-4 h-4 animate-spin text-zinc-500" />
              ) : (
                <Download className="w-4 h-4 stroke-[2.5]" />
              )}
              <span>{isLoadingPreset ? '正在载入 LUT...' : '快速渲染导出'}</span>
            </button>
          )}
        </div>
      </header>

      {/* WORKSPACE AREA */}
      <main className="flex-grow flex flex-col lg:flex-row overflow-hidden">
        
        {/* If no video is uploaded, show the Dropzone */}
        {!videoFile ? (
          <div className="flex-grow flex items-center justify-center p-6 lg:p-12">
            <div 
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              className="max-w-2xl w-full border-2 border-dashed border-zinc-800 hover:border-amber-500/50 bg-zinc-900/30 hover:bg-zinc-900/50 rounded-3xl p-10 lg:p-16 text-center transition-all cursor-pointer shadow-2xl flex flex-col items-center"
              onClick={triggerFileUpload}
            >
              <div className="w-20 h-20 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-6 text-zinc-500 hover:text-amber-500 transition-colors shadow-inner">
                <FileVideo className="w-10 h-10" />
              </div>
              <h2 className="font-display font-semibold text-xl text-zinc-200 tracking-tight">
                上传或拖入拍摄素材
              </h2>
              <p className="text-sm text-zinc-500 mt-2 max-w-md mx-auto">
                支持 MP4、WebM、MOV 等主流视频格式。所有的处理和调色都在浏览器沙盒内通过 WebAssembly 纯本地运行，不消耗任何服务器流量，100% 隐私安全。
              </p>
              
              <button 
                className="mt-8 bg-zinc-800 border border-zinc-700 hover:border-zinc-500 hover:bg-zinc-700 text-zinc-200 px-6 py-2.5 rounded-xl text-sm font-medium transition-all shadow flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>选择视频文件</span>
              </button>
              
              <input 
                ref={fileInputRef}
                type="file" 
                accept="video/*" 
                onChange={handleVideoUpload} 
                className="hidden" 
              />
            </div>
          </div>
        ) : (
          /* Main editing board */
          <div className="flex-grow flex flex-col lg:flex-row overflow-hidden w-full">
            
            {/* LEFT BOARD: PLAYER & TIMELINE */}
            <div className="flex-grow lg:w-2/3 p-6 flex flex-col gap-5 overflow-y-auto custom-scrollbar">
              
              {/* VIDEO PLAYER PREVIEW */}
              <VideoPlayer
                ref={playerRef}
                file={videoFile}
                sliders={sliders}
                baseLUT={activeLUT}
                trimStart={trimStart}
                trimEnd={trimEnd}
                currentTime={currentTime}
                isPlaying={isPlaying}
                rotation={rotation}
                stabilization={stabilization}
                onTimeUpdate={setCurrentTime}
                onDurationChange={(dur) => {
                  setDuration(dur);
                  setTrimStart(0);
                  setTrimEnd(dur);
                  setCurrentTime(0);
                }}
                onVideoLoaded={setVideoMeta}
                onPlayStateChange={setIsPlaying}
              />

              {/* INTERACTIVE TIMELINE */}
              <Timeline
                duration={duration}
                currentTime={currentTime}
                trimStart={trimStart}
                trimEnd={trimEnd}
                isPlaying={isPlaying}
                onSeek={handleSeek}
                onTrimChange={handleTrimChange}
                onTogglePlay={handleTogglePlay}
              />

              {/* VIDEO SPECIFIC INFO DISPLAY */}
              {videoMeta && (
                <div className="bg-zinc-900/40 border border-zinc-900 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-6 text-xs">
                  <div className="flex items-center gap-2.5">
                    <Video className="w-4.5 h-4.5 text-amber-500 shrink-0" />
                    <div>
                      <p className="font-semibold text-zinc-300">{videoMeta.name}</p>
                      <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                        {(videoMeta.size / (1024 * 1024)).toFixed(2)} MB • {videoMeta.width}x{videoMeta.height}
                      </p>
                    </div>
                  </div>

                  {/* Rotation Selector */}
                  <div className="flex items-center gap-2.5 bg-zinc-900/50 px-3 py-1.5 rounded-xl border border-zinc-800/80">
                    <span className="text-zinc-400 font-medium font-sans">画面旋转:</span>
                    <div className="flex bg-zinc-950 p-1 rounded-lg border border-zinc-850">
                      {[0, 90, 180, 270].map((deg) => (
                        <button
                          key={deg}
                          onClick={() => {
                            setRotation(deg);
                            setExportedUrl(null); // Clear previous exported URL to avoid stale previews
                          }}
                          className={`px-3 py-1 rounded-md text-[11px] font-mono font-medium transition-all duration-150 cursor-pointer ${
                            rotation === deg
                              ? 'bg-amber-500 text-zinc-950 font-bold'
                              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                          }`}
                        >
                          {deg === 0 ? '0°' : `${deg}°`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Stabilization Selector */}
                  <div className="flex items-center gap-2.5 bg-zinc-900/50 px-3 py-1.5 rounded-xl border border-zinc-800/80">
                    <span className="text-zinc-400 font-medium font-sans flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0 animate-pulse" />
                      <span>视频防抖:</span>
                    </span>
                    <div className="flex bg-zinc-950 p-1 rounded-lg border border-zinc-850">
                      {[
                        { id: 'none', label: '关闭' },
                        { id: 'standard', label: '标准防抖' },
                        { id: 'aggressive', label: '强力防抖' }
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          onClick={() => {
                            setStabilization(opt.id as any);
                            setExportedUrl(null); // Clear previous exported URL to avoid stale previews
                          }}
                          className={`px-3 py-1 rounded-md text-[11px] font-medium transition-all duration-150 cursor-pointer ${
                            stabilization === opt.id
                              ? 'bg-amber-500 text-zinc-950 font-bold'
                              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <button
                      onClick={triggerFileUpload}
                      className="text-zinc-400 hover:text-amber-500 transition-colors bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 rounded-lg border border-zinc-800 cursor-pointer"
                    >
                      替换视频
                    </button>
                    <input 
                      ref={fileInputRef}
                      type="file" 
                      accept="video/*" 
                      onChange={handleVideoUpload} 
                      className="hidden" 
                    />
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT BOARD: SIDEBAR TABS & ADJUSTMENTS */}
            <div className="lg:w-1/3 bg-zinc-950 border-t lg:border-t-0 lg:border-l border-zinc-900 flex flex-col h-full overflow-hidden">
              
              {/* Sidebar Tabs Selectors */}
              <div className="flex border-b border-zinc-900 bg-zinc-900/20 p-2 gap-1 shrink-0">
                <button
                  onClick={() => setActiveTab('luts')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-[11px] font-semibold uppercase tracking-wide transition-all cursor-pointer ${
                    activeTab === 'luts'
                      ? 'bg-zinc-800 text-amber-500 shadow'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>3D LUTs</span>
                </button>
                <button
                  onClick={() => setActiveTab('sliders')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-[11px] font-semibold uppercase tracking-wide transition-all cursor-pointer ${
                    activeTab === 'sliders'
                      ? 'bg-zinc-800 text-amber-500 shadow'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>调色 / Sliders</span>
                </button>
                <button
                  onClick={() => setActiveTab('export')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-[11px] font-semibold uppercase tracking-wide transition-all cursor-pointer ${
                    activeTab === 'export'
                      ? 'bg-zinc-800 text-amber-500 shadow'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>导出 / Export</span>
                </button>
              </div>

              {/* Tab Contents */}
              <div className="flex-grow overflow-y-auto custom-scrollbar p-5">
                
                {activeTab === 'sliders' && (
                  <ColorSliders values={sliders} onChange={setSliders} />
                )}

                {activeTab === 'luts' && (
                  <div className="space-y-5">
                    
                    {/* CUSTOM LUT UPLOAD */}
                    <div className="bg-zinc-900/40 border border-zinc-850 rounded-xl p-4 shadow-sm">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                          <Upload className="w-3.5 h-3.5 text-amber-500" />
                          载入自定义查找表
                        </h4>
                        <span className="text-[10px] text-zinc-500">仅支持 .cube 格式</span>
                      </div>
                      
                      {customLUT ? (
                        <div className="bg-zinc-900 border border-amber-500/20 rounded-lg p-3 flex items-center justify-between">
                          <div className="flex items-center gap-2 overflow-hidden">
                            <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                            <span className="text-xs font-mono truncate text-zinc-300" title={customLUT.name}>
                              {customLUT.name}
                            </span>
                          </div>
                          <button
                            onClick={() => {
                              setCustomLUT(null);
                              if (selectedPresetId === 'custom') {
                                setSelectedPresetId('none');
                              }
                            }}
                            className="text-zinc-500 hover:text-rose-500 transition-colors p-1"
                            title="移除此 LUT"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={triggerLutUpload}
                          className="w-full flex items-center justify-center gap-2 py-3 bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 border-dashed hover:border-amber-500/50 rounded-xl text-xs text-zinc-400 hover:text-amber-500 transition-all cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>选择本地 .cube 调色文件</span>
                        </button>
                      )}
                      
                      <input
                        ref={lutInputRef}
                        type="file"
                        accept=".cube"
                        onChange={handleCustomLUTUpload}
                        className="hidden"
                      />
                    </div>

                    {/* BASE LUT LIST */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                        <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                          索尼官方还原与电影色调
                        </span>
                        <span className="text-[10px] text-zinc-500">7 个内置方案</span>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5">
                        {/* Custom slot option if uploaded */}
                        {customLUT && (
                          <button
                            onClick={() => setSelectedPresetId('custom')}
                            className={`w-full text-left p-3 rounded-xl border transition-all relative overflow-hidden cursor-pointer ${
                              selectedPresetId === 'custom'
                                ? 'bg-amber-500/5 border-amber-500/40 text-amber-500'
                                : 'bg-zinc-900/60 border-zinc-850 hover:bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <div className="flex items-start justify-between">
                              <div>
                                <span className="text-[9px] uppercase tracking-wider bg-amber-500/10 text-amber-500 px-1 py-0.5 rounded font-semibold font-sans">
                                  User upload
                                </span>
                                <h5 className="font-semibold text-xs mt-1.5 truncate pr-6 max-w-[200px]">
                                  {customLUT.name}
                                </h5>
                                <p className="text-[10px] text-zinc-500 mt-0.5 font-sans leading-relaxed">
                                  用户导入的自定义 .cube 3D 色彩查找表。
                                </p>
                              </div>
                              {selectedPresetId === 'custom' && (
                                <Check className="w-4 h-4 text-amber-500 shrink-0" />
                              )}
                            </div>
                          </button>
                        )}

                        {/* List Presets */}
                        {presetList.map((preset) => {
                          const isSelected = selectedPresetId === preset.id;
                          const isLoadingThis = isSelected && isLoadingPreset;
                          return (
                            <button
                              key={preset.id}
                              onClick={() => {
                                if (!isLoadingPreset) {
                                  setSelectedPresetId(preset.id);
                                }
                              }}
                              disabled={isLoadingPreset && !isSelected}
                              className={`w-full text-left p-3.5 rounded-xl border transition-all relative overflow-hidden cursor-pointer ${
                                isSelected
                                  ? 'bg-amber-500/5 border-amber-500/40 text-amber-500 shadow-md shadow-amber-500/5'
                                  : 'bg-zinc-900/50 border-zinc-900 hover:bg-zinc-900 text-zinc-300'
                              } ${isLoadingPreset && !isSelected ? 'opacity-50 cursor-not-allowed' : ''}`}
                            >
                              <div className="flex items-start justify-between">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`text-[9px] uppercase tracking-wider px-1 rounded font-semibold ${
                                      preset.category === 'Sony S-Log' 
                                        ? 'bg-amber-500/10 text-amber-500' 
                                        : preset.id === 'none'
                                        ? 'bg-zinc-800 text-zinc-400'
                                        : 'bg-emerald-500/10 text-emerald-400'
                                    }`}>
                                      {preset.category}
                                    </span>
                                    {isLoadingThis && (
                                      <RefreshCw className="w-3 h-3 animate-spin text-amber-500" />
                                    )}
                                  </div>
                                  <h5 className="font-semibold text-xs flex items-center gap-1.5">
                                    {preset.name}
                                  </h5>
                                  <p className="text-[10px] text-zinc-500 leading-relaxed font-sans font-normal">
                                    {preset.description}
                                  </p>
                                </div>
                                {isSelected && (
                                  <Check className="w-4 h-4 text-amber-500 shrink-0" />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'export' && (
                  <div className="space-y-5">
                    
                    {/* EXPORT ENGINE SELECTOR */}
                    <div className="space-y-2">
                      <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block">
                        导出引擎设置 (Export Engine)
                      </span>
                      <div className="grid grid-cols-1 gap-2.5">
                        <button
                          onClick={() => setExportEngine('webcodecs')}
                          disabled={!isWebCodecsSupported()}
                          className={`w-full text-left p-3 rounded-xl border transition-all relative overflow-hidden cursor-pointer ${
                            exportEngine === 'webcodecs'
                              ? 'bg-amber-500/5 border-amber-500/40 text-amber-500'
                              : 'bg-zinc-900/40 border-zinc-850 hover:bg-zinc-900/60 text-zinc-400'
                          } ${!isWebCodecsSupported() ? 'opacity-40 cursor-not-allowed' : ''}`}
                        >
                          <div className="flex items-start gap-3">
                            <Sparkles className="w-5 h-5 shrink-0 text-amber-500 mt-0.5" />
                            <div>
                              <div className="flex items-center gap-1.5">
                                <h5 className="font-semibold text-xs text-zinc-200">WebCodecs 硬件加速</h5>
                                <span className="text-[8px] bg-amber-500/10 text-amber-400 px-1 py-0.5 rounded font-mono font-bold">极速</span>
                              </div>
                              <p className="text-[10px] text-zinc-500 mt-1 leading-relaxed font-sans">
                                利用浏览器原生硬件解码/编码器。多线程GPU渲染，速度提升数十倍！支持 H.264 / H.265 / AV1 编码。
                              </p>
                            </div>
                          </div>
                        </button>

                        <button
                          onClick={() => setExportEngine('ffmpeg')}
                          className={`w-full text-left p-3 rounded-xl border transition-all relative overflow-hidden cursor-pointer ${
                            exportEngine === 'ffmpeg'
                              ? 'bg-amber-500/5 border-amber-500/40 text-amber-500'
                              : 'bg-zinc-900/40 border-zinc-850 hover:bg-zinc-900/60 text-zinc-400'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <Film className="w-5 h-5 shrink-0 text-zinc-400 mt-0.5" />
                            <div>
                              <div className="flex items-center gap-1.5">
                                <h5 className="font-semibold text-xs text-zinc-200">FFmpeg WebAssembly 兼容</h5>
                                <span className="text-[8px] bg-zinc-800 text-zinc-400 px-1 py-0.5 rounded font-mono">通用</span>
                              </div>
                              <p className="text-[10px] text-zinc-500 mt-1 leading-relaxed font-sans">
                                纯前端 CPU 软解转码。完美保留音轨与高级防抖，但渲染耗时较长（适合剪辑短视频）。
                              </p>
                            </div>
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* WEBCODECS OPTIONS */}
                    {exportEngine === 'webcodecs' && (
                      <div className="bg-zinc-900/40 border border-zinc-850 rounded-xl p-4 space-y-4 shadow-sm animate-fade-in">
                        
                        {/* 1. Codec Selector */}
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-zinc-400 block">
                            视频编码格式 (Video Codec)
                          </label>
                          <div className="grid grid-cols-3 gap-1.5 bg-zinc-950 p-1 rounded-lg border border-zinc-850">
                            {[
                              { id: 'h264', label: 'H.264', badge: '万能兼容' },
                              { id: 'h265', label: 'H.265 / HEVC', badge: '高压缩比' },
                              { id: 'av1', label: 'AV1', badge: '超清前沿' }
                            ].map((c) => (
                              <button
                                key={c.id}
                                onClick={() => setExportCodec(c.id as any)}
                                className={`py-2 rounded px-1.5 text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                                  exportCodec === c.id
                                    ? 'bg-amber-500 text-zinc-950 font-bold'
                                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                                }`}
                              >
                                <span className="text-xs">{c.label}</span>
                                <span className={`text-[7px] mt-0.5 px-1 rounded-sm ${
                                  exportCodec === c.id 
                                    ? 'bg-zinc-950/20 text-zinc-900' 
                                    : 'bg-zinc-900 text-zinc-500'
                                }`}>
                                  {c.badge}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 2. Resolution Selector */}
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-zinc-400 block">
                            分辨率大小 (Resolution)
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
                            {[
                              { id: 'original', label: '原始尺寸 (Original)' },
                              { id: '1080p', label: 'FHD 1080P' },
                              { id: '720p', label: 'HD 720P' },
                              { id: '480p', label: 'SD 480P' }
                            ].map((r) => (
                              <button
                                key={r.id}
                                onClick={() => setExportResolution(r.id as any)}
                                className={`py-2 rounded-lg text-xs font-medium transition-all text-center border cursor-pointer ${
                                  exportResolution === r.id
                                    ? 'bg-zinc-900 border-amber-500 text-amber-500'
                                    : 'bg-zinc-950 border-zinc-850 hover:bg-zinc-900 text-zinc-400'
                                }`}
                              >
                                {r.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 3. Framerate & Bitrate Row */}
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-semibold text-zinc-400 block">
                              导出帧率 (Framerate)
                            </label>
                            <div className="flex bg-zinc-950 p-1 rounded-lg border border-zinc-850">
                              {[24, 30, 60].map((f) => (
                                <button
                                  key={f}
                                  onClick={() => setExportFps(f)}
                                  className={`flex-1 py-1 rounded text-center text-xs font-medium transition-all cursor-pointer ${
                                    exportFps === f
                                      ? 'bg-amber-500 text-zinc-950 font-bold'
                                      : 'text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {f} FPS
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[11px] font-semibold text-zinc-400 block">
                              视频码率 (Bitrate)
                            </label>
                            <select
                              value={exportBitrate}
                              onChange={(e) => setExportBitrate(Number(e.target.value))}
                              className="w-full bg-zinc-950 border border-zinc-850 rounded-lg px-2 py-1.5 text-xs text-zinc-300 focus:outline-none focus:border-amber-500 cursor-pointer"
                            >
                              <option value={2}>2 Mbps (更小空间)</option>
                              <option value={5}>5 Mbps (标准平衡)</option>
                              <option value={10}>10 Mbps (高画质)</option>
                              <option value={15}>15 Mbps (超清影视)</option>
                            </select>
                          </div>
                        </div>

                        <div className="bg-zinc-950/50 p-2.5 rounded-lg border border-zinc-850 text-[10px] text-zinc-500 leading-relaxed font-sans">
                          💡 硬件加速会调用本机 GPU 显卡。如果 H.265 或 AV1 导出提示不支持或报错，请改回兼容性极强的 H.264 格式。
                        </div>

                      </div>
                    )}

                    {/* ACTION BUTTON */}
                    <button
                      onClick={handleExport}
                      disabled={isLoadingPreset || isExporting}
                      className={`w-full py-4 font-bold rounded-2xl text-sm transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer mt-4 ${
                        isLoadingPreset || isExporting
                          ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed border border-zinc-700'
                          : 'bg-gradient-to-r from-amber-600 via-amber-500 to-yellow-500 hover:brightness-110 active:brightness-95 text-zinc-950 shadow-amber-500/10'
                      }`}
                    >
                      {isLoadingPreset ? (
                        <RefreshCw className="w-5 h-5 animate-spin text-zinc-500" />
                      ) : (
                        <Download className="w-5 h-5 stroke-[2.5]" />
                      )}
                      <span>{isLoadingPreset ? '正在载入内置 LUT...' : '立即开始调色并导出视频'}</span>
                    </button>

                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* EXPORTING & PROGRESS DIALOG MODAL */}
      {isExporting && (
        <div className="fixed inset-0 bg-zinc-950/85 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
            
            {/* Modal Header */}
            <div className="bg-zinc-900 border-b border-zinc-850 px-6 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <RefreshCw className={`w-5 h-5 text-amber-500 ${!exportedUrl ? 'animate-spin' : ''}`} />
                <h3 className="font-display font-semibold text-base text-zinc-200">
                  {exportedUrl ? '渲染导出完毕' : exportEngine === 'webcodecs' ? 'WebCodecs 极速硬件加速导出中...' : 'FFmpeg.wasm 视频剪辑调色中...'}
                </h3>
              </div>
              {!exportedUrl ? (
                <button
                  onClick={handleCancelExport}
                  className="px-3 py-1.5 text-xs text-zinc-400 hover:text-red-400 border border-zinc-800 hover:border-red-950/40 bg-zinc-950 hover:bg-red-950/20 rounded-xl transition-colors cursor-pointer flex items-center gap-1 shrink-0 font-medium"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>取消终止</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    setIsExporting(false);
                    setExportedUrl(null);
                  }}
                  className="p-1 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Modal Body */}
            <div className="flex-grow p-6 overflow-y-auto custom-scrollbar flex flex-col gap-5">
              
              {!exportedUrl ? (
                /* IN PROGRESS STATE */
                <div className="space-y-5">
                  <div className="text-center py-4">
                    <div className="inline-block relative">
                      <div className="w-16 h-16 rounded-full border-4 border-zinc-800 border-t-amber-500 animate-spin flex items-center justify-center shadow" />
                      <span className="absolute inset-0 flex items-center justify-center font-mono text-xs font-semibold text-amber-500">
                        {exportProgress}%
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-3 font-semibold">
                      {exportEngine === 'webcodecs' ? '⚡ 正在借助本地 GPU 执行极速硬解硬编渲染...' : '🎬 本地多媒体管线正在以最高效率生成视频...'}
                    </p>
                    <p className="text-[10px] text-zinc-500 mt-1 max-w-sm mx-auto leading-relaxed">
                      {exportEngine === 'webcodecs' 
                        ? 'WebCodecs 正在每秒数十帧飞速调色，渲染通常只需几秒钟！请保持本页面在前台。'
                        : '视频较长或包含 3D LUT 时，由于 WASM 单线程软解，渲染可能需要 15~60 秒，请保持标签页开启。'}
                    </p>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                      <span>{exportEngine === 'webcodecs' ? 'WebCodecs GPU Accelerating' : 'WASM Core Processing'}</span>
                      <span>{exportProgress}%</span>
                    </div>
                    <div className="w-full h-2.5 bg-zinc-950 rounded-full overflow-hidden border border-zinc-850">
                      <div 
                        className="h-full bg-gradient-to-r from-amber-600 via-amber-500 to-yellow-400 rounded-full transition-all duration-300 shadow"
                        style={{ width: `${exportProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Secondary Cancel Button */}
                  <div className="flex justify-center pt-2">
                    <button
                      onClick={handleCancelExport}
                      className="px-6 py-2.5 bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-900 border border-zinc-750 hover:border-zinc-700 text-zinc-300 hover:text-white rounded-xl text-xs font-semibold transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>取消并返回编辑界面</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* SUCCESS STATE WITH VIDEO PREVIEW & SAVE */
                <div className="space-y-5 text-center">
                  <div className="flex flex-col items-center py-2">
                    <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mb-3 text-emerald-400 shadow shadow-emerald-500/5">
                      <Check className="w-6 h-6 stroke-[3]" />
                    </div>
                    <h4 className="text-sm font-semibold text-zinc-200">渲染成功！视频已就绪</h4>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      调色参数与 3D LUT 已融合，您可以通过下方播放器预览并下载。
                    </p>
                  </div>

                  {/* Exported video preview */}
                  <div className="relative border border-zinc-800 rounded-2xl overflow-hidden aspect-video bg-black shadow-inner">
                    <video 
                      src={exportedUrl} 
                      controls 
                      className="w-full h-full object-contain"
                      autoPlay
                    />
                  </div>

                  {/* Save button */}
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <a
                      href={exportedUrl}
                      download={`graded_${videoFile?.name || 'edited_video.mp4'}`}
                      className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold px-6 py-3 rounded-xl text-sm transition-all shadow-lg hover:shadow-amber-500/10 cursor-pointer"
                    >
                      <Download className="w-4.5 h-4.5 stroke-[2.5]" />
                      <span>下载保存到本地相册 / 磁盘</span>
                    </a>
                  </div>
                </div>
              )}

              {/* LIVE CONSOLE LOGS TERMINAL */}
              <div className="border border-zinc-850 bg-zinc-950 rounded-xl p-4 flex-grow flex flex-col h-48">
                <div className="flex items-center gap-1.5 border-b border-zinc-900 pb-2 mb-2 shrink-0">
                  <FileCode className="w-3.5 h-3.5 text-zinc-500" />
                  <span className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold">
                    {exportEngine === 'webcodecs' ? 'WebCodecs GPU 编译日志 / Compilation Logs' : 'FFmpeg.wasm 编译日志 / Compilation Logs'}
                  </span>
                </div>
                <div className="flex-grow overflow-y-auto custom-scrollbar font-mono text-[9px] text-zinc-400 leading-relaxed text-left space-y-1 select-text">
                  {exportLogs.map((log, idx) => (
                    <div key={idx} className="whitespace-pre-wrap truncate">
                      <span className="text-zinc-600 mr-2">[{idx + 1}]</span>
                      {log}
                    </div>
                  ))}
                  {exportLogs.length === 0 && (
                    <div className="text-zinc-600 italic">初始化编译器中，日志即将输出...</div>
                  )}
                  <div ref={logsEndRef} />
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* FOOTER METRICS */}
      <footer className="border-t border-zinc-900 bg-zinc-950 py-3.5 px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
        <p>© 2026 Sony LUT Web Video Editor • 浏览器本地软解多媒体沙盒</p>
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            WASM V8 Core API Loaded
          </span>
          <span className="text-zinc-700">|</span>
          <span>100% Client-Side Pure Execution</span>
        </div>
      </footer>

    </div>
  );
}
