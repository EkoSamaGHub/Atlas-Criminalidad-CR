---
type: analysis
title: Methodology & Multi-Year Coverage Notes (2016–2025)
parent: [[index]]
tags: methodology, data-quality, 2016-2025, analysis
---

# Methodology & Multi-Year Coverage Notes (2016–2025)

All records in the rebuilt dataset are normalized to **incidence rates per 10,000 inhabitants** (`rate_per_10k`). Robbery, theft and homicide are counted case by case from the OIJ open-data case records (Estadísticas Policiales, CC BY 4.0) and divided by INEC district populations (estimates and projections, 2025 edition), the same way every year; the official tables changed what they count from year to year and miss some years. Rape and the MSP figures are extracted from the official OIJ and MSP statistical annexes published by the Observatorio de la Violencia (MJP Costa Rica).

## Clean Multi-Year Summary (Sum of Provincial Annual Rates /10k)

| Year | Homicidio | Robo | Hurto | Violación |
|---|---|---|---|---|
| 2016 | 6.62 | 406.30 | 293.52 | 15.11 |
| 2017 | 7.30 | 410.32 | 292.08 | 0.00 |
| 2018 | 6.37 | 443.50 | 285.13 | 13.28 |
| 2019 | 6.46 | 427.75 | 276.40 | 25.99 |
| 2020 | 6.50 | 313.92 | 170.41 | 13.10 |
| 2021 | 8.24 | 327.80 | 197.40 | 13.88 |
| 2022 | 9.21 | 368.45 | 245.01 | 15.41 |
| 2023 | 11.80 | 354.47 | 239.83 | 14.61 |
| 2024 | 10.39 | 307.86 | 204.54 | 0.00 |
| 2025 | 9.93 | 264.59 | 195.38 | 12.80 |

## Key Data Quality Fixes Applied

1. **Removed erroneous 2021 duplicate (`anexo_estadistico_oij_21_0`)**: The earlier 10x spike in 2021 was caused by an unnormalized duplicate file; `anexo_estadistico_oij_2021.json` is the canonical 2021 OIJ dataset.
2. **Central canton disambiguation**: Central cantons sharing names with provinces (`San José`, `Alajuela`, `Cartago`, `Heredia`, `Puntarenas`, `Limón`) are preserved at canton/district level rather than collapsed into province totals.
3. **Spanish decimal precision**: PDF comma-decimal rates (e.g. `1262,14`, `0,4`) are preserved as floats instead of rounded or stripped into integers.
4. **2016 & 2023–2025 PDF annexes**: Extracted directly from official OIJ and MSP Atlas PDFs with 7/7 province coverage.
5. **Robbery, theft and homicide from the OIJ case records**: these replace the annex figures for those crimes (`source` = `oij_casos_por_distrito.json`; each row carries `cases` and `population`). Districts the OIJ lists on their own only from a given year are counted together with the district their cases were filed under before it.
