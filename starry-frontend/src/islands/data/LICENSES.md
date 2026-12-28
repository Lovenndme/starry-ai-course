# Subject Archipelago Open-Source & Simulation Attribution

1. **PhET Interactive Simulations** (External Simulation Default for Physics & Chemistry)
   - Source: University of Colorado Boulder, https://phet.colorado.edu
   - License: CC BY 4.0 / CC BY-NC 4.0 (Free for educational, classroom, and non-commercial prototype use with attribution; commercial paid products require a PhET commercial license or switching the adapter to NOBOOK Open Platform).
   - Usage: Official Simplified Chinese (`zh_CN`) HTML5 virtual labs embedded via `iframe` in `src/islands/lab-provider.js`.

2. **NOBOOK Open Platform Adapter** (Commercial Switch Ready)
   - Source: https://open.nobook.com
   - Usage: `src/islands/lab-provider.js` exposes `window.__STARRY_LAB_PROVIDER__` so once an official NOBOOK `appKey`/`appSecret` partnership is configured on the backend, Physics & Chemistry switch seamlessly to native NOBOOK virtual labs without UI changes.

3. **Periodic Table JSON** (`Bowserinator/Periodic-Table-JSON`)
   - Source: https://github.com/Bowserinator/Periodic-Table-JSON
   - License: MIT License
   - Usage: Complete 118-element atomic properties, shell configurations, and periodic table layout (`elements.json`).

4. **Chinese Poetry** (`chinese-poetry/chinese-poetry`)
   - Source: https://github.com/chinese-poetry/chinese-poetry
   - License: MIT License (public domain classical Chinese poems)
   - Usage: 7,445 simplified Tang/Song and K12 classical verses powering the Language Academy Flying-Flower and Poetry Solitaire arena (`poems.json`).
