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

const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const DAY = '(?:mo|tu|we|th|fr|sa|su)';
/** A rule that starts with days only: "Mo,We,Sa", "Tu-Su", "Mo-Fr,Su", then times or "off". */
const DAY_RULE = new RegExp(`^(${DAY}(?:\\s*[-,]\\s*${DAY})*)(?:\\s+(.*))?$`);

/**
 * Days a market is held, from an OpenStreetMap `opening_hours` value (scripts/build-shops.mjs):
 * a 7-bit mask, bit 0 Monday … bit 6 Sunday; 0 when unknown. Reads simple forms only
 * ("We,Sa 07:00-13:30", "Tu,Fr 08:00-13:00; Su 08:00-14:00", "Mo-Sa", "24/7"); a rule it cannot
 * read (months, weeks of the month "We[1]", holidays) is skipped, an "off" rule removes its days.
 */
export function marketDays(hours) {
  if (typeof hours !== 'string' || !hours.trim()) return 0;
  const value = hours.toLowerCase().trim();
  if (value === '24/7') return 127;
  let mask = 0;
  // Rules: ";", or ", " before days (a frequent mistake: "Tu 07:00-14:00, Sa 11:00-19:00").
  for (const raw of value.split(/;|,\s+(?=(?:mo|tu|we|th|fr|sa|su)\b)/)) {
    const rule = raw.trim();
    const match = DAY_RULE.exec(rule);
    if (!match) continue;
    const rest = match[2] ?? '';
    // Anything but times (or "off") after the days: a selector we do not read.
    if (rest && !/^(off|closed|\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}(\s*,\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})*)$/.test(rest)) continue;
    let days = 0;
    for (const part of match[1].split(',')) {
      const [from, to] = part.split('-').map((d) => DAYS.indexOf(d.trim()));
      if (to === undefined) days |= 1 << from;
      else for (let d = from; ; d = (d + 1) % 7) {
        days |= 1 << d;
        if (d === to) break;
      }
    }
    mask = /^(off|closed)$/.test(rest) ? mask & ~days : mask | days;
  }
  return mask;
}
