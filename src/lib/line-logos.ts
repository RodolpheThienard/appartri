/**
 * Line logos of the metro / RER / tram criterion, drawn in CSS (no image): metro a circle, RER a
 * rounded square, tram a pill, in each line's official colors. Colors: Île-de-France Mobilités open
 * data, “référentiel des lignes” (colourweb_hexa, textcolourweb_hexa), Licence Mobilités; Bordeaux:
 * TBM GTFS (route_color, route_text_color).
 */
import { lineMode, lineName, type StationLine } from './stations';

/** Background and text color of each line. */
export const LINE_COLORS: Record<StationLine, [string, string]> = {
  'm1': ['#ffbe00', '#000000'],
  'm2': ['#0055c8', '#ffffff'],
  'm3': ['#6e6e00', '#ffffff'],
  'm3b': ['#82c8e6', '#000000'],
  'm4': ['#a0006e', '#ffffff'],
  'm5': ['#ff5a00', '#000000'],
  'm6': ['#82dc73', '#000000'],
  'm7': ['#ff82b4', '#000000'],
  'm7b': ['#82dc73', '#000000'],
  'm8': ['#d282be', '#000000'],
  'm9': ['#d2d200', '#000000'],
  'm10': ['#dc9600', '#000000'],
  'm11': ['#6e491e', '#ffffff'],
  'm12': ['#00643c', '#ffffff'],
  'm13': ['#82c8e6', '#000000'],
  'm14': ['#640082', '#ffffff'],
  'rer-a': ['#ff1400', '#ffffff'],
  'rer-b': ['#3c91dc', '#ffffff'],
  'rer-c': ['#ffbe00', '#000000'],
  'rer-d': ['#00643c', '#ffffff'],
  'rer-e': ['#a0006e', '#ffffff'],
  't1': ['#0055c8', '#ffffff'],
  't2': ['#a0006e', '#ffffff'],
  't3a': ['#ff5a00', '#000000'],
  't3b': ['#00643c', '#ffffff'],
  't4': ['#dc9600', '#000000'],
  't5': ['#640082', '#ffffff'],
  't6': ['#ff1400', '#ffffff'],
  't7': ['#6e491e', '#ffffff'],
  't8': ['#6e6e00', '#ffffff'],
  't9': ['#3c91dc', '#ffffff'],
  't10': ['#6e6e00', '#ffffff'],
  't11': ['#ff5a00', '#000000'],
  't12': ['#a50034', '#ffffff'],
  't13': ['#6e491e', '#ffffff'],
  't14': ['#00a092', '#ffffff'],
  'bdx-ta': ['#831f82', '#ffffff'],
  'bdx-tb': ['#e50040', '#ffffff'],
  'bdx-tc': ['#d35098', '#ffffff'],
  'bdx-td': ['#9262a3', '#ffffff'],
  'bdx-te': ['#967651', '#ffffff'],
  'bdx-tf': ['#f08700', '#ffffff'],
};

/** A line's logo: `<span class="line-logo metro">14</span>`, colored. */
export function lineLogo(doc: Document, line: StationLine): HTMLSpanElement {
  const logo = doc.createElement('span');
  const mode = lineMode(line);
  logo.className = `line-logo ${mode}`;
  const [background, color] = LINE_COLORS[line];
  logo.style.setProperty('--line-bg', background);
  logo.style.setProperty('--line-fg', color);
  const name = lineName(line);
  // "3bis": the bis written small, as on the network.
  if (name.endsWith('bis')) logo.append(name.slice(0, -3), Object.assign(doc.createElement('small'), { textContent: 'bis' }));
  else logo.textContent = name;
  logo.title = name;
  return logo;
}

/** Logo styles, shared by the settings page and the badges (shadow root). */
export const LINE_LOGO_STYLE = `
.line-logo {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  min-width: 20px; height: 20px; padding: 0 3px; box-sizing: border-box;
  background: var(--line-bg); color: var(--line-fg);
  font-weight: 800; font-size: 11px; line-height: 1; letter-spacing: -0.02em; vertical-align: middle;
}
.line-logo small { font-size: 7px; font-weight: 800; margin-left: 0.5px; align-self: flex-start; margin-top: 3px; }
.line-logo.metro { border-radius: 50%; }
.line-logo.rer { border-radius: 5px; }
.line-logo.tram { border-radius: 999px; padding: 0 6px; min-width: 26px; }
`;
