# UN Voting Alignment Dashboard

An interactive, client-side dashboard for comparing how UN member states vote alongside the **United States**, **China**, and **Russia** across 879 post-Cold War (1992–2026) UN General Assembly security and defense resolutions.

## Features

- **Country & Period Filtering:** Search across 196 countries/entities (with common aliases) and filter by decade or custom year range.
- **Alignment Summary & Trends:** View overall alignment verdicts, great-power comparison cards, and interactive annual trend charts (combined or 3-panel view).
- **Resolution Explorer:** Search and filter individual resolutions by keyword, year, vote, or similarity, with links to official UN Digital Library records.

## Methodology & Data Source

Data comes from United Nations General Assembly roll-call voting records (`1945–2026`), filtered for post-Cold War (`1992–2026`) resolutions whose title, agenda item, or subjects match security and defense keywords (`military`, `arms`, `defense/defence`, `security`, `weapon`, `nuclear`, `intervention`, `missile`, `peace`; excluding `food security`).

### Alignment Scoring

For each resolution where **both** the selected country and a great power cast a substantive vote (`Yes`, `No`, or `Abstain`):
- **1.0 (Agree):** Identical vote (`Yes/Yes`, `No/No`, or `Abstain/Abstain`)
- **0.5 (Partial):** One abstained while the other voted `Yes` or `No`
- **0.0 (Opposed):** `Yes` vs. `No`

Non-voting (`X`) and resolutions prior to UN membership are excluded from both the numerator and denominator:

```text
Average Alignment (%) = [ (Agree × 1.0 + Partial × 0.5 + Opposed × 0.0) / Total Shared Substantive Votes ] × 100
```

- **Period Average (Summary Banner & Cards):** Computed across all shared substantive votes in the selected year range so every resolution carries equal weight.
- **Annual Average (Trend Chart):** Uses the same formula grouped by calendar year.
- **Primary Alignment:** Highlights the great power with the highest period average (excluding the country itself when viewing the US, China, or Russia), breaking ties by total shared votes.

## Disclaimer

This dashboard is intended for observational and exploratory purposes only. UN General Assembly voting alignment is not a definitive indicator that a country is formally, militarily, or politically aligned with any particular great power. Many UNGA resolutions pass by broad international consensus or reflect regional, multilateral, and issue-specific positions rather than bilateral alliances, and non-binding roll-call votes do not capture defense treaties, trade partnerships, or broader diplomatic relationships.

## Usage

- **View the dashboard:** Open `docs/index.html` in any browser (or serve the `docs/` directory via GitHub Pages). No backend server is required.
- **Rebuild the dataset:** Place the UN GA voting CSV (`2026_10_15_votes_ga.csv`) in the project root and run:
  ```bash
  python3 build_data.py
  ```
  This regenerates `docs/data.js` using `pandas`.
