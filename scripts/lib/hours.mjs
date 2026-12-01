/**
 * "Open late" from an OpenStreetMap `opening_hours` value (scripts/build-vibe.mjs): true when the
 * place closes after midnight at least one day ("18:00-02:00", "17:00-26:00"), is open around the
 * clock ("24/7", "00:00-24:00"), or opens in the evening with no closing time ("22:00+").
 * Closing at midnight exactly is not late. Values it cannot read count as not late.
 */
const RANGE = /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})(\+?)|(\d{1,2}):(\d{2})\+/g;

export function opensLate(hours) {
  if (typeof hours !== 'string' || !hours.trim()) return false;
  const value = hours.toLowerCase();
  if (value.includes('24/7')) return true;
  for (const rule of value.split(';')) {
    if (/\b(off|closed)\b/.test(rule)) continue;
    for (const match of rule.matchAll(RANGE)) {
      if (match[6] !== undefined) {
        // "22:00+": open end, from the evening on.
        if (Number(match[6]) >= 20) return true;
        continue;
      }
      const start = Number(match[1]) * 60 + Number(match[2]);
      const end = Number(match[3]) * 60 + Number(match[4]);
      if (end > 24 * 60) return true; // "17:00-26:00"
      if (start === 0 && end === 24 * 60) return true; // around the clock
      if (end < start && end > 0) return true; // "18:00-02:00"
      if (match[5] && start >= 20 * 60) return true; // "22:00-02:00+"
    }
  }
  return false;
}
