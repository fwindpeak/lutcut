export interface LUT3D {
  name: string;
  size: number;
  data: Float32Array;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
}

export interface SliderValues {
  exposure: number;     // -2.0 to 2.0 (EV stops)
  brightness: number;   // -0.5 to 0.5
  contrast: number;     // 0.5 to 2.0 (1.0 is identity)
  saturation: number;   // 0.0 to 2.0 (1.0 is identity)
  temperature: number;  // -0.5 to 0.5 (cool to warm)
  tint: number;         // -0.5 to 0.5 (magenta to green)
  vignette: number;     // 0.0 to 1.0 (0.0 is none)
}

export interface PresetLUT {
  id: string;
  name: string;
  description: string;
  category: 'Sony S-Log' | 'Creative' | 'Custom';
  lut?: LUT3D; // Defined if parsed or loaded
}

export interface VideoMetadata {
  name: string;
  size: number;
  url: string;
  duration: number;
  width: number;
  height: number;
}
