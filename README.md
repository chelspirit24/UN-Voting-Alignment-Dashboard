# UN Voting Alignment Dashboard

An interactive, client-side dashboard for comparing how UN member states vote alongside the **United States**, **China**, and **Russia** across 879 post-Cold War (1992–2026) UN General Assembly security and defense resolutions.

## Features

- **Country & Period Filtering:** Search across 196 countries/entities (with common aliases) and filter by decade or custom year range.
- **Alignment Summary & Trends:** View overall alignment verdicts, great-power comparison cards, and interactive annual trend charts (combined or 3-panel view).
- **Resolution Explorer:** Search and filter individual resolutions by keyword, year, vote, or similarity, with links to official UN Digital Library records.

## Methodology

Resolutions are filtered from UN General Assembly roll-call voting records (`1992–2026`) using security and defense keywords (`military`, `arms`, `defense/defence`, `security`, `weapon`, `nuclear`, `intervention`, `missile`, `peace`, excluding `food security`).

For each resolution where both countries cast a substantive vote (`Yes`, `No`, or `Abstain`):
- **1.0 (Agree):** Identical vote
- **0.5 (Partial):** One abstained while the other voted `Yes` or `No`
- **0.0 (Opposed):** `Yes` vs. `No`

Non-votes and pre-membership years are excluded from averages.

## Usage

- **View the dashboard:** Open `docs/index.html` in any browser (or serve the `docs/` directory via GitHub Pages). No backend server is required.
- **Rebuild the dataset:** Place the UN GA voting CSV (`2026_10_15_votes_ga.csv`) in the project root and run:
  ```bash
  python3 build_data.py
  ```
  This regenerates `docs/data.js` using `pandas`.
