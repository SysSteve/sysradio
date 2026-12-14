import { hslToHex } from './color';

export type Scheme = 'light' | 'dark';

export interface SleevePalette {
  sleeve: string;
  onSleeve: string;
  onSleeveMuted: string;
  sleeveLine: string;
}

export interface StagePalette {
  bg: string;
  text: string;
  muted: string;
  wave: string;
}

const NEUTRAL: Record<Scheme, SleevePalette> = {
  dark: { sleeve: '#252831', onSleeve: '#f1f1f4', onSleeveMuted: '#a9aab4', sleeveLine: '#a9aab4' },
  light: {
    sleeve: '#e8e9ed',
    onSleeve: '#15161a',
    onSleeveMuted: '#54555e',
    sleeveLine: '#54555e',
  },
};

/**
 * Sleeve colours follow the logo hue; muted text and outline share one tone
 * (lightness chosen so 4.5:1 and 3:1 hold for every hue).
 */
export function sleevePalette(hue: number | null, scheme: Scheme): SleevePalette {
  if (hue === null) return NEUTRAL[scheme];
  if (scheme === 'dark') {
    const muted = hslToHex(hue, 30, 79);
    return {
      sleeve: hslToHex(hue, 46, 17),
      onSleeve: hslToHex(hue, 30, 96),
      onSleeveMuted: muted,
      sleeveLine: muted,
    };
  }
  const muted = hslToHex(hue, 28, 31);
  return {
    sleeve: hslToHex(hue, 58, 92),
    onSleeve: hslToHex(hue, 45, 11),
    onSleeveMuted: muted,
    sleeveLine: muted,
  };
}

/** Stage (full-screen player) colours; without a hue the stage is grey. */
export function stagePalette(hue: number | null): StagePalette {
  const h = hue ?? 0;
  const k = hue === null ? 0 : 1;
  return {
    bg: hslToHex(h, 38 * k, 5.5),
    text: hslToHex(h, 14 * k, 71),
    muted: hslToHex(h, 11 * k, 59),
    wave: hslToHex(h, 52 * k, 58),
  };
}

export function sleeveVars(hue: number | null): Record<string, string> {
  const light = sleevePalette(hue, 'light');
  const dark = sleevePalette(hue, 'dark');
  const stage = stagePalette(hue);
  return {
    '--sleeve-light': light.sleeve,
    '--on-sleeve-light': light.onSleeve,
    '--on-sleeve-muted-light': light.onSleeveMuted,
    '--sleeve-line-light': light.sleeveLine,
    '--sleeve-dark': dark.sleeve,
    '--on-sleeve-dark': dark.onSleeve,
    '--on-sleeve-muted-dark': dark.onSleeveMuted,
    '--sleeve-line-dark': dark.sleeveLine,
    '--stage-bg': stage.bg,
    '--stage-text': stage.text,
    '--stage-muted': stage.muted,
    '--stage-wave': stage.wave,
  };
}
