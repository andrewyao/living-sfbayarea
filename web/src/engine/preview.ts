/** Season and weather chips replace the live sky. A partial overlay left rain, haze and the masthead on the real storm. */
export type Preview = 'spring' | 'summer' | 'autumn' | 'snow' | 'rain' | 'fog';

const dry = { precipMmH: 0, rainMmH: 0, snowMmH: 0, snowDepthM: 0 };

export const PREVIEW: Record<Preview, Record<string, string | number>> = {
  spring: { wx: 'clear', text: 'Clear', cloud: 0.25, visibilityM: 20000, tempC: 14, ...dry },
  summer: { wx: 'clear', text: 'Clear', cloud: 0.2, visibilityM: 24000, tempC: 22, ...dry },
  autumn: { wx: 'clear', text: 'Clear', cloud: 0.2, visibilityM: 20000, tempC: 13, ...dry },
  snow: { wx: 'snow', text: 'Snow', snowMmH: 3, precipMmH: 2, rainMmH: 0, cloud: 0.72, visibilityM: 11000, snowDepthM: 0.15, tempC: -3, windMps: 5 },
  rain: { wx: 'rain', text: 'Rain', precipMmH: 5, rainMmH: 5, snowMmH: 0, snowDepthM: 0, cloud: 1, visibilityM: 8000, tempC: 11, windMps: 7 },
  fog: { wx: 'fog', text: 'Fog', visibilityM: 700, cloud: 1, tempC: 8, windMps: 1, ...dry },
};

/** month (0-based) and day of the solstice or equinox each season shows; rain and fog keep today */
const SUN_DAY: Partial<Record<Preview, [number, number]>> = { spring: [2, 20], summer: [5, 21], autumn: [8, 22], snow: [11, 21] };

/** The sun of the previewed season at the same hour, so shadows and light change across the whole city, not only its trees. */
export function seasonSun(t: number, preview: Preview | null | undefined): number {
  const md = preview ? SUN_DAY[preview] : undefined; if (!md) return t;
  const d = new Date(t), y = d.getUTCFullYear();
  return Date.UTC(y, md[0], md[1]) + (t - Date.UTC(y, d.getUTCMonth(), d.getUTCDate()));
}

export function withPreview<T extends Record<string, any>>(live: T | undefined, preview: Preview | null | undefined): T | (T & Record<string, string | number>) | Record<string, string | number> | undefined {
  if (!preview) return live;
  return { ...(live ?? {}), ...PREVIEW[preview] };
}
