#!/usr/bin/env python3
"""Preprocess UN General Assembly roll-call voting data for the interactive dashboard.

Filters resolutions from 2026_02_06_ga_voting.csv using the security & defense
keyword filter from un_interactive.ipynb and outputs a compact dashboard/data.js
file that loads instantaneously in any browser without requiring a backend server.
"""

from __future__ import annotations

import json
from pathlib import Path
import pandas as pd

BASE_DIR = Path(__file__).resolve().parent
CSV_PATH = BASE_DIR / "2026_10_15_votes_ga.csv"
OUTPUT_PATH = BASE_DIR / "dashboard" / "data.js"

KEYWORDS = r"military|arms|defen[sc]e|security|weapon|nuclear|intervention|missile|peace"
EXCLUDE_KEYWORDS = r"food[\s-]+security"
START_YEAR = 1992  # Post-Cold War era (1992–2026)

# Friendly display names for UN official names that are verbose or formal
DISPLAY_NAME_OVERRIDES = {
    "USA": "United States",
    "GBR": "United Kingdom",
    "RUS": "Russia",
    "SUN": "USSR",
    "CHN": "China",
    "KOR": "South Korea",
    "PRK": "North Korea",
    "IRN": "Iran",
    "SYR": "Syria",
    "VEN": "Venezuela",
    "BOL": "Bolivia",
    "VNM": "Vietnam",
    "TZA": "Tanzania",
    "LAO": "Laos",
    "MDA": "Moldova",
    "COD": "Democratic Republic of the Congo",
    "COG": "Republic of the Congo",
    "CIV": "Côte d'Ivoire",
    "TUR": "Türkiye",
    "CZE": "Czechia",
    "SWZ": "Eswatini",
    "MKD": "North Macedonia",
    "FSM": "Micronesia",
    "BRN": "Brunei",
    "CPV": "Cabo Verde",
    "DDR": "East Germany (GDR)",
    "DEU": "Germany",
    "CSK": "Czechoslovakia",
    "YUG": "Yugoslavia",
    "YMD": "South Yemen (Democratic Yemen)",
    "ZAN": "Zanzibar",
    "TWN": "Taiwan",
    "PSE": "Palestine",
    "NLD": "Netherlands",
    "BHS": "Bahamas",
}

# Common search aliases so typing everyday names always matches
EXTRA_ALIASES = {
    "USA": ["US", "U.S.", "U.S.A.", "America", "United States of America"],
    "GBR": ["UK", "U.K.", "Britain", "Great Britain", "England"],
    "RUS": ["Russia", "Russian Federation"],
    "SUN": ["Soviet Union", "USSR", "Russia (Cold War)", "CCCP"],
    "CHN": ["PRC", "People's Republic of China"],
    "KOR": ["South Korea", "Korea, South", "ROK"],
    "PRK": ["North Korea", "Korea, North", "DPRK"],
    "IRN": ["Iran", "Persia"],
    "SYR": ["Syria"],
    "VEN": ["Venezuela"],
    "BOL": ["Bolivia"],
    "VNM": ["Vietnam", "Viet Nam"],
    "TZA": ["Tanzania"],
    "LAO": ["Laos"],
    "MDA": ["Moldova"],
    "COD": ["DR Congo", "DRC", "Congo-Kinshasa", "Zaire"],
    "COG": ["Congo-Brazzaville", "Congo"],
    "CIV": ["Ivory Coast", "Cote d'Ivoire"],
    "TUR": ["Turkey", "Turkiye"],
    "CZE": ["Czech Republic", "Czechia"],
    "SWZ": ["Swaziland", "Eswatini"],
    "MKD": ["Macedonia", "FYROM"],
    "MMR": ["Burma", "Myanmar"],
    "NLD": ["Holland", "Netherlands", "The Netherlands"],
    "ARE": ["UAE", "United Arab Emirates", "Emirates"],
    "SAU": ["Saudi", "KSA", "Saudi Arabia"],
    "ZAF": ["South Africa"],
    "DEU": ["West Germany", "Germany", "FRG"],
    "DDR": ["East Germany", "GDR", "German Democratic Republic"],
    "CAF": ["CAR", "Central African Republic"],
    "DOM": ["Dominican Republic"],
    "PHL": ["Philippines", "The Philippines"],
    "BHS": ["Bahamas", "The Bahamas"],
    "GMB": ["Gambia", "The Gambia"],
    "CPV": ["Cape Verde", "Cabo Verde"],
    "TLS": ["East Timor", "Timor-Leste"],
    "BLR": ["Belarus", "Byelorussia"],
    "UKR": ["Ukraine", "Ukrainian SSR"],
    "KHM": ["Cambodia", "Kampuchea"],
    "LKA": ["Sri Lanka", "Ceylon"],
    "ZWE": ["Zimbabwe", "Rhodesia"],
    "NAM": ["Namibia", "South West Africa"],
    "BIH": ["Bosnia", "Bosnia and Herzegovina"],
    "TTO": ["Trinidad", "Trinidad and Tobago"],
    "PNG": ["Papua New Guinea", "PNG"],
    "NZL": ["New Zealand", "NZ"],
    "AUS": ["Australia"],
    "CAN": ["Canada"],
    "MEX": ["Mexico"],
    "BRA": ["Brazil"],
    "IND": ["India"],
    "PAK": ["Pakistan"],
    "JPN": ["Japan"],
    "FRA": ["France"],
    "ITA": ["Italy"],
    "ESP": ["Spain"],
    "ISR": ["Israel"],
}


def format_country_name(code: str, latest_official: str) -> str:
    if code in DISPLAY_NAME_OVERRIDES:
        return DISPLAY_NAME_OVERRIDES[code]
    cleaned = latest_official.strip()
    if cleaned.lower().endswith(" (the)"):
        cleaned = cleaned[:-6].strip()
    # Title-case while keeping small words lowercase where appropriate
    small_words = {"of", "and", "the", "da", "de", "del", "d'"}
    words = cleaned.lower().split()
    formatted = []
    for idx, word in enumerate(words):
        if word.startswith("(") and len(word) > 1:
            formatted.append("(" + word[1:].capitalize())
        elif idx > 0 and word in small_words:
            formatted.append(word)
        elif "-" in word:
            formatted.append("-".join(part.capitalize() for part in word.split("-")))
        else:
            formatted.append(word.capitalize())
    return " ".join(formatted)


def build_dataset() -> None:
    print(f"Loading {CSV_PATH.name}...")
    df = pd.read_csv(CSV_PATH, low_memory=False)

    # Filter security & defense resolutions identically to un_interactive.ipynb,
    # excluding food security false positives (e.g., agriculture / International Tea Day)
    mask_title = df["title"].fillna("").str.contains(KEYWORDS, case=False, regex=True)
    mask_agenda = df["agenda_title"].fillna("").str.contains(KEYWORDS, case=False, regex=True)
    mask_subjects = df["subjects"].fillna("").str.contains(KEYWORDS, case=False, regex=True)
    excl_title = df["title"].fillna("").str.contains(EXCLUDE_KEYWORDS, case=False, regex=True)
    excl_agenda = df["agenda_title"].fillna("").str.contains(EXCLUDE_KEYWORDS, case=False, regex=True)
    excl_subjects = df["subjects"].fillna("").str.contains(EXCLUDE_KEYWORDS, case=False, regex=True)
    security_df = df[
        (mask_title | mask_agenda | mask_subjects)
        & ~(excl_title | excl_agenda | excl_subjects)
    ].copy()
    security_df["year"] = pd.to_datetime(security_df["date"]).dt.year
    security_df = security_df[security_df["year"] >= START_YEAR].copy()

    print(
        f"Filtered {len(security_df):,} post-Cold War ({START_YEAR}+) voting rows across "
        f"{security_df['undl_id'].nunique():,} security & defense resolutions."
    )

    # Build country metadata from the full dataset so aliases cover all historical names
    country_rows = df[["ms_code", "ms_name", "date"]].dropna(subset=["ms_code", "ms_name"])
    country_rows = country_rows.sort_values("date")

    latest_names = country_rows.groupby("ms_code")["ms_name"].last().to_dict()
    historical_names = (
        country_rows.groupby("ms_code")["ms_name"]
        .apply(lambda s: sorted(set(str(x).strip() for x in s if pd.notna(x))))
        .to_dict()
    )

    # Vote stats per country within security & defense resolutions
    sec_valid = security_df[security_df["ms_vote"].isin(["Y", "N", "A"])].copy()
    sec_valid["year"] = pd.to_datetime(sec_valid["date"]).dt.year
    vote_stats = (
        sec_valid.groupby("ms_code")
        .agg(
            firstYear=("year", "min"),
            lastYear=("year", "max"),
            activeVotes=("ms_vote", "count"),
        )
        .to_dict(orient="index")
    )

    all_codes = sorted(security_df["ms_code"].dropna().unique().tolist())

    countries = []
    for code in all_codes:
        official = str(latest_names.get(code, code)).strip()
        display = format_country_name(code, official)

        alias_set = set()
        for hist in historical_names.get(code, []):
            if hist.lower() != display.lower():
                alias_set.add(hist.title())
        for extra in EXTRA_ALIASES.get(code, []):
            if extra.lower() != display.lower():
                alias_set.add(extra)

        stats = vote_stats.get(code, {"firstYear": None, "lastYear": None, "activeVotes": 0})
        countries.append(
            {
                "code": code,
                "name": display,
                "officialName": official,
                "aliases": sorted(alias_set),
                "firstYear": int(stats["firstYear"]) if stats["firstYear"] is not None else None,
                "lastYear": int(stats["lastYear"]) if stats["lastYear"] is not None else None,
                "activeVotes": int(stats["activeVotes"]),
            }
        )

    # Sort countries alphabetically by display name for clean UI presentation
    countries.sort(key=lambda c: c["name"].lower())
    code_to_idx = {c["code"]: i for i, c in enumerate(countries)}

    # Pivot votes for all security & defense resolutions
    votes = security_df[["undl_id", "date", "ms_code", "ms_vote"]].drop_duplicates(
        subset=["undl_id", "ms_code"]
    )
    vote_pivot = votes.pivot(index="undl_id", columns="ms_code", values="ms_vote")

    # Resolution metadata
    meta_cols = [
        "undl_id",
        "date",
        "session",
        "resolution",
        "title",
        "agenda_title",
        "subjects",
        "undl_link",
        "total_yes",
        "total_no",
        "total_abstentions",
        "total_non_voting",
    ]
    meta = security_df[meta_cols].drop_duplicates(subset=["undl_id"]).copy()
    meta["year"] = pd.to_datetime(meta["date"]).dt.year
    meta = meta.sort_values(["date", "undl_id"]).reset_index(drop=True)

    resolutions = []
    vote_strings = []
    num_countries = len(countries)

    # Align pivot columns to our sorted country order for fast row encoding
    ordered_codes = [c["code"] for c in countries]
    vote_pivot = vote_pivot.reindex(index=meta["undl_id"], columns=ordered_codes)

    for idx, row in meta.iterrows():
        undl_id = int(row["undl_id"])
        pivot_row = vote_pivot.iloc[idx]

        chars = []
        for val in pivot_row.values:
            if val in ("Y", "N", "A", "X"):
                chars.append(val)
            else:
                chars.append(".")
        vote_strings.append("".join(chars))

        resolutions.append(
            {
                "id": undl_id,
                "d": str(row["date"]),
                "y": int(row["year"]),
                "s": str(row["session"]) if pd.notna(row["session"]) else "",
                "r": str(row["resolution"]) if pd.notna(row["resolution"]) else "",
                "t": str(row["title"]).strip() if pd.notna(row["title"]) else "",
                "a": str(row["agenda_title"]).strip() if pd.notna(row["agenda_title"]) else "",
                "sub": str(row["subjects"]).strip() if pd.notna(row["subjects"]) else "",
                "u": str(row["undl_link"]).strip() if pd.notna(row["undl_link"]) else "",
                "ty": int(row["total_yes"]) if pd.notna(row["total_yes"]) else 0,
                "tn": int(row["total_no"]) if pd.notna(row["total_no"]) else 0,
                "ta": int(row["total_abstentions"]) if pd.notna(row["total_abstentions"]) else 0,
                "tx": int(row["total_non_voting"]) if pd.notna(row["total_non_voting"]) else 0,
            }
        )

    era_label = f"{int(meta['year'].min())}–{int(meta['year'].max())}"
    payload = {
        "meta": {
            "sourceFile": CSV_PATH.name,
            "dateMin": str(meta["date"].min()),
            "dateMax": str(meta["date"].max()),
            "yearMin": int(meta["year"].min()),
            "yearMax": int(meta["year"].max()),
            "totalResolutions": len(resolutions),
            "totalCountries": num_countries,
            "keywords": KEYWORDS,
        },
        "greatPowers": [
            {
                "code": "USA",
                "name": "United States",
                "articleName": "the United States",
                "short": "USA",
                "era": era_label,
                "color": "#2563eb",
                "index": code_to_idx["USA"],
            },
            {
                "code": "CHN",
                "name": "China",
                "articleName": "China",
                "short": "China",
                "era": era_label,
                "color": "#dc2626",
                "index": code_to_idx["CHN"],
            },
            {
                "code": "RUS",
                "name": "Russia",
                "articleName": "Russia",
                "short": "Russia",
                "era": era_label,
                "color": "#0f766e",
                "index": code_to_idx["RUS"],
            },
        ],
        "countries": countries,
        "resolutions": resolutions,
        "votes": vote_strings,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    js_content = (
        f"// Auto-generated by build_data.py from {CSV_PATH.name}\n"
        "window.UN_VOTING_DATA = "
        + json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
        + ";\n"
    )
    OUTPUT_PATH.write_text(js_content, encoding="utf-8")

    size_kb = OUTPUT_PATH.stat().st_size / 1024
    print(f"Wrote {OUTPUT_PATH} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    build_dataset()
