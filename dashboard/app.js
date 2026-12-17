(() => {
  "use strict";

  const DATA = window.UN_VOTING_DATA;
  if (!DATA) {
    document.body.innerHTML =
      '<div style="padding:40px;font-family:sans-serif;"><h2>Missing data.js</h2><p>Run <code>python build_data.py</code> to generate <code>dashboard/data.js</code>.</p></div>';
    return;
  }

  const COUNTRIES = DATA.countries;
  const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c, idx) => [c.code, { ...c, index: idx }]));
  const GREAT_POWERS = DATA.greatPowers;
  const GP_BY_CODE = new Map(GREAT_POWERS.map((gp) => [gp.code, gp]));
  const RESOLUTIONS = DATA.resolutions;
  const VOTES = DATA.votes;

  // Precompute lowercase searchable text per resolution for instant filtering
  const RES_SEARCH_INDEX = RESOLUTIONS.map((r) =>
    `${r.r} ${r.t} ${r.a} ${r.sub} ${r.d}`.toLowerCase()
  );

  // Dashboard state
  const state = {
    targetCode: COUNTRY_BY_CODE.has("CAN") ? "CAN" : COUNTRIES[0].code,
    startYear: DATA.meta.yearMin,
    endYear: DATA.meta.yearMax,
    chartLayout: "combined", // 'combined' | 'panels'
    visibleGPs: new Set(GREAT_POWERS.map((gp) => gp.code)),
    // Explorer filters
    searchQuery: "",
    filterGP: "USA",
    filterYear: "ALL",
    filterRelation: "ALL",
    filterTargetVote: "ALL",
    sortOrder: "NEWEST",
    page: 1,
    pageSize: 25,
    expandedResId: null,
    // Combobox state
    activeSuggestionIdx: -1,
    currentMatches: [],
  };

  // DOM references
  const els = {
    metaResCount: document.getElementById("meta-res-count"),
    countryInput: document.getElementById("country-input"),
    clearCountryBtn: document.getElementById("clear-country-btn"),
    suggestionsList: document.getElementById("country-suggestions"),
    quickChips: Array.from(document.querySelectorAll(".chip")),
    presetBtns: Array.from(document.querySelectorAll(".preset-btn")),
    startYearSelect: document.getElementById("start-year-select"),
    endYearSelect: document.getElementById("end-year-select"),

    verdictBanner: document.getElementById("verdict-banner"),
    verdictTag: document.getElementById("verdict-tag"),
    verdictHeadline: document.getElementById("verdict-headline"),
    verdictDetail: document.getElementById("verdict-detail"),
    verdictSecondary: document.getElementById("verdict-secondary"),
    verdictStatBox: document.getElementById("verdict-stat-box"),
    verdictPct: document.getElementById("verdict-pct"),
    verdictStatLabel: document.getElementById("verdict-stat-label"),

    gpCardsGrid: document.getElementById("gp-cards-grid"),

    chartTitle: document.getElementById("chart-title"),
    chartSubtitle: document.getElementById("chart-subtitle"),
    viewCombinedBtn: document.getElementById("view-combined-btn"),
    viewPanelsBtn: document.getElementById("view-panels-btn"),
    chartLegend: document.getElementById("chart-legend"),
    chartContainer: document.getElementById("chart-container"),
    tooltip: document.getElementById("chart-tooltip"),

    explorerYearRange: document.getElementById("explorer-year-range"),
    explorerCountryName: document.getElementById("explorer-country-name"),
    explorerGpLabel: document.getElementById("explorer-gp-label"),
    resSearchInput: document.getElementById("res-search-input"),
    filterGP: document.getElementById("filter-gp"),
    filterYear: document.getElementById("filter-year"),
    filterRelation: document.getElementById("filter-relation"),
    filterTargetVote: document.getElementById("filter-target-vote"),
    filterSort: document.getElementById("filter-sort"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    explorerStatsStrip: document.getElementById("explorer-stats-strip"),
    resTableHead: document.getElementById("res-table-head"),
    resTableBody: document.getElementById("res-table-body"),
    pageInfo: document.getElementById("page-info"),
    pageNum: document.getElementById("page-num"),
    pageSizeSelect: document.getElementById("page-size-select"),
    prevPageBtn: document.getElementById("prev-page-btn"),
    nextPageBtn: document.getElementById("next-page-btn"),
  };

  // ---------- Core Scoring & Helpers ----------

  function isSubstantive(v) {
    return v === "Y" || v === "N" || v === "A";
  }

  /**
   * Exact scoring formula from un_interactive.ipynb:
   * - Same substantive vote (Y/N/A): 1.0
   * - One Abstain, one Yes/No: 0.5
   * - Yes vs No: 0.0
   * - Non-voting ('X') or missing ('.'): null
   */
  function scoreVotes(v1, v2) {
    if (!isSubstantive(v1) || !isSubstantive(v2)) return null;
    if (v1 === v2) return 1.0;
    if (v1 === "A" || v2 === "A") return 0.5;
    return 0.0;
  }

  function voteLabel(v) {
    switch (v) {
      case "Y": return "Yes";
      case "N": return "No";
      case "A": return "Abstain";
      case "X": return "Non-Voting";
      default: return "Not Member";
    }
  }

  function voteShort(v) {
    switch (v) {
      case "Y": return "Yes";
      case "N": return "No";
      case "A": return "Abstain";
      case "X": return "No Vote";
      default: return "—";
    }
  }

  function voteClass(v) {
    if (v === "Y" || v === "N" || v === "A" || v === "X") return `vote-${v}`;
    return "vote-dot";
  }

  function simInfo(score) {
    if (score === 1.0) return { label: "✓ Agree", cls: "sim-agree", pillCls: "pill-agree", text: "1.0 · Agree" };
    if (score === 0.5) return { label: "≈ Partial", cls: "sim-partial", pillCls: "pill-partial", text: "0.5 · Partial" };
    if (score === 0.0) return { label: "✕ Opposed", cls: "sim-opposed", pillCls: "pill-oppose", text: "0.0 · Opposed" };
    return { label: "—", cls: "sim-na", pillCls: "vote-X", text: "N/A" };
  }

  function pct(val) {
    return val === null || Number.isNaN(val) ? "N/A" : `${(val * 100).toFixed(1)}%`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------- Country Search & Autocomplete ----------

  function searchCountries(query) {
    const q = query.trim().toLowerCase();
    if (!q) {
      return COUNTRIES.slice(0, 15).map((c) => ({ country: c, matchedAlias: null, rank: 0 }));
    }

    const scored = [];
    for (const c of COUNTRIES) {
      const nameL = c.name.toLowerCase();
      const codeL = c.code.toLowerCase();
      const officialL = c.officialName.toLowerCase();

      let rank = null;
      let matchedAlias = null;

      if (nameL === q || codeL === q) {
        rank = 0;
      } else if (nameL.startsWith(q)) {
        rank = 1;
      } else if (codeL.startsWith(q)) {
        rank = 2;
      } else {
        // Check aliases for exact/prefix match
        for (const alias of c.aliases) {
          const aL = alias.toLowerCase();
          if (aL === q) {
            rank = 0.5;
            matchedAlias = alias;
            break;
          } else if (aL.startsWith(q)) {
            rank = Math.min(rank ?? 99, 1.5);
            matchedAlias = matchedAlias || alias;
          }
        }
        if (rank === null) {
          if (nameL.includes(` ${q}`) || nameL.includes(`(${q}`)) {
            rank = 3;
          } else if (nameL.includes(q)) {
            rank = 4;
          } else if (officialL.includes(q)) {
            rank = 5;
            matchedAlias = c.officialName;
          } else {
            for (const alias of c.aliases) {
              if (alias.toLowerCase().includes(q)) {
                rank = 6;
                matchedAlias = alias;
                break;
              }
            }
          }
        }
      }

      if (rank !== null) {
        scored.push({ country: c, matchedAlias, rank });
      }
    }

    scored.sort((a, b) => a.rank - b.rank || a.country.name.localeCompare(b.country.name));
    return scored.slice(0, 18);
  }

  function renderSuggestions(matches) {
    state.currentMatches = matches;
    state.activeSuggestionIdx = matches.length > 0 ? 0 : -1;

    if (matches.length === 0) {
      els.suggestionsList.innerHTML =
        '<li class="suggestion-empty">No matching UN member state found. Try another spelling or ISO code.</li>';
      els.suggestionsList.hidden = false;
      els.countryInput.setAttribute("aria-expanded", "true");
      return;
    }

    els.suggestionsList.innerHTML = matches
      .map((m, idx) => {
        const c = m.country;
        const years = c.firstYear && c.lastYear ? `${c.firstYear}–${c.lastYear}` : "No votes";
        const sub = m.matchedAlias
          ? `Also known as ${escapeHtml(m.matchedAlias)} · ${years}`
          : `${years} · ${c.activeVotes.toLocaleString()} votes`;
        return `
          <li class="suggestion-item ${idx === 0 ? "active" : ""}" role="option" data-code="${c.code}" data-idx="${idx}">
            <div class="suggestion-main">
              <span class="suggestion-name">${escapeHtml(c.name)}</span>
              <span class="suggestion-alias">${sub}</span>
            </div>
            <span class="suggestion-code">${c.code}</span>
          </li>
        `;
      })
      .join("");

    els.suggestionsList.hidden = false;
    els.countryInput.setAttribute("aria-expanded", "true");
  }

  function closeSuggestions() {
    els.suggestionsList.hidden = true;
    els.countryInput.setAttribute("aria-expanded", "false");
    state.activeSuggestionIdx = -1;
  }

  function selectCountry(code) {
    if (!COUNTRY_BY_CODE.has(code)) return;
    state.targetCode = code;
    state.page = 1;
    state.expandedResId = null;
    const c = COUNTRY_BY_CODE.get(code);
    els.countryInput.value = c.name;
    closeSuggestions();
    updateQuickChips();
    renderAll();
  }

  function updateQuickChips() {
    els.quickChips.forEach((chip) => {
      chip.classList.toggle("selected", chip.dataset.code === state.targetCode);
    });
  }

  // ---------- Analytics Computation ----------

  function computeAnalytics() {
    const target = COUNTRY_BY_CODE.get(state.targetCode);
    const tIdx = target.index;

    const gpStats = {};
    const yearBuckets = new Map(); // year -> { count, targetActive, gpSums: {}, gpCounts: {} }

    for (const gp of GREAT_POWERS) {
      gpStats[gp.code] = {
        gp,
        sum: 0,
        shared: 0,
        agree: 0,
        partial: 0,
        opposed: 0,
        avg: null,
        isSelf: gp.code === target.code,
      };
    }

    const inRangeIndices = [];
    for (let i = 0; i < RESOLUTIONS.length; i++) {
      const r = RESOLUTIONS[i];
      if (r.y < state.startYear || r.y > state.endYear) continue;
      inRangeIndices.push(i);

      const vStr = VOTES[i];
      const tv = vStr[tIdx];

      let yb = yearBuckets.get(r.y);
      if (!yb) {
        yb = { year: r.y, totalRes: 0, gpSum: {}, gpCount: {} };
        for (const gp of GREAT_POWERS) {
          yb.gpSum[gp.code] = 0;
          yb.gpCount[gp.code] = 0;
        }
        yearBuckets.set(r.y, yb);
      }
      yb.totalRes += 1;

      for (const gp of GREAT_POWERS) {
        const gv = vStr[gp.index];
        const s = scoreVotes(tv, gv);
        if (s !== null) {
          const st = gpStats[gp.code];
          st.sum += s;
          st.shared += 1;
          if (s === 1.0) st.agree += 1;
          else if (s === 0.5) st.partial += 1;
          else st.opposed += 1;

          yb.gpSum[gp.code] += s;
          yb.gpCount[gp.code] += 1;
        }
      }
    }

    for (const gp of GREAT_POWERS) {
      const st = gpStats[gp.code];
      st.avg = st.shared > 0 ? st.sum / st.shared : null;
    }

    // Build chronological annual average series
    const yearsSorted = Array.from(yearBuckets.keys()).sort((a, b) => a - b);
    const annualSeries = yearsSorted.map((year) => {
      const yb = yearBuckets.get(year);
      const raw = {};
      const counts = {};
      for (const gp of GREAT_POWERS) {
        counts[gp.code] = yb.gpCount[gp.code];
        raw[gp.code] = yb.gpCount[gp.code] > 0 ? yb.gpSum[gp.code] / yb.gpCount[gp.code] : null;
      }
      return { year, totalRes: yb.totalRes, raw, counts };
    });

    // Determine top aligned Great Power (excluding self if target is a Great Power)
    const ranked = GREAT_POWERS.map((gp) => gpStats[gp.code])
      .filter((st) => !st.isSelf && st.avg !== null && st.shared > 0)
      .sort((a, b) => b.avg - a.avg || b.shared - a.shared);

    return {
      target,
      gpStats,
      ranked,
      annualSeries,
      inRangeIndices,
    };
  }

  // ---------- Render Verdict Banner & GP Cards ----------

  function renderVerdictAndCards(analytics) {
    const { target, gpStats, ranked } = analytics;
    const isGreatPowerSelf = GP_BY_CODE.has(target.code);

    const yearRangeText =
      state.startYear === state.endYear
        ? `${state.startYear}`
        : `${state.startYear}–${state.endYear}`;

    if (ranked.length === 0) {
      els.verdictBanner.style.borderLeftColor = "#94a3b8";
      els.verdictTag.textContent = "No Overlapping Votes";
      els.verdictTag.style.background = "#f1f5f9";
      els.verdictTag.style.color = "#475569";
      els.verdictHeadline.innerHTML = `${escapeHtml(target.name)} has no recorded votes in <strong>${yearRangeText}</strong>.`;
      els.verdictDetail.innerHTML =
        target.firstYear && target.lastYear
          ? `${escapeHtml(target.name)}'s recorded security & defense votes span <strong>${target.firstYear}–${target.lastYear}</strong>. ` +
            `<button type="button" id="jump-active-years-btn" class="btn-secondary btn-sm" style="margin-left:6px;">View ${target.firstYear}–${target.lastYear}</button>`
          : "Try selecting a different country or wider time range.";
      els.verdictSecondary.hidden = true;
      els.verdictPct.textContent = "—";
      els.verdictStatLabel.textContent = "No Shared Votes";

      const jumpBtn = document.getElementById("jump-active-years-btn");
      if (jumpBtn) {
        jumpBtn.addEventListener("click", () => {
          setYearRange(target.firstYear, target.lastYear);
        });
      }
    } else {
      const top = ranked[0];
      const gp = top.gp;
      els.verdictBanner.style.borderLeftColor = gp.color;
      els.verdictTag.textContent = isGreatPowerSelf ? "Closest Peer Great Power" : "Primary Alignment";
      els.verdictTag.style.background = `${gp.color}1a`;
      els.verdictTag.style.color = gp.color;

      const gpHighlight = `<span class="highlight-gp" style="text-decoration-color:${gp.color};color:${gp.color}">${escapeHtml(gp.articleName)}</span>`;

      if (isGreatPowerSelf) {
        els.verdictHeadline.innerHTML = `Among other Great Powers, ${escapeHtml(target.name)} tends to align themselves with ${gpHighlight}.`;
      } else {
        els.verdictHeadline.innerHTML = `${escapeHtml(target.name)} tends to align themselves with ${gpHighlight}.`;
      }

      const othersSummary = ranked
        .slice(1)
        .map((st) => `${st.gp.name} (${pct(st.avg)})`)
        .join(", ");

      const margin = ranked.length > 1 ? (top.avg - ranked[1].avg) * 100 : null;
      const closenessNote =
        margin !== null && margin < 2.0
          ? ` — very closely followed by ${othersSummary}.`
          : othersSummary
            ? ` — ahead of ${othersSummary}.`
            : ".";

      els.verdictDetail.innerHTML =
        `Across <strong>${top.shared.toLocaleString()}</strong> shared security &amp; defense resolutions <strong>(${yearRangeText})</strong>, ` +
        `${escapeHtml(target.name)} averaged <strong>${pct(top.avg)}</strong> alignment with ${escapeHtml(gp.articleName)} ` +
        `(${top.agree.toLocaleString()} agreed, ${top.partial.toLocaleString()} partial, ${top.opposed.toLocaleString()} opposed)${closenessNote}`;

      els.verdictSecondary.hidden = true;

      els.verdictPct.textContent = pct(top.avg);
      els.verdictPct.style.color = gp.color;
      els.verdictStatLabel.textContent = `Alignment w/ ${gp.short}`;
    }

    // Render 4 Great Power summary cards
    const topCode = ranked.length > 0 ? ranked[0].gp.code : null;
    els.gpCardsGrid.innerHTML = GREAT_POWERS.map((gp) => {
      const st = gpStats[gp.code];
      const isTop = gp.code === topCode;
      const scorePct = st.avg !== null ? `${(st.avg * 100).toFixed(1)}%` : "N/A";
      const scoreRaw = st.avg !== null ? `${st.avg.toFixed(2)} / 1.00` : "No shared votes";
      const barWidth = st.avg !== null ? Math.round(st.avg * 100) : 0;

      let badgeHtml = "";
      if (st.isSelf) {
        badgeHtml = '<span class="self-badge">Selected</span>';
      } else if (isTop) {
        badgeHtml = '<span class="top-badge">Closest Match</span>';
      }

      return `
        <article class="gp-card ${isTop ? "top-match" : ""}" style="--gp-color:${gp.color}">
          <div class="gp-card-top">
            <div class="gp-name-wrap">
              <span class="gp-dot" style="background:${gp.color}"></span>
              <div>
                <div class="gp-name">${escapeHtml(gp.name)}</div>
                <span class="gp-era">${yearRangeText}</span>
              </div>
            </div>
            ${badgeHtml}
          </div>
          <div class="gp-score-row">
            <span class="gp-score-pct">${scorePct}</span>
            <span class="gp-score-raw">${scoreRaw}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${barWidth}%;background:${gp.color}"></div>
          </div>
          <div class="gp-breakdown">
            <span>Agree <strong>${st.agree.toLocaleString()}</strong></span>
            <span>Partial <strong>${st.partial.toLocaleString()}</strong></span>
            <span>Opposed <strong>${st.opposed.toLocaleString()}</strong></span>
          </div>
          <div class="gp-shared">${st.shared.toLocaleString()} shared substantive votes</div>
        </article>
      `;
    }).join("");
  }

  // ---------- Interactive SVG Charts ----------

  function renderChartLegend() {
    els.chartLegend.innerHTML = GREAT_POWERS.map((gp) => {
      const active = state.visibleGPs.has(gp.code);
      return `
        <button type="button" class="legend-pill ${active ? "" : "inactive"}" data-gp="${gp.code}" aria-pressed="${active}">
          <span class="legend-swatch" style="background:${gp.color}"></span>
          <span>${escapeHtml(gp.name)}</span>
        </button>
      `;
    }).join("");

    els.chartLegend.querySelectorAll(".legend-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.gp;
        if (state.visibleGPs.has(code)) {
          if (state.visibleGPs.size > 1) state.visibleGPs.delete(code);
        } else {
          state.visibleGPs.add(code);
        }
        renderChartLegend();
        renderCharts(currentAnalytics);
      });
    });
  }

  function buildLineSegments(series, gpCode, xScale, yScale) {
    // Break lines across gaps > 6 years or missing data so late joiners stay crisp
    const segments = [];
    let current = [];
    let prevYear = null;

    for (const pt of series) {
      const val = pt.raw[gpCode];
      if (val === null || val === undefined) {
        if (current.length > 0) {
          segments.push(current);
          current = [];
        }
        prevYear = null;
        continue;
      }
      if (prevYear !== null && pt.year - prevYear > 6) {
        if (current.length > 0) segments.push(current);
        current = [];
      }
      current.push({ x: xScale(pt.year), y: yScale(val), year: pt.year, val });
      prevYear = pt.year;
    }
    if (current.length > 0) segments.push(current);
    return segments;
  }

  function createSingleChartSvg({ series, gpList, width, height, padding }) {
    const plotW = width - padding.left - padding.right;
    const plotH = height - padding.top - padding.bottom;
    const minY = state.startYear;
    const maxY = Math.max(state.endYear, minY + 1);

    const xScale = (yr) => padding.left + ((yr - minY) / (maxY - minY)) * plotW;
    const yScale = (val) => padding.top + (1 - val) * plotH;

    // Y ticks: 0%, 25%, 50%, 75%, 100%
    const yTicks = [0, 0.25, 0.5, 0.75, 1.0];
    const gridLines = yTicks
      .map((t) => {
        const y = yScale(t).toFixed(1);
        const label = `${Math.round(t * 100)}%`;
        return `
          <line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="${t === 0.5 ? "#cbd5e1" : "#e2e8f0"}" stroke-dasharray="${t === 0.5 ? "4 4" : "none"}" stroke-width="1" />
          <text x="${padding.left - 10}" y="${Number(y) + 4}" text-anchor="end" fill="#64748b" font-size="11">${label}</text>
        `;
      })
      .join("");

    // X ticks
    const span = maxY - minY;
    const step = span <= 10 ? 1 : span <= 20 ? 2 : 5;
    const firstTick = Math.ceil(minY / step) * step;
    const xTickYears = [];
    if (firstTick - minY >= step * 0.4) xTickYears.push(minY);
    for (let y = firstTick; y <= maxY; y += step) xTickYears.push(y);
    if (maxY - xTickYears[xTickYears.length - 1] >= step * 0.4) xTickYears.push(maxY);

    const xTicksSvg = xTickYears
      .map((yr) => {
        const x = xScale(yr).toFixed(1);
        return `
          <line x1="${x}" y1="${padding.top + plotH}" x2="${x}" y2="${padding.top + plotH + 5}" stroke="#cbd5e1" stroke-width="1" />
          <text x="${x}" y="${padding.top + plotH + 19}" text-anchor="middle" fill="#64748b" font-size="11">${yr}</text>
        `;
      })
      .join("");

    // Series paths
    const pathsSvg = gpList
      .map((gp) => {
        const segs = buildLineSegments(series, gp.code, xScale, yScale);
        return segs
          .map((pts) => {
            if (pts.length === 1) {
              return `<circle cx="${pts[0].x.toFixed(1)}" cy="${pts[0].y.toFixed(1)}" r="3.8" fill="${gp.color}" />`;
            }
            const d = pts
              .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
              .join(" ");
            return `<path d="${d}" fill="none" stroke="${gp.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />`;
          })
          .join("");
      })
      .join("");

    // Hover overlay elements (updated dynamically on mousemove)
    return `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" data-miny="${minY}" data-maxy="${maxY}" data-padl="${padding.left}" data-padr="${padding.right}" data-padt="${padding.top}" data-padb="${padding.bottom}" data-w="${width}" data-h="${height}">
        ${gridLines}
        ${xTicksSvg}
        ${pathsSvg}
        <line class="hover-line" x1="0" y1="${padding.top}" x2="0" y2="${padding.top + plotH}" stroke="#334155" stroke-width="1" stroke-dasharray="3 3" visibility="hidden" />
        <g class="hover-dots"></g>
        <rect class="hover-capture" x="${padding.left}" y="${padding.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair" />
      </svg>
    `;
  }

  function attachSvgHover(svgEl, series, gpList) {
    if (!svgEl || series.length === 0) return;
    const minY = Number(svgEl.dataset.miny);
    const maxY = Number(svgEl.dataset.maxy);
    const padL = Number(svgEl.dataset.padl);
    const padR = Number(svgEl.dataset.padr);
    const padT = Number(svgEl.dataset.padt);
    const padB = Number(svgEl.dataset.padb);
    const width = Number(svgEl.dataset.w);
    const height = Number(svgEl.dataset.h);
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const xScale = (yr) => padL + ((yr - minY) / (maxY - minY)) * plotW;
    const yScale = (val) => padT + (1 - val) * plotH;

    const capture = svgEl.querySelector(".hover-capture");
    const hoverLine = svgEl.querySelector(".hover-line");
    const hoverDots = svgEl.querySelector(".hover-dots");

    capture.addEventListener("mousemove", (evt) => {
      const rect = svgEl.getBoundingClientRect();
      const relX = ((evt.clientX - rect.left) / rect.width) * width;
      const approxYear = minY + ((relX - padL) / plotW) * (maxY - minY);

      // Find nearest year in series
      let nearest = series[0];
      let bestDist = Infinity;
      for (const pt of series) {
        const dist = Math.abs(pt.year - approxYear);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = pt;
        }
      }

      const cx = xScale(nearest.year);
      hoverLine.setAttribute("x1", cx.toFixed(1));
      hoverLine.setAttribute("x2", cx.toFixed(1));
      hoverLine.setAttribute("visibility", "visible");

      const dots = [];
      const rows = [];
      for (const gp of gpList) {
        const val = nearest.raw[gp.code];
        if (val !== null && val !== undefined) {
          const cy = yScale(val);
          dots.push(
            `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${gp.color}" stroke="#ffffff" stroke-width="1.8" />`
          );
          rows.push(`
            <div class="tt-row">
              <span class="tt-gp"><span class="tt-dot" style="background:${gp.color}"></span>${escapeHtml(gp.short)}</span>
              <span class="tt-val">${(val * 100).toFixed(1)}%</span>
            </div>
          `);
        }
      }
      hoverDots.innerHTML = dots.join("");

      if (rows.length === 0) {
        els.tooltip.hidden = true;
        return;
      }

      els.tooltip.innerHTML = `
        <div class="tt-year">
          <span>${nearest.year}</span>
          <span class="tt-count">${nearest.totalRes} res.</span>
        </div>
        ${rows.join("")}
      `;
      els.tooltip.hidden = false;

      // Position tooltip smartly inside viewport
      const ttRect = els.tooltip.getBoundingClientRect();
      let left = evt.clientX + 14;
      let top = evt.clientY - ttRect.height / 2;
      if (left + ttRect.width > window.innerWidth - 12) {
        left = evt.clientX - ttRect.width - 14;
      }
      if (top < 10) top = 10;
      if (top + ttRect.height > window.innerHeight - 10) {
        top = window.innerHeight - ttRect.height - 10;
      }
      els.tooltip.style.left = `${left}px`;
      els.tooltip.style.top = `${top}px`;
    });

    capture.addEventListener("mouseleave", () => {
      hoverLine.setAttribute("visibility", "hidden");
      hoverDots.innerHTML = "";
      els.tooltip.hidden = true;
    });
  }

  function renderCharts(analytics) {
    const { target, annualSeries, gpStats } = analytics;
    els.chartTitle.textContent = `${target.name} vs. Great Powers (${state.startYear}–${state.endYear})`;
    els.chartSubtitle.textContent = `Annual average alignment score (0% = Opposed, 100% = Identical Vote) across UN security & defense resolutions.`;

    const activeGPs = GREAT_POWERS.filter((gp) => state.visibleGPs.has(gp.code));
    const hasAnyData = annualSeries.some((pt) =>
      activeGPs.some((gp) => pt.raw[gp.code] !== null)
    );

    if (!hasAnyData) {
      els.chartContainer.innerHTML =
        `<div class="chart-empty">No overlapping voting data to plot for ${escapeHtml(target.name)} in ${state.startYear}–${state.endYear}.</div>`;
      return;
    }

    if (state.chartLayout === "combined") {
      els.chartContainer.innerHTML = createSingleChartSvg({
        series: annualSeries,
        gpList: activeGPs,
        width: 1080,
        height: 360,
        padding: { top: 20, right: 24, bottom: 34, left: 48 },
      });
      attachSvgHover(els.chartContainer.querySelector("svg"), annualSeries, activeGPs);
    } else {
      els.chartContainer.innerHTML = `<div class="panels-grid">${activeGPs
        .map((gp) => {
          const st = gpStats[gp.code];
          return `
            <div class="panel-box" data-panel-gp="${gp.code}">
              <div class="panel-header">
                <span class="panel-title">
                  <span class="gp-dot" style="background:${gp.color}"></span>
                  ${escapeHtml(gp.name)}
                </span>
                <span class="panel-avg">Avg: ${pct(st.avg)}</span>
              </div>
              ${createSingleChartSvg({
                series: annualSeries,
                gpList: [gp],
                width: 380,
                height: 210,
                padding: { top: 14, right: 16, bottom: 28, left: 42 },
              })}
            </div>
          `;
        })
        .join("")}</div>`;

      activeGPs.forEach((gp) => {
        const svg = els.chartContainer.querySelector(`[data-panel-gp="${gp.code}"] svg`);
        attachSvgHover(svg, annualSeries, [gp]);
      });
    }
  }

  // ---------- Resolution-by-Resolution Comparison Explorer ----------

  function getSelectedExplorerGPs() {
    if (GP_BY_CODE.has(state.filterGP)) {
      return [GP_BY_CODE.get(state.filterGP)];
    }
    return [GP_BY_CODE.get("USA")];
  }

  function computeFilteredResolutions(analytics) {
    const tIdx = analytics.target.index;
    const usaIdx = GP_BY_CODE.get("USA").index;
    const chnIdx = GP_BY_CODE.get("CHN").index;
    const rusIdx = GP_BY_CODE.get("RUS").index;

    const q = state.searchQuery.trim().toLowerCase();
    const selectedGPs = getSelectedExplorerGPs();
    const isSingleGP = selectedGPs.length === 1;
    const yearFilter = state.filterYear === "ALL" ? null : Number(state.filterYear);
    const relFilter = state.filterRelation;
    const tvFilter = state.filterTargetVote;

    const items = [];
    let countAgree = 0;
    let countPartial = 0;
    let countOpposed = 0;
    let countAllAgree = 0;
    let singleScoreSum = 0;
    let singleScoreCount = 0;

    for (const idx of analytics.inRangeIndices) {
      const r = RESOLUTIONS[idx];
      if (yearFilter !== null && r.y !== yearFilter) continue;
      if (q && !RES_SEARCH_INDEX[idx].includes(q)) continue;

      const vStr = VOTES[idx];
      const tv = vStr[tIdx];

      if (tvFilter === "Y" && tv !== "Y") continue;
      if (tvFilter === "N" && tv !== "N") continue;
      if (tvFilter === "A" && tv !== "A") continue;
      if (tvFilter === "X_DOT" && tv !== "X" && tv !== ".") continue;

      const usaV = vStr[usaIdx];
      const chnV = vStr[chnIdx];
      const rusV = vStr[rusIdx];

      const allGPData = [
        { code: "USA", short: "USA", name: "United States", v: usaV, score: scoreVotes(tv, usaV) },
        { code: "CHN", short: "China", name: "China", v: chnV, score: scoreVotes(tv, chnV) },
        { code: "RUS", short: "Russia", name: "Russia", v: rusV, score: scoreVotes(tv, rusV) },
      ];

      const visibleGPData = isSingleGP
        ? allGPData.filter((x) => x.code === selectedGPs[0].code)
        : allGPData;

      const evalScores = visibleGPData.map((x) => x.score);

      // Check relationship filter scoped to selected Great Power(s)
      if (relFilter === "AGREE") {
        if (!evalScores.some((s) => s === 1.0)) continue;
      } else if (relFilter === "PARTIAL") {
        if (!evalScores.some((s) => s === 0.5)) continue;
      } else if (relFilter === "OPPOSED") {
        if (!evalScores.some((s) => s === 0.0)) continue;
      }

      // Summary counts scoped to visibleGPData (excluding self if target is a GP)
      const comparable = visibleGPData.filter(
        (x) => x.code !== analytics.target.code && x.score !== null
      );
      const agrees = comparable.filter((x) => x.score === 1.0);
      const partials = comparable.filter((x) => x.score === 0.5);
      const opposed = comparable.filter((x) => x.score === 0.0);

      if (agrees.length > 0) countAgree += 1;
      if (partials.length > 0) countPartial += 1;
      if (opposed.length > 0) countOpposed += 1;
      if (comparable.length > 0 && agrees.length === comparable.length) countAllAgree += 1;

      if (isSingleGP && comparable.length === 1) {
        singleScoreSum += comparable[0].score;
        singleScoreCount += 1;
      }

      items.push({
        idx,
        r,
        tv,
        visibleGPData,
        comparable,
        agrees,
        partials,
        opposed,
      });
    }

    // Sort
    if (state.sortOrder === "NEWEST") {
      items.sort((a, b) => (a.r.d < b.r.d ? 1 : a.r.d > b.r.d ? -1 : b.r.id - a.r.id));
    } else {
      items.sort((a, b) => (a.r.d > b.r.d ? 1 : a.r.d < b.r.d ? -1 : a.r.id - b.r.id));
    }

    return {
      items,
      selectedGPs,
      isSingleGP,
      countAgree,
      countPartial,
      countOpposed,
      countAllAgree,
      singleAvg: singleScoreCount > 0 ? singleScoreSum / singleScoreCount : null,
    };
  }

  function renderVoteCell(vote, score) {
    const sim = simInfo(score);
    return `
      <div class="vote-cell">
        <span class="vote-pill ${voteClass(vote)}">${voteShort(vote)}</span>
        <span class="sim-tag ${sim.cls}">${sim.label}</span>
      </div>
    `;
  }

  function renderSimilaritySummary(item, targetCode, isSingleGP) {
    if (isSingleGP) {
      const gpItem = item.visibleGPData[0];
      if (gpItem.code === targetCode) {
        return '<span class="summary-chip summary-none">Same Country</span>';
      }
      if (!isSubstantive(item.tv)) {
        return `<span class="summary-chip summary-none">Target: ${voteLabel(item.tv)}</span>`;
      }
      if (!isSubstantive(gpItem.v)) {
        return `<span class="summary-chip summary-none">${escapeHtml(gpItem.short)}: ${voteLabel(gpItem.v)}</span>`;
      }
      if (gpItem.score === 1.0) {
        return '<span class="summary-chip summary-high">Agreed (1.0)</span>';
      }
      if (gpItem.score === 0.5) {
        return '<span class="summary-chip summary-mid">Partial (0.5)</span>';
      }
      return '<span class="summary-chip summary-low">Opposed (0.0)</span>';
    }

    const { comparable, agrees, partials, opposed } = item;
    if (!isSubstantive(item.tv)) {
      return `<span class="summary-chip summary-none">${voteLabel(item.tv)}</span>`;
    }
    if (comparable.length === 0) {
      return '<span class="summary-chip summary-none">No GP Votes</span>';
    }
    if (agrees.length === comparable.length) {
      return `<span class="summary-chip summary-high">Same as all ${comparable.length} GPs</span>`;
    }
    if (opposed.length === comparable.length) {
      return `<span class="summary-chip summary-low">Opposed all ${comparable.length} GPs</span>`;
    }
    const parts = [];
    if (agrees.length > 0) parts.push(`Same: ${agrees.map((x) => x.code).join(", ")}`);
    if (opposed.length > 0) parts.push(`Opp: ${opposed.map((x) => x.code).join(", ")}`);
    if (parts.length === 0 && partials.length > 0) {
      parts.push(`Partial: ${partials.map((x) => x.code).join(", ")}`);
    }
    const cls =
      opposed.length > 0 && agrees.length === 0
        ? "summary-low"
        : agrees.length >= opposed.length
          ? "summary-mid"
          : "summary-low";
    return `<span class="summary-chip ${cls}">${escapeHtml(parts.join(" · "))}</span>`;
  }

  function renderDetailPanel(item, target, colSpan, isSingleGP) {
    const r = item.r;
    const total = Math.max(1, r.ty + r.tn + r.ta + r.tx);
    const py = ((r.ty / total) * 100).toFixed(1);
    const pn = ((r.tn / total) * 100).toFixed(1);
    const pa = ((r.ta / total) * 100).toFixed(1);
    const px = ((r.tx / total) * 100).toFixed(1);

    const compareCards = item.visibleGPData
      .map((gpItem) => {
        const gpMeta = GP_BY_CODE.get(gpItem.code);
        const sim = simInfo(gpItem.score);
        const isSelf = gpItem.code === target.code;
        return `
          <div class="detail-compare-card">
            <div class="dc-left">
              <div class="dc-power" style="color:${gpMeta.color}">${escapeHtml(gpMeta.name)}</div>
              <div class="dc-votes">${escapeHtml(target.name)}: <strong>${voteLabel(item.tv)}</strong> vs. ${escapeHtml(gpMeta.short)}: <strong>${voteLabel(gpItem.v)}</strong></div>
            </div>
            <span class="dc-score ${isSelf ? "vote-X" : sim.pillCls}">${isSelf ? "Self" : sim.text}</span>
          </div>
        `;
      })
      .join("");

    return `
      <tr class="detail-row">
        <td colspan="${colSpan}">
          <div class="detail-panel">
            <div class="detail-top">
              <div>
                <h4 class="detail-full-title">${escapeHtml(r.t)}</h4>
                <div class="detail-meta-list">
                  <span><strong>Resolution:</strong> ${escapeHtml(r.r || "—")}</span>
                  <span><strong>Date:</strong> ${escapeHtml(r.d)}</span>
                  <span><strong>Session:</strong> ${escapeHtml(r.s || "—")}</span>
                  ${r.a ? `<span><strong>Agenda:</strong> ${escapeHtml(r.a)}</span>` : ""}
                  ${r.sub ? `<span><strong>Subjects:</strong> ${escapeHtml(r.sub.replace(/\|/g, " · "))}</span>` : ""}
                </div>
              </div>
              ${
                r.u
                  ? `<a class="un-link-btn" href="${escapeHtml(r.u)}" target="_blank" rel="noopener noreferrer">Official UN Record &#8599;</a>`
                  : ""
              }
            </div>

            <div class="tally-wrap">
              <div class="tally-bar" aria-label="UN General Assembly vote tally">
                <div class="tally-y" style="width:${py}%" title="Yes: ${r.ty}"></div>
                <div class="tally-n" style="width:${pn}%" title="No: ${r.tn}"></div>
                <div class="tally-a" style="width:${pa}%" title="Abstain: ${r.ta}"></div>
                <div class="tally-x" style="width:${px}%" title="Non-Voting: ${r.tx}"></div>
              </div>
              <div class="tally-labels">
                <span><strong>GA Vote Tally:</strong></span>
                <span style="color:var(--yes-ink)">Yes: <strong>${r.ty}</strong></span>
                <span style="color:var(--no-ink)">No: <strong>${r.tn}</strong></span>
                <span style="color:var(--abs-ink)">Abstain: <strong>${r.ta}</strong></span>
                <span style="color:var(--nv-ink)">Non-Voting: <strong>${r.tx}</strong></span>
              </div>
            </div>

            <div class="detail-compare-grid ${isSingleGP ? "single-gp" : ""}">${compareCards}</div>
          </div>
        </td>
      </tr>
    `;
  }

  function syncExplorerYearOptions(analytics) {
    const countsByYear = new Map();
    for (const idx of analytics.inRangeIndices) {
      const y = RESOLUTIONS[idx].y;
      countsByYear.set(y, (countsByYear.get(y) || 0) + 1);
    }
    const yearsDesc = Array.from(countsByYear.keys()).sort((a, b) => b - a);
    if (
      state.filterYear !== "ALL" &&
      !countsByYear.has(Number(state.filterYear))
    ) {
      state.filterYear = "ALL";
    }

    const yearRangeText =
      state.startYear === state.endYear
        ? `${state.startYear}`
        : `${state.startYear}–${state.endYear}`;
    const opts = [
      `<option value="ALL">All Years (${yearRangeText})</option>`,
      ...yearsDesc.map(
        (y) => `<option value="${y}">${y} (${countsByYear.get(y)})</option>`
      ),
    ];
    els.filterYear.innerHTML = opts.join("");
    els.filterYear.value = String(state.filterYear);
  }

  function renderExplorer(analytics) {
    syncExplorerYearOptions(analytics);
    const target = analytics.target;
    const yearRangeText =
      state.startYear === state.endYear
        ? `${state.startYear}`
        : `${state.startYear}–${state.endYear}`;
    if (els.explorerYearRange) {
      els.explorerYearRange.textContent = yearRangeText;
    }
    const {
      items,
      selectedGPs,
      isSingleGP,
      countAgree,
      countPartial,
      countOpposed,
      countAllAgree,
      singleAvg,
    } = computeFilteredResolutions(analytics);

    const targetColLabel = target.name.length > 14 ? target.code : target.name;
    els.explorerCountryName.textContent = target.name;
    els.explorerGpLabel.textContent = isSingleGP
      ? selectedGPs[0].articleName
      : "the United States, China, and Russia";

    // Rebuild table header dynamically so only selected Great Power column(s) appear
    const colSpan = 4 + selectedGPs.length;
    els.resTableHead.innerHTML = `
      <tr>
        <th class="col-date">Date / Resolution</th>
        <th class="col-title">Resolution Title &amp; Subject</th>
        <th class="col-vote">${escapeHtml(targetColLabel)}</th>
        ${selectedGPs
          .map((gp) => `<th class="col-vote" style="color:${gp.color}">${escapeHtml(gp.short)}</th>`)
          .join("")}
        <th class="col-summary">Similarity</th>
      </tr>
    `;

    const totalItems = items.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const startIdx = (state.page - 1) * state.pageSize;
    const pageItems = items.slice(startIdx, startIdx + state.pageSize);

    const stripPillsHtml = isSingleGP
      ? `
          <span class="strip-pill">Aligned w/ ${escapeHtml(selectedGPs[0].short)}: <strong>${pct(singleAvg)}</strong></span>
          <span class="strip-pill">Agreed: <strong>${countAgree.toLocaleString()}</strong></span>
          <span class="strip-pill">Partial: <strong>${countPartial.toLocaleString()}</strong></span>
          <span class="strip-pill">Opposed: <strong>${countOpposed.toLocaleString()}</strong></span>
        `
      : `
          <span class="strip-pill">Matched all GPs: <strong>${countAllAgree.toLocaleString()}</strong></span>
          <span class="strip-pill">Opposed ≥1 GP: <strong>${countOpposed.toLocaleString()}</strong></span>
        `;

    const periodBadge =
      state.filterYear !== "ALL"
        ? `${state.filterYear}`
        : `${state.startYear}–${state.endYear}`;

    els.explorerStatsStrip.innerHTML = `
      <div>
        Showing <strong>${totalItems === 0 ? 0 : startIdx + 1}–${Math.min(startIdx + state.pageSize, totalItems)}</strong>
        of <strong>${totalItems.toLocaleString()}</strong> matching security &amp; defense resolutions
        (${periodBadge}). Click any row for details.
      </div>
      <div class="strip-pills">${stripPillsHtml}</div>
    `;

    if (pageItems.length === 0) {
      els.resTableBody.innerHTML = `
        <tr>
          <td colspan="${colSpan}" style="text-align:center;padding:36px 20px;color:#64748b;">
            No resolutions match your current filters. Try clearing the search box or adjusting the similarity filter.
          </td>
        </tr>
      `;
    } else {
      // Precompute per-year summary stats across all filtered items for clean year headers
      const groupByYear = state.sortOrder === "NEWEST" || state.sortOrder === "OLDEST";
      const yearStats = new Map();
      if (groupByYear) {
        for (const it of items) {
          let ys = yearStats.get(it.r.y);
          if (!ys) {
            ys = { count: 0, sum: 0, scored: 0 };
            yearStats.set(it.r.y, ys);
          }
          ys.count += 1;
          if (isSingleGP && it.comparable.length === 1) {
            ys.sum += it.comparable[0].score;
            ys.scored += 1;
          }
        }
      }

      const rowsHtml = [];
      let lastYear = null;
      for (const item of pageItems) {
        const r = item.r;
        if (groupByYear && r.y !== lastYear) {
          lastYear = r.y;
          const ys = yearStats.get(r.y);
          const yrAvg = ys && ys.scored > 0 ? pct(ys.sum / ys.scored) : "N/A";
          const avgSnippet = isSingleGP
            ? ` · ${yrAvg} alignment w/ ${escapeHtml(selectedGPs[0].short)}`
            : "";
          rowsHtml.push(`
            <tr class="year-group-row">
              <td colspan="${colSpan}">
                <div class="year-group-inner">
                  <span class="year-group-label">${r.y}</span>
                  <span class="year-group-meta">${ys.count} resolution${ys.count === 1 ? "" : "s"}${avgSnippet}</span>
                </div>
              </td>
            </tr>
          `);
        }

        const isExpanded = state.expandedResId === r.id;
        const subjectsClean = r.sub ? r.sub.replace(/\|/g, " · ") : r.a;

        const gpCellsHtml = item.visibleGPData
          .map(
            (gpItem) =>
              `<td class="col-vote">${renderVoteCell(gpItem.v, target.code === gpItem.code ? null : gpItem.score)}</td>`
          )
          .join("");

        rowsHtml.push(`
          <tr class="res-row ${isExpanded ? "expanded" : ""}" data-res-id="${r.id}">
            <td class="col-date">
              <div class="res-date">${escapeHtml(r.d)}</div>
              ${
                r.u
                  ? `<a class="res-code-link" href="${escapeHtml(r.u)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(r.r || "UN Record")} &#8599;</a>`
                  : `<span class="res-subject-text">${escapeHtml(r.r)}</span>`
              }
            </td>
            <td>
              <div class="res-title-text">${escapeHtml(r.t)}</div>
              ${subjectsClean ? `<div class="res-subject-text">${escapeHtml(subjectsClean)}</div>` : ""}
            </td>
            <td class="col-vote">
              <span class="vote-pill ${voteClass(item.tv)}">${voteShort(item.tv)}</span>
            </td>
            ${gpCellsHtml}
            <td class="col-summary">${renderSimilaritySummary(item, target.code, isSingleGP)}</td>
          </tr>
        `);

        if (isExpanded) {
          rowsHtml.push(renderDetailPanel(item, target, colSpan, isSingleGP));
        }
      }
      els.resTableBody.innerHTML = rowsHtml.join("");

      // Attach row expand toggle
      els.resTableBody.querySelectorAll("tr.res-row").forEach((tr) => {
        tr.addEventListener("click", () => {
          const id = Number(tr.dataset.resId);
          state.expandedResId = state.expandedResId === id ? null : id;
          renderExplorer(currentAnalytics);
        });
      });
    }

    // Update pagination controls
    els.pageInfo.textContent =
      totalItems > 0
        ? `${totalItems.toLocaleString()} resolution${totalItems === 1 ? "" : "s"} matched`
        : "0 resolutions matched";
    els.pageNum.textContent = `Page ${state.page} of ${totalPages}`;
    els.prevPageBtn.disabled = state.page <= 1;
    els.nextPageBtn.disabled = state.page >= totalPages;
  }

  // ---------- Year Range & Full Re-render ----------

  let currentAnalytics = null;

  function setYearRange(start, end) {
    state.startYear = Math.min(start, end);
    state.endYear = Math.max(start, end);
    state.page = 1;
    state.expandedResId = null;

    els.startYearSelect.value = String(state.startYear);
    els.endYearSelect.value = String(state.endYear);

    els.presetBtns.forEach((btn) => {
      const match =
        Number(btn.dataset.start) === state.startYear &&
        Number(btn.dataset.end) === state.endYear;
      btn.classList.toggle("active", match);
    });

    renderAll();
  }

  function renderAll() {
    currentAnalytics = computeAnalytics();
    renderVerdictAndCards(currentAnalytics);
    renderCharts(currentAnalytics);
    renderExplorer(currentAnalytics);
  }

  // ---------- Initialization & Event Listeners ----------

  function init() {
    els.metaResCount.textContent = DATA.meta.totalResolutions.toLocaleString();

    // Populate year dropdowns
    const yearOptions = [];
    for (let y = DATA.meta.yearMin; y <= DATA.meta.yearMax; y++) {
      yearOptions.push(`<option value="${y}">${y}</option>`);
    }
    els.startYearSelect.innerHTML = yearOptions.join("");
    els.endYearSelect.innerHTML = yearOptions.join("");
    els.startYearSelect.value = String(state.startYear);
    els.endYearSelect.value = String(state.endYear);

    // Initialize search box with default country
    const defaultCountry = COUNTRY_BY_CODE.get(state.targetCode);
    els.countryInput.value = defaultCountry.name;
    updateQuickChips();

    // Country search input listeners
    els.countryInput.addEventListener("focus", () => {
      els.countryInput.select();
      renderSuggestions(searchCountries(""));
    });

    els.countryInput.addEventListener("input", () => {
      renderSuggestions(searchCountries(els.countryInput.value));
    });

    els.countryInput.addEventListener("keydown", (e) => {
      const matches = state.currentMatches;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (els.suggestionsList.hidden) renderSuggestions(searchCountries(els.countryInput.value));
        else if (matches.length > 0) {
          state.activeSuggestionIdx = (state.activeSuggestionIdx + 1) % matches.length;
          highlightSuggestion();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (matches.length > 0) {
          state.activeSuggestionIdx =
            (state.activeSuggestionIdx - 1 + matches.length) % matches.length;
          highlightSuggestion();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (!els.suggestionsList.hidden && matches.length > 0) {
          const idx = Math.max(0, state.activeSuggestionIdx);
          selectCountry(matches[idx].country.code);
        } else {
          const immediate = searchCountries(els.countryInput.value);
          if (immediate.length > 0) selectCountry(immediate[0].country.code);
        }
      } else if (e.key === "Escape") {
        closeSuggestions();
        els.countryInput.value = COUNTRY_BY_CODE.get(state.targetCode).name;
      }
    });

    function highlightSuggestion() {
      const items = els.suggestionsList.querySelectorAll(".suggestion-item");
      items.forEach((li, idx) => {
        li.classList.toggle("active", idx === state.activeSuggestionIdx);
        if (idx === state.activeSuggestionIdx) li.scrollIntoView({ block: "nearest" });
      });
    }

    els.suggestionsList.addEventListener("mousedown", (e) => {
      const item = e.target.closest(".suggestion-item");
      if (item && item.dataset.code) {
        e.preventDefault();
        selectCountry(item.dataset.code);
      }
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".combobox-wrap")) {
        if (!els.suggestionsList.hidden) {
          closeSuggestions();
          els.countryInput.value = COUNTRY_BY_CODE.get(state.targetCode).name;
        }
      }
    });

    els.clearCountryBtn.addEventListener("click", () => {
      els.countryInput.value = "";
      els.countryInput.focus();
      renderSuggestions(searchCountries(""));
    });

    // Quick-pick country chips
    els.quickChips.forEach((chip) => {
      chip.addEventListener("click", () => selectCountry(chip.dataset.code));
    });

    // Period presets & dropdowns
    els.presetBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        setYearRange(Number(btn.dataset.start), Number(btn.dataset.end));
      });
    });

    els.startYearSelect.addEventListener("change", () => {
      setYearRange(Number(els.startYearSelect.value), Number(els.endYearSelect.value));
    });

    els.endYearSelect.addEventListener("change", () => {
      setYearRange(Number(els.startYearSelect.value), Number(els.endYearSelect.value));
    });

    // Chart controls
    els.viewCombinedBtn.addEventListener("click", () => {
      state.chartLayout = "combined";
      els.viewCombinedBtn.classList.add("active");
      els.viewPanelsBtn.classList.remove("active");
      renderCharts(currentAnalytics);
    });

    els.viewPanelsBtn.addEventListener("click", () => {
      state.chartLayout = "panels";
      els.viewPanelsBtn.classList.add("active");
      els.viewCombinedBtn.classList.remove("active");
      renderCharts(currentAnalytics);
    });

    // Explorer filters
    let searchTimer = null;
    els.resSearchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.searchQuery = els.resSearchInput.value;
        state.page = 1;
        state.expandedResId = null;
        renderExplorer(currentAnalytics);
      }, 120);
    });

    els.filterGP.addEventListener("change", () => {
      state.filterGP = els.filterGP.value;
      state.page = 1;
      state.expandedResId = null;
      renderExplorer(currentAnalytics);
    });

    els.filterYear.addEventListener("change", () => {
      state.filterYear = els.filterYear.value;
      state.page = 1;
      state.expandedResId = null;
      renderExplorer(currentAnalytics);
    });

    els.filterRelation.addEventListener("change", () => {
      state.filterRelation = els.filterRelation.value;
      state.page = 1;
      state.expandedResId = null;
      renderExplorer(currentAnalytics);
    });

    els.filterTargetVote.addEventListener("change", () => {
      state.filterTargetVote = els.filterTargetVote.value;
      state.page = 1;
      state.expandedResId = null;
      renderExplorer(currentAnalytics);
    });

    els.filterSort.addEventListener("change", () => {
      state.sortOrder = els.filterSort.value;
      state.page = 1;
      state.expandedResId = null;
      renderExplorer(currentAnalytics);
    });

    els.resetFiltersBtn.addEventListener("click", () => {
      state.searchQuery = "";
      state.filterGP = "USA";
      state.filterYear = "ALL";
      state.filterRelation = "ALL";
      state.filterTargetVote = "ALL";
      state.sortOrder = "NEWEST";
      state.page = 1;
      state.expandedResId = null;

      els.resSearchInput.value = "";
      els.filterGP.value = "USA";
      els.filterYear.value = "ALL";
      els.filterRelation.value = "ALL";
      els.filterTargetVote.value = "ALL";
      els.filterSort.value = "NEWEST";
      renderExplorer(currentAnalytics);
    });

    // Pagination
    els.pageSizeSelect.addEventListener("change", () => {
      state.pageSize = Number(els.pageSizeSelect.value);
      state.page = 1;
      renderExplorer(currentAnalytics);
    });

    els.prevPageBtn.addEventListener("click", () => {
      if (state.page > 1) {
        state.page -= 1;
        state.expandedResId = null;
        renderExplorer(currentAnalytics);
      }
    });

    els.nextPageBtn.addEventListener("click", () => {
      state.page += 1;
      state.expandedResId = null;
      renderExplorer(currentAnalytics);
    });

    renderChartLegend();
    renderAll();
  }

  init();
})();
