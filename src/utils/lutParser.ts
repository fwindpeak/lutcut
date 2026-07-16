import { LUT3D } from '../types';

export function parseCubeLUT(text: string, name: string): LUT3D {
  const lines = text.split('\n');
  let size = 0;
  const data: number[] = [];
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('LUT_3D_SIZE')) {
      size = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }
    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      domainMin = [parts[0], parts[1], parts[2]];
      continue;
    }
    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      domainMax = [parts[0], parts[1], parts[2]];
      continue;
    }

    const values = line.split(/\s+/).map(Number);
    if (values.length === 3 && !values.some(isNaN)) {
      data.push(values[0], values[1], values[2]);
    }
  }

  return {
    name,
    size,
    data: new Float32Array(data),
    domainMin,
    domainMax,
  };
}

// Optimized direct trilinear interpolation lookup
export function applyLUT3DDirect(
  r: number,
  g: number,
  b: number,
  lut: LUT3D
): [number, number, number] {
  const { size, data, domainMin, domainMax } = lut;
  if (!size || !data || data.length === 0) return [r, g, b];

  // Map input color to domain
  const nr = Math.max(0, Math.min(1, (r - domainMin[0]) / (domainMax[0] - domainMin[0])));
  const ng = Math.max(0, Math.min(1, (g - domainMin[1]) / (domainMax[1] - domainMin[1])));
  const nb = Math.max(0, Math.min(1, (b - domainMin[2]) / (domainMax[2] - domainMin[2])));

  const x = nr * (size - 1);
  const y = ng * (size - 1);
  const z = nb * (size - 1);

  const x0 = x | 0;
  const x1 = x0 + 1 < size ? x0 + 1 : size - 1;
  const y0 = y | 0;
  const y1 = y0 + 1 < size ? y0 + 1 : size - 1;
  const z0 = z | 0;
  const z1 = z0 + 1 < size ? z0 + 1 : size - 1;

  const tx = x - x0;
  const ty = y - y0;
  const tz = z - z0;

  const lutSizeSq = size * size;
  const i000 = (x0 + y0 * size + z0 * lutSizeSq) * 3;
  const i100 = (x1 + y0 * size + z0 * lutSizeSq) * 3;
  const i010 = (x0 + y1 * size + z0 * lutSizeSq) * 3;
  const i110 = (x1 + y1 * size + z0 * lutSizeSq) * 3;
  const i001 = (x0 + y0 * size + z1 * lutSizeSq) * 3;
  const i101 = (x1 + y0 * size + z1 * lutSizeSq) * 3;
  const i011 = (x0 + y1 * size + z1 * lutSizeSq) * 3;
  const i111 = (x1 + y1 * size + z1 * lutSizeSq) * 3;

  // Red
  const r000 = data[i000];
  const r100 = data[i100];
  const r010 = data[i010];
  const r110 = data[i110];
  const r001 = data[i001];
  const r101 = data[i101];
  const r011 = data[i011];
  const r111 = data[i111];

  const r00 = r000 * (1 - tx) + r100 * tx;
  const r10 = r010 * (1 - tx) + r110 * tx;
  const r01 = r001 * (1 - tx) + r101 * tx;
  const r11 = r011 * (1 - tx) + r111 * tx;
  const r0 = r00 * (1 - ty) + r10 * ty;
  const r1 = r01 * (1 - ty) + r11 * ty;
  const outR = r0 * (1 - tz) + r1 * tz;

  // Green
  const g000 = data[i000 + 1];
  const g100 = data[i100 + 1];
  const g010 = data[i010 + 1];
  const g110 = data[i110 + 1];
  const g001 = data[i001 + 1];
  const g101 = data[i101 + 1];
  const g011 = data[i011 + 1];
  const g111 = data[i111 + 1];

  const g00 = g000 * (1 - tx) + g100 * tx;
  const g10 = g010 * (1 - tx) + g110 * tx;
  const g01 = g001 * (1 - tx) + g101 * tx;
  const g11 = g011 * (1 - tx) + g111 * tx;
  const g0 = g00 * (1 - ty) + g10 * ty;
  const g1 = g01 * (1 - ty) + g11 * ty;
  const outG = g0 * (1 - tz) + g1 * tz;

  // Blue
  const b000 = data[i000 + 2];
  const b100 = data[i100 + 2];
  const b010 = data[i010 + 2];
  const b110 = data[i110 + 2];
  const b001 = data[i001 + 2];
  const b101 = data[i101 + 2];
  const b011 = data[i011 + 2];
  const b111 = data[i111 + 2];

  const b00 = b000 * (1 - tx) + b100 * tx;
  const b10 = b010 * (1 - tx) + b110 * tx;
  const b01 = b001 * (1 - tx) + b101 * tx;
  const b11 = b011 * (1 - tx) + b111 * tx;
  const b0 = b00 * (1 - ty) + b10 * ty;
  const b1 = b01 * (1 - ty) + b11 * ty;
  const outB = b0 * (1 - tz) + b1 * tz;

  return [outR, outG, outB];
}

// ----------------------------------------------------
// Mathematical LUT Generators
// ----------------------------------------------------

// Decodes Sony S-Log3 to Linear Light
function sLog3ToLinear(v: number): number {
  if (v >= 0.171) {
    return Math.pow(10, (v - 0.42) / 0.2615) * 1.01 - 0.01;
  } else {
    return (v - 0.09) / 2.615;
  }
}

// Decodes Sony S-Log2 to Linear Light
function sLog2ToLinear(v: number): number {
  if (v >= 0.03) {
    return (Math.pow(10, (v - 0.5) / 0.354) - 0.03) / 0.97;
  } else {
    return (v - 0.03) / 0.554;
  }
}

// Rec.709 OETF (Linear to Gamma)
function linearToRec709(v: number): number {
  if (v <= 0.018) {
    return v * 4.5;
  } else {
    return 1.099 * Math.pow(v, 0.45) - 0.099;
  }
}

// Soft contrast curve (S-Curve)
function applyContrastSCurve(v: number): number {
  // Classic cubic Hermite spline
  return 3 * v * v - 2 * v * v * v;
}

// Helper to build a 3D LUT procedurally
function buildProceduralLUT(
  name: string,
  generator: (r: number, g: number, b: number) => [number, number, number],
  size = 33
): LUT3D {
  const data = new Float32Array(size * size * size * 3);
  let idx = 0;

  for (let z = 0; z < size; z++) {
    const b = z / (size - 1);
    for (let y = 0; y < size; y++) {
      const g = y / (size - 1);
      for (let x = 0; x < size; x++) {
        const r = x / (size - 1);

        const [or, og, ob] = generator(r, g, b);
        data[idx++] = Math.max(0, Math.min(1, or));
        data[idx++] = Math.max(0, Math.min(1, og));
        data[idx++] = Math.max(0, Math.min(1, ob));
      }
    }
  }

  return {
    name,
    size,
    data,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
  };
}

// 1. Sony S-Log3 to Rec.709 - High-fidelity "SLog3SGamut3.CineToLC-709TypeA.cube" simulation
export function generateSonySLog3LUT(): LUT3D {
  return buildProceduralLUT('SLog3SGamut3.CineToLC-709TypeA.cube', (r, g, b) => {
    // 1. Decode S-Log3 to Scene-Linear light
    const lr = sLog3ToLinear(r);
    const lg = sLog3ToLinear(g);
    const lb = sLog3ToLinear(b);

    // 2. High-precision SGamut3.Cine to Rec.709 Linear matrix (Sony official coefficients)
    let rLinear = lr * 1.593024 + lg * -0.518571 + lb * -0.074453;
    let gLinear = lr * -0.125134 + lg * 1.144422 + lb * -0.019287;
    let bLinear = lr * -0.038221 + lg * -0.106497 + lb * 1.144718;

    rLinear = Math.max(0, rLinear);
    gLinear = Math.max(0, gLinear);
    bLinear = Math.max(0, bLinear);

    // 3. Apply LC-709TypeA Tone Curve (with soft highlight shoulder and lifted shadows/toe)
    const applyLC709TypeACurve = (v: number) => {
      if (v <= 0) return 0.012; // Shadow lift (prevents harsh black crush)
      if (v <= 0.018) {
        return v * 4.2 + 0.012;
      }
      // Low-contrast log/gamma mapping
      let out = 1.055 * Math.pow(v, 0.43) - 0.043;
      
      // Highlight shoulder roll-off starting around 0.52 to compress super-whites gently
      if (out > 0.52) {
        const x = out - 0.52;
        out = 0.52 + 0.48 * (x / (0.38 + x));
      }
      return out;
    };

    let outR = applyLC709TypeACurve(rLinear);
    let outG = applyLC709TypeACurve(gLinear);
    let outB = applyLC709TypeACurve(bLinear);

    // 4. Color Science: Skin tone and golden tint optimization (ARRI Alexa look mimicry)
    // Enhance warm tones (yellow-orange region) to make skin tones look rich and oil-painted.
    const luma = 0.2126 * outR + 0.7152 * outG + 0.0722 * outB;
    
    // Check if the pixel color is in the skin tone hue quadrant (red-yellow)
    if (outR > outG && outG > outB) {
      const skinRatio = (outR - outB) / (outR + 0.001);
      if (skinRatio > 0.25) {
        outR *= 1.025; // Rich red/orange saturation
        outG *= 0.995; // Keeps reds clean, avoiding greenish tint
        outB *= 0.955; // Sells the warm golden hue
      }
    }

    // 5. Highlight Desaturation
    // As luminance moves above 0.6, we gradually desaturate to avoid artificial neon-looking highlights
    if (luma > 0.6) {
      const desatFactor = Math.min(1.0, (luma - 0.6) / 0.4); // 0 at 0.6, 1 at 1.0
      const blend = desatFactor * 0.45; // Up to 45% desaturation at peak brightness
      outR = outR * (1 - blend) + luma * blend;
      outG = outG * (1 - blend) + luma * blend;
      outB = outB * (1 - blend) + luma * blend;
    }

    // 6. Shadow Desaturation & Slight Cooling
    // In very deep shadows, reduce noise by desaturating and adding a subtle slate-cool tint
    if (luma < 0.12) {
      const blendShadow = ((0.12 - luma) / 0.12) * 0.25;
      outR = outR * (1 - blendShadow) + luma * blendShadow;
      outG = outG * (1 - blendShadow) + luma * blendShadow;
      outB = outB * (1 - blendShadow) + luma * blendShadow;
      outB += (0.12 - luma) * 0.03; // Slate-blue tint in darks
    }

    return [outR, outG, outB];
  });
}

// 2. Sony S-Log2 to Rec.709 (SGamut to Rec.709 linear)
export function generateSonySLog2LUT(): LUT3D {
  return buildProceduralLUT('Sony S-Log2 to Rec.709', (r, g, b) => {
    const lr = sLog2ToLinear(r);
    const lg = sLog2ToLinear(g);
    const lb = sLog2ToLinear(b);

    // SGamut -> Rec.709 Color Matrix
    let rLinear = lr * 1.4552 + lg * -0.3705 + lb * -0.0847;
    let gLinear = lr * -0.0903 + lg * 1.1219 + lb * -0.0316;
    let bLinear = lr * -0.0186 + lg * -0.0863 + lb * 1.1049;

    rLinear = Math.max(0, rLinear);
    gLinear = Math.max(0, gLinear);
    bLinear = Math.max(0, bLinear);

    let outR = linearToRec709(rLinear);
    let outG = linearToRec709(gLinear);
    let outB = linearToRec709(bLinear);

    // Add mild filmic contrast
    outR = applyContrastSCurve(outR);
    outG = applyContrastSCurve(outG);
    outB = applyContrastSCurve(outB);

    return [outR, outG, outB];
  });
}

// 3. Sony S-Cinetone profile (soft highlight roll-off, saturated skin-tones)
export function generateSonySCinetoneLUT(): LUT3D {
  return buildProceduralLUT('Sony S-Cinetone', (r, g, b) => {
    // S-Cinetone is based on Rec709 but with a custom curve
    // It desaturates shadows, keeps rich mids, and rolls off highlights gracefully.
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    // Rich midtone contrast: push r, g, b slightly based on distance to luma
    let outR = r + (r - luma) * 0.15;
    let outG = g + (g - luma) * 0.12;
    let outB = b + (b - luma) * 0.08;

    // Highlights roll-off (shoulder curve)
    const rollOff = (x: number) => {
      if (x > 0.7) {
        return 0.7 + 0.3 * Math.sin((x - 0.7) / 0.3 * (Math.PI / 2));
      }
      return x;
    };

    outR = rollOff(outR);
    outG = rollOff(outG);
    outB = rollOff(outB);

    // Desaturate deep shadows
    if (luma < 0.2) {
      const factor = luma / 0.2; // 0 to 1
      const gray = luma;
      outR = gray + (outR - gray) * factor;
      outG = gray + (outG - gray) * factor;
      outB = gray + (outB - gray) * factor;
    }

    return [outR, outG, outB];
  });
}

// 4. Cinematic Teal & Orange LUT
export function generateTealAndOrangeLUT(): LUT3D {
  return buildProceduralLUT('Cinematic Teal & Orange', (r, g, b) => {
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    // Teal & Orange highlights / shadows blending
    // Highlights: Orange shift [1.0, 0.70, 0.40]
    // Shadows: Teal shift [0.30, 0.80, 0.95]
    const highWeight = Math.pow(luma, 1.8);
    const shadowWeight = Math.pow(1 - luma, 1.8);

    const orangeR = 1.0, orangeG = 0.68, orangeB = 0.38;
    const tealR = 0.22, tealG = 0.72, tealB = 0.88;

    let outR = r + (orangeR - r) * highWeight * 0.25 + (tealR - r) * shadowWeight * 0.15;
    let outG = g + (orangeG - g) * highWeight * 0.15 + (tealG - g) * shadowWeight * 0.15;
    let outB = b + (orangeB - b) * highWeight * 0.05 + (tealB - b) * shadowWeight * 0.25;

    // Boost overall contrast slightly
    outR = applyContrastSCurve(outR);
    outG = applyContrastSCurve(outG);
    outB = applyContrastSCurve(outB);

    return [outR, outG, outB];
  });
}

// 5. Warm Vintage Film LUT
export function generateWarmVintageLUT(): LUT3D {
  return buildProceduralLUT('Warm Vintage Film', (r, g, b) => {
    // Lift blacks, compress highlights, warm tint
    let outR = r * 0.88 + 0.06;
    let outG = g * 0.84 + 0.05;
    let outB = b * 0.78 + 0.04;

    // S-curve contrast
    outR = applyContrastSCurve(outR);
    outG = applyContrastSCurve(outG);
    outB = applyContrastSCurve(outB);

    // Warm highlights
    const luma = 0.299 * outR + 0.587 * outG + 0.114 * outB;
    if (luma > 0.5) {
      const f = (luma - 0.5) * 0.2;
      outR += f;
      outG += f * 0.5;
      outB -= f * 0.3;
    }

    return [outR, outG, outB];
  });
}

// 6. Cyberpunk Matrix Green LUT
export function generateMatrixGreenLUT(): LUT3D {
  return buildProceduralLUT('Matrix Cyberpunk Green', (r, g, b) => {
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    // Desaturate and push strong green tint in shadows and midtones, keep highlights neutral
    let outR = luma * 0.6;
    let outG = luma * 1.15;
    let outB = luma * 0.7;

    // Blend back some original color based on luminance
    outR = outR * (1 - luma) + r * luma;
    outG = outG * (1 - luma) + g * luma;
    outB = outB * (1 - luma) + b * luma;

    return [outR, outG, outB];
  });
}

// Procedural LUT factory
export function getPresetLUTData(id: string): LUT3D | undefined {
  switch (id) {
    case 'sony-slog3':
      return generateSonySLog3LUT();
    case 'sony-slog2':
      return generateSonySLog2LUT();
    case 'sony-scinetone':
      return generateSonySCinetoneLUT();
    case 'teal-orange':
      return generateTealAndOrangeLUT();
    case 'warm-vintage':
      return generateWarmVintageLUT();
    case 'matrix-green':
      return generateMatrixGreenLUT();
    default:
      return undefined;
  }
}

// Pre-bakes Slider Adjustments + Base LUT into a single consolidated .cube file text format
export function generateCombinedLUTText(
  baseLUT: LUT3D | null | undefined,
  sliders: {
    exposure: number;
    brightness: number;
    contrast: number;
    saturation: number;
    temperature: number;
    tint: number;
  },
  size = 33
): string {
  let text = `# Created by Sony LUT Web Video Editor\n# Combined Color Grading\nLUT_3D_SIZE ${size}\n`;

  const { exposure, brightness, contrast, saturation, temperature, tint } = sliders;
  const lutSizeSq = size * size;

  for (let z = 0; z < size; z++) {
    const b_raw = z / (size - 1);
    for (let y = 0; y < size; y++) {
      const g_raw = y / (size - 1);
      for (let x = 0; x < size; x++) {
        const r_raw = x / (size - 1);

        // 1. Apply adjustments to grid coordinate (Pre-LUT grading)
        let r = r_raw;
        let g = g_raw;
        let b = b_raw;

        // Exposure
        if (exposure !== 0) {
          const factor = Math.pow(2, exposure);
          r *= factor; g *= factor; b *= factor;
        }
        // Brightness
        if (brightness !== 0) {
          r += brightness;
          g += brightness;
          b += brightness;
        }
        // Contrast
        if (contrast !== 1) {
          r = (r - 0.5) * contrast + 0.5;
          g = (g - 0.5) * contrast + 0.5;
          b = (b - 0.5) * contrast + 0.5;
        }
        // Temperature / Tint
        if (temperature !== 0 || tint !== 0) {
          r += temperature * 0.1;
          g += tint * 0.05;
          b -= temperature * 0.1;
        }
        // Saturation
        if (saturation !== 1) {
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          r = gray + (r - gray) * saturation;
          g = gray + (g - gray) * saturation;
          b = gray + (b - gray) * saturation;
        }

        // Clamp pre-LUT
        if (r < 0) r = 0; else if (r > 1) r = 1;
        if (g < 0) g = 0; else if (g > 1) g = 1;
        if (b < 0) b = 0; else if (b > 1) b = 1;

        // 2. Map through base LUT
        let outR = r;
        let outG = g;
        let outB = b;

        if (baseLUT) {
          const lookup = applyLUT3DDirect(r, g, b, baseLUT);
          outR = lookup[0];
          outG = lookup[1];
          outB = lookup[2];
        }

        // Clamp final output
        if (outR < 0) outR = 0; else if (outR > 1) outR = 1;
        if (outG < 0) outG = 0; else if (outG > 1) outG = 1;
        if (outB < 0) outB = 0; else if (outB > 1) outB = 1;

        text += `${outR.toFixed(6)} ${outG.toFixed(6)} ${outB.toFixed(6)}\n`;
      }
    }
  }

  return text;
}
