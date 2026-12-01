---
type: analysis
title: Methodology & Multi-Year Coverage Notes (2016–2025)
parent: [[index]]
tags: methodology, data-quality, 2016-2025, analysis
---

# Methodology & Multi-Year Coverage Notes (2016–2025)

All records in the rebuilt dataset are normalized to **incidence rates per 10,000 inhabitants** (`rate_per_10k`), extracted from official OIJ and MSP statistical annexes published by the Observatorio de la Violencia (MJP Costa Rica).

## Clean Multi-Year Summary (Sum of Provincial Annual Rates /10k)

| Year | Homicidio | Robo | Hurto | Violación |
|---|---|---|---|---|
| 2016 | 17.49 | 407.83 | 148.85 | 15.11 |
| 2018 | 15.99 | 485.82 | 226.71 | 13.28 |
| 2019 | 15.07 | 479.18 | 227.11 | 25.99 |
| 2020 | 13.81 | 308.41 | 77.00 | 13.10 |
| 2021 | 17.16 | 331.55 | 93.01 | 13.88 |
| 2022 | 19.30 | 324.35 | 244.78 | 15.41 |
| 2023 | 21.39 | 401.49 | 168.21 | 14.43 |
| 2024 | 0.00 | 330.19 | 166.64 | 0.00 |
| 2025 | 168.86 | 2,820.71 | 683.51 | 113.03 |

## Key Data Quality Fixes Applied

1. **Removed erroneous 2021 duplicate (`anexo_estadistico_oij_21_0`)**: The earlier 10x spike in 2021 was caused by an unnormalized duplicate file; `anexo_estadistico_oij_2021.json` is the canonical 2021 OIJ dataset.
2. **Central canton disambiguation**: Central cantons sharing names with provinces (`San José`, `Alajuela`, `Cartago`, `Heredia`, `Puntarenas`, `Limón`) are preserved at canton/district level rather than collapsed into province totals.
3. **Spanish decimal precision**: PDF comma-decimal rates (e.g. `1262,14`, `0,4`) are preserved as floats instead of rounded or stripped into integers.
4. **2016 & 2023–2025 PDF annexes**: Extracted directly from official OIJ and MSP Atlas PDFs with 7/7 province coverage.
