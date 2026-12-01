# appartri.unimplemented.fr

Presentation website of Appartri, the browser extension that scores apartment listings on what the portals don't show.

Static HTML / CSS / a little JavaScript, no build step, served by GitHub Pages with the custom domain in [`CNAME`](CNAME).

| Page | Content |
|---|---|
| `/` | What the extension does, how it works, what comes next, install |
| `/feedback/` | Idea or bug form; opens a prefilled issue on this repository (issue forms in `.github/ISSUE_TEMPLATE/`). The extension opens it as `/feedback/?type=idea\|bug&version=…&browser=…` |
| `/privacy/` | What the extension stores and sends |

English is in the HTML; French is in [`assets/i18n.js`](assets/i18n.js) (keys `data-i18n`, long pages use `data-lang` blocks). Font: Space Grotesk (SIL OFL, [`assets/fonts/OFL.txt`](assets/fonts/OFL.txt)).

Source: `website/` on `main`; served by GitHub Pages from the `gh-pages` branch of the same repository. To publish the site after changing it (committed on `main`):

```bash
npm run site:publish   # git subtree push --prefix website origin gh-pages
```
