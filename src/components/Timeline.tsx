import React, { useRef, useEffect, useState } from 'react';
import { Play, Pause, Scissors, Clock, SkipBack, SkipForward } from 'lucide-react';

interface TimelineProps {
  duration: number;
  currentTime: number;
  trimStart: number;
  trimEnd: number;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  onTrimChange: (start: number, end: number) => void;
  onTogglePlay: () => void;
}

// Formats a seconds-based float into high-precision timecode: HH:MM:SS.HH (hundredths of a sec)
export function formatTimecode(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '00:00:00.00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);

  const pad = (num: number, size = 2) => String(num).padStart(size, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}.${pad(ms)}`;
}

export default function Timeline({
  duration,
  currentTime,
  trimStart,
  trimEnd,
  isPlaying,
  onSeek,
  onTrimChange,
  onTogglePlay,
}: TimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeDrag, setActiveDrag] = useState<'start' | 'end' | 'playhead' | null>(null);

  const calculateTimeFromX = (clientX: number): number => {
    if (!trackRef.current) return 0;
    const rect = trackRef.current.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return pct * duration;
  };

  const handleMouseDown = (e: React.MouseEvent, type: 'start' | 'end' | 'playhead') => {
    e.stopPropagation();
    e.preventDefault();
    setActiveDrag(type);
  };

  const handleTrackClick = (e: React.MouseEvent) => {
    const targetTime = calculateTimeFromX(e.clientX);
    onSeek(Math.max(trimStart, Math.min(trimEnd, targetTime)));
  };

  useEffect(() => {
    if (!activeDrag) return;

    const handleMouseMove = (e: MouseEvent) => {
      const targetTime = calculateTimeFromX(e.clientX);

      if (activeDrag === 'start') {
        const newStart = Math.max(0, Math.min(trimEnd - 0.2, targetTime));
        onTrimChange(newStart, trimEnd);
        if (currentTime < newStart) {
          onSeek(newStart);
        }
      } else if (activeDrag === 'end') {
        const newEnd = Math.max(trimStart + 0.2, Math.min(duration, targetTime));
        onTrimChange(trimStart, newEnd);
        if (currentTime > newEnd) {
          onSeek(newEnd);
        }
      } else if (activeDrag === 'playhead') {
        const newPlayhead = Math.max(trimStart, Math.min(trimEnd, targetTime));
        onSeek(newPlayhead);
      }
    };

    const handleMouseUp = () => {
      setActiveDrag(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [activeDrag, duration, trimStart, trimEnd, currentTime]);

  const startPct = duration > 0 ? (trimStart / duration) * 100 : 0;
  const endPct = duration > 0 ? (trimEnd / duration) * 100 : 100;
  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0;

  // Render a visual ruler on the timeline
  const renderRulerTicks = () => {
    if (duration <= 0) return null;
    const ticks = [];
    const interval = duration > 60 ? 10 : duration > 20 ? 5 : duration > 5 ? 1 : 0.5;
    const count = Math.floor(duration / interval);

    for (let i = 0; i <= count; i++) {
      const sec = i * interval;
      const pct = (sec / duration) * 100;
      const isMajor = sec % (interval * 5) === 0 || sec === 0;

      ticks.push(
        <div
          key={sec}
          className="absolute top-0 bottom-0 flex flex-col items-center pointer-events-none"
          style={{ left: `${pct}%` }}
        >
          <div className={`w-px ${isMajor ? 'h-3 bg-zinc-500' : 'h-1.5 bg-zinc-700'}`} />
          {isMajor && (
            <span className="text-[9px] text-zinc-500 font-mono mt-1 select-none">
              {sec.toFixed(0)}s
            </span>
          )}
        </div>
      );
    }
    return ticks;
  };

  // Step backward/forward by 1 frame (approx 1/30 second)
  const stepFrame = (direction: 'back' | 'forward') => {
    const frameTime = 1 / 30;
    const offset = direction === 'back' ? -frameTime : frameTime;
    onSeek(Math.max(trimStart, Math.min(trimEnd, currentTime + offset)));
  };

  return (
    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 shadow-2xl text-zinc-200">
      {/* Timecode & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <Scissors className="w-4 h-4 text-amber-500" />
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
            剪辑与时间轴 (Timeline & Trimming)
          </span>
        </div>

        {/* Playback Controls */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => stepFrame('back')}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-600 hover:text-amber-500 transition-colors cursor-pointer"
            title="后退一帧 (Step Frame Backward)"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={onTogglePlay}
            className={`flex items-center justify-center w-10 h-10 rounded-full transition-all cursor-pointer shadow-lg ${
              isPlaying 
                ? 'bg-amber-500 text-zinc-950 hover:bg-amber-600' 
                : 'bg-zinc-800 text-zinc-100 border border-zinc-700 hover:border-zinc-500 hover:bg-zinc-700'
            }`}
            title={isPlaying ? '暂停' : '播放'}
          >
            {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
          </button>

          <button
            onClick={() => stepFrame('forward')}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-600 hover:text-amber-500 transition-colors cursor-pointer"
            title="前进一帧 (Step Frame Forward)"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Status Monitors */}
        <div className="flex items-center gap-5 text-xs">
          <div className="flex items-center gap-1.5 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-800">
            <Clock className="w-3.5 h-3.5 text-zinc-500" />
            <span className="text-zinc-500 uppercase text-[10px] font-semibold">Playhead:</span>
            <span className="font-mono font-medium text-amber-500 tracking-wider">
              {formatTimecode(currentTime)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-800">
            <Scissors className="w-3.5 h-3.5 text-zinc-500" />
            <span className="text-zinc-500 uppercase text-[10px] font-semibold">Trim Dur:</span>
            <span className="font-mono font-medium text-emerald-400 tracking-wider">
              {formatTimecode(trimEnd - trimStart)}
            </span>
          </div>
        </div>
      </div>

      {/* Visual Timeline and Handles */}
      <div className="relative pt-6 pb-2 px-1">
        
        {/* Ruler ticks background */}
        <div className="relative h-8 mb-1.5 overflow-hidden">
          {renderRulerTicks()}
        </div>

        {/* Main Track container */}
        <div 
          ref={trackRef}
          onClick={handleTrackClick}
          className="relative h-6 bg-zinc-900 border border-zinc-800 rounded-lg cursor-crosshair overflow-visible"
        >
          {/* Trimmed/Selected Active Zone Highlight */}
          <div 
            className="absolute top-0 bottom-0 bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-amber-500/20 border-t border-b border-amber-500/40"
            style={{
              left: `${startPct}%`,
              width: `${endPct - startPct}%`,
            }}
          />

          {/* Out of Trim Darkened overlay (Left of start) */}
          <div 
            className="absolute top-0 bottom-0 left-0 bg-zinc-950/75 rounded-l-lg pointer-events-none"
            style={{ width: `${startPct}%` }}
          />

          {/* Out of Trim Darkened overlay (Right of end) */}
          <div 
            className="absolute top-0 bottom-0 right-0 bg-zinc-950/75 rounded-r-lg pointer-events-none"
            style={{ left: `${endPct}%` }}
          />

          {/* Start Handle */}
          <div
            onMouseDown={(e) => handleMouseDown(e, 'start')}
            className="absolute top-1/2 -translate-y-1/2 -ml-2.5 w-5 h-8 bg-amber-500 border border-amber-400 hover:bg-amber-400 active:scale-105 rounded-md flex items-center justify-center shadow-lg cursor-col-resize z-30 transition-shadow hover:shadow-amber-500/30"
            style={{ left: `${startPct}%` }}
            title="点击拖动裁剪起点"
          >
            <div className="flex gap-0.5 justify-center items-center pointer-events-none">
              <div className="w-0.5 h-4 bg-zinc-900/50 rounded" />
              <div className="w-0.5 h-4 bg-zinc-900/50 rounded" />
            </div>
            {/* Popover helper */}
            <span className="absolute -top-6 left-1/2 -translate-x-1/2 bg-zinc-800 text-[9px] font-mono px-1 py-0.5 rounded text-amber-500 pointer-events-none whitespace-nowrap shadow-md">
              {trimStart.toFixed(1)}s
            </span>
          </div>

          {/* End Handle */}
          <div
            onMouseDown={(e) => handleMouseDown(e, 'end')}
            className="absolute top-1/2 -translate-y-1/2 -ml-2.5 w-5 h-8 bg-emerald-500 border border-emerald-400 hover:bg-emerald-400 active:scale-105 rounded-md flex items-center justify-center shadow-lg cursor-col-resize z-30 transition-shadow hover:shadow-emerald-500/30"
            style={{ left: `${endPct}%` }}
            title="点击拖动裁剪终点"
          >
            <div className="flex gap-0.5 justify-center items-center pointer-events-none">
              <div className="w-0.5 h-4 bg-zinc-900/50 rounded" />
              <div className="w-0.5 h-4 bg-zinc-900/50 rounded" />
            </div>
            {/* Popover helper */}
            <span className="absolute -top-6 left-1/2 -translate-x-1/2 bg-zinc-800 text-[9px] font-mono px-1 py-0.5 rounded text-emerald-400 pointer-events-none whitespace-nowrap shadow-md">
              {trimEnd.toFixed(1)}s
            </span>
          </div>

          {/* Playhead Red Indicator bar & Handle */}
          <div
            className="absolute top-0 bottom-0 w-px bg-red-500 pointer-events-none z-20"
            style={{ left: `${playheadPct}%` }}
          >
            <div
              onMouseDown={(e) => handleMouseDown(e, 'playhead')}
              className="absolute -top-2.5 -left-1.5 w-3 h-3 bg-red-500 rounded-full border border-red-400 shadow-md cursor-grab active:cursor-grabbing pointer-events-auto"
              title="拖动播放指针"
            />
          </div>

        </div>
      </div>

      {/* Helper text */}
      <p className="text-[10px] text-zinc-500 text-center mt-3 select-none">
        提示：通过拖拽 <span className="text-amber-500">橙色[起点]</span> 与 <span className="text-emerald-500">绿色[终点]</span> 标定所需保留的视频范围。您也可以通过直接在轨道上点击或拖动 <span className="text-red-500">红色圆点</span> 来预览不同时间位置的调色效果。
      </p>
    </div>
  );
}
