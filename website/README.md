# appartri.unimplemented.fr

Presentation website of [Appartri](https://github.com/RodolpheThienard/appartri), the browser extension that scores apartment listings on what the portals don't show.

Static HTML / CSS / a little JavaScript, no build step, served by GitHub Pages with the custom domain in [`CNAME`](CNAME).

| Page | Content |
|---|---|
| `/` | What the extension does, how it works, what comes next, install |
| `/feedback/` | Idea or bug form; opens a prefilled issue on the **extension repository** (issues are not used on this one). The extension opens it as `/feedback/?type=idea\|bug&version=…&browser=…` |
| `/privacy/` | What the extension stores and sends |

English is in the HTML; French is in [`assets/i18n.js`](assets/i18n.js) (keys `data-i18n`, long pages use `data-lang` blocks). Font: Space Grotesk (SIL OFL, [`assets/fonts/OFL.txt`](assets/fonts/OFL.txt)).

The source lives in the extension repository (`website/`) and is published here with:

```bash
git subtree push --prefix website website main
```
