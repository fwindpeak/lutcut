import React from 'react';
import { SliderValues } from '../types';
import { 
  Sun, 
  Sparkles, 
  Eye, 
  RotateCcw, 
  Sliders, 
  Compass, 
  Paintbrush, 
  Flame 
} from 'lucide-react';

interface ColorSlidersProps {
  values: SliderValues;
  onChange: (newValues: SliderValues) => void;
}

const defaultValues: SliderValues = {
  exposure: 0,
  brightness: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
  vignette: 0,
};

export default function ColorSliders({ values, onChange }: ColorSlidersProps) {
  const updateValue = (key: keyof SliderValues, val: number) => {
    onChange({
      ...values,
      [key]: val,
    });
  };

  const resetSlider = (key: keyof SliderValues) => {
    updateValue(key, defaultValues[key]);
  };

  const resetAll = () => {
    onChange({ ...defaultValues });
  };

  const hasChanges = Object.keys(defaultValues).some(
    (k) => values[k as keyof SliderValues] !== defaultValues[k as keyof SliderValues]
  );

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 shadow-xl select-none text-zinc-100 flex flex-col h-full">
      <div className="flex items-center justify-between mb-5 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <Sliders className="w-5 h-5 text-amber-500" />
          <h3 className="font-semibold text-sm tracking-wide uppercase text-zinc-300">
            调色面板 (Manual Grading)
          </h3>
        </div>
        {hasChanges && (
          <button
            onClick={resetAll}
            className="flex items-center gap-1 text-xs text-zinc-500 hover:text-amber-500 transition-colors bg-zinc-800 px-2.5 py-1 rounded-md"
            title="重置所有参数"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置</span>
          </button>
        )}
      </div>

      <div className="space-y-6 overflow-y-auto flex-grow pr-1 custom-scrollbar">
        {/* --- Group 1: Exposure & Light --- */}
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-widest mb-3 flex items-center gap-1.5">
            <Sun className="w-3.5 h-3.5 text-zinc-400" />
            光感调节 / Exposure & Light
          </h4>
          
          <div className="space-y-4">
            {/* Exposure */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-400 flex items-center gap-1">
                  曝光度 <span className="text-[10px] text-zinc-500">Exposure</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-300">
                    {values.exposure > 0 ? `+${values.exposure.toFixed(2)}` : values.exposure.toFixed(2)} EV
                  </span>
                  <button onClick={() => resetSlider('exposure')} className="text-[10px] text-zinc-600 hover:text-amber-500">重置</button>
                </div>
              </div>
              <input
                type="range"
                min="-2"
                max="2"
                step="0.05"
                value={values.exposure}
                onChange={(e) => updateValue('exposure', parseFloat(e.target.value))}
                className="w-full accent-amber-500 bg-zinc-800 h-1.5 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            {/* Brightness */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-400 flex items-center gap-1">
                  亮度 <span className="text-[10px] text-zinc-500">Brightness</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-300">
                    {values.brightness > 0 ? `+${values.brightness.toFixed(2)}` : values.brightness.toFixed(2)}
                  </span>
                  <button onClick={() => resetSlider('brightness')} className="text-[10px] text-zinc-600 hover:text-amber-500">重置</button>
                </div>
              </div>
              <input
                type="range"
                min="-0.5"
                max="0.5"
                step="0.01"
                value={values.brightness}
                onChange={(e) => updateValue('brightness', parseFloat(e.target.value))}
                className="w-full accent-amber-500 bg-zinc-800 h-1.5 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            {/* Contrast */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-400 flex items-center gap-1">
                  对比度 <span className="text-[10px] text-zinc-500">Contrast</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-300">{values.contrast.toFixed(2)}x</span>
                  <button onClick={() => resetSlider('contrast')} className="text-[10px] text-zinc-600 hover:text-amber-500">重置</button>
                </div>
              </div>
              <input
                type="range"
                min="0.5"
                max="2.0"
                step="0.02"
                value={values.contrast}
                onChange={(e) => updateValue('contrast', parseFloat(e.target.value))}
                className="w-full accent-amber-500 bg-zinc-800 h-1.5 rounded-lg appearance-none cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* --- Group 2: Color & White Balance --- */}
        <div className="pt-2 border-t border-zinc-800">
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-widest mb-3 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-zinc-400" />
            色彩与白平衡 / White Balance & Sat
          </h4>

          <div className="space-y-4">
            {/* Color Temperature */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-400 flex items-center gap-1">
                  色温 <span className="text-[10px] text-zinc-500 text-blue-400">Cool</span>
                  <span className="text-[10px] text-zinc-500">/</span>
                  <span className="text-[10px] text-amber-500">Warm</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-300">
                    {values.temperature > 0 ? `+${values.temperature.toFixed(2)}` : values.temperature.toFixed(2)}
                  </span>
                  <button onClick={() => resetSlider('temperature')} className="text-[10px] text-zinc-600 hover:text-amber-500">重置</button>
                </div>
              </div>
              <div className="relative flex items-center">
                <div className="absolute inset-0 bg-gradient-to-r from-blue-600/20 via-transparent to-amber-600/20 rounded-lg pointer-events-none h-1.5" />
                <input
                  type="range"
                  min="-0.5"
                  max="0.5"
                  step="0.01"
                  value={values.temperature}
                  onChange={(e) => updateValue('temperature', parseFloat(e.target.value))}
                  className="w-full accent-amber-500 bg-zinc-800/50 h-1.5 rounded-lg appearance-none cursor-pointer relative z-10"
                />
              </div>
            </div>

            {/* Tint */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-400 flex items-center gap-1">
                  色调 <span className="text-[10px] text-pink-400">Magenta</span>
                  <span className="text-[10px] text-zinc-500">/</span>
                  <span className="text-[10px] text-emerald-400">Green</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-300">
                    {values.tint > 0 ? `+${values.tint.toFixed(2)}` : values.tint.toFixed(2)}
                  </span>
                  <button onClick={() => resetSlider('tint')} className="text-[10px] text-zinc-600 hover:text-amber-500">重置</button>
                </div>
              </div>
              <div className="relative flex items-center">
                <div className="absolute inset-0 bg-gradient-to-r from-purple-600/20 via-transparent to-emerald-600/20 rounded-lg pointer-events-none h-1.5" />
                <input
                  type="range"
                  min="-0.5"
                  max="0.5"
                  step="0.01"
                  value={values.tint}
                  onChange={(e) => updateValue('tint', parseFloat(e.target.value))}
                  className="w-full accent-emerald-500 bg-zinc-800/50 h-1.5 rounded-lg appearance-none cursor-pointer relative z-10"
                />
              </div>
            </div>

            {/* Saturation */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-400 flex items-center gap-1">
                  饱和度 <span className="text-[10px] text-zinc-500">Saturation</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-300">{values.saturation.toFixed(2)}x</span>
                  <button onClick={() => resetSlider('saturation')} className="text-[10px] text-zinc-600 hover:text-amber-500">重置</button>
                </div>
              </div>
              <input
                type="range"
                min="0"
                max="2"
                step="0.02"
                value={values.saturation}
                onChange={(e) => updateValue('saturation', parseFloat(e.target.value))}
                className="w-full accent-amber-500 bg-zinc-800 h-1.5 rounded-lg appearance-none cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* --- Group 3: Artistic Vignette --- */}
        <div className="pt-2 border-t border-zinc-800">
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-widest mb-3 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-zinc-400" />
            艺术滤镜 / Artistic Details
          </h4>

          <div className="space-y-4">
            {/* Vignette */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-zinc-400 flex items-center gap-1">
                  暗角强度 <span className="text-[10px] text-zinc-500">Vignette</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-300">{(values.vignette * 100).toFixed(0)}%</span>
                  <button onClick={() => resetSlider('vignette')} className="text-[10px] text-zinc-600 hover:text-amber-500">重置</button>
                </div>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={values.vignette}
                onChange={(e) => updateValue('vignette', parseFloat(e.target.value))}
                className="w-full accent-amber-500 bg-zinc-800 h-1.5 rounded-lg appearance-none cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
