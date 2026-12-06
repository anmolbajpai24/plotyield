# Royal Gazette source texts (to be saved by the user)

The Royal Gazette site (ratchakitcha.soc.go.th) blocks automated fetches, and we do not bypass that. The user opens each document in their own browser and saves it here under the exact file name given. Rules (gm-rules) reads these files and does not edit them. It cross-checks the listed clauses and only then marks a value `confirmed`, citing the Gazette and the PDF's sha256. Any difference from the ASA consolidated text goes to the director before a value changes.

How to find each document: search ratchakitcha.soc.go.th by volume (เล่ม), part (ตอน) and date. Page numbers aren't known yet.

## Required (5)

| Save as | Instrument | Gazette | Clauses to check |
|---|---|---|---|
| `mr33-1992.pdf` | Ministerial Regulation No. 33 (B.E. 2535) | vol. 109, part 11, 17 Feb 2535 | cl.1: definitions of high-rise (23 m) and extra-large building |
| `mr50-1997.pdf` | Ministerial Regulation No. 50 (B.E. 2540), amending MR33 | vol. 114, part 67 ก, 11 Nov 2540 | cl.2 road ≥10/18 m, 12 m frontage; cl.3 6 m fire road; cl.4 6 m from boundaries, above and below ground; cl.6 open space ≥30 % |
| `mr55-2000.pdf` | Ministerial Regulation No. 55 (B.E. 2543) | vol. 117, part 75 ก, 7 Aug 2543 | cl.33, 41, 44 paras 1–2, 45–46, 50 |
| `mr68-2020.pdf` | Ministerial Regulation No. 68 (B.E. 2563), amending MR55 | vol. 137, part 98 ก, 3 Dec 2563 | cl.3 only: MR55 cl.44 para 3 (roof structures) |
| `bkk-bylaw-2001.pdf` | Bangkok Building Control Bylaw B.E. 2544 (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) | vol. 118, special part 75 ง, 3 Aug 2544 | cl.5 definitions; cl.49, 50, 52(1), 53, 54, 55; parking cl.83–86 and 88–91; ramps cl.99–100 |

## Optional (only if time allows; the bylaw already covers these numbers)

| Save as | Instrument | Gazette |
|---|---|---|
| `mr41-1994.pdf` | Ministerial Regulation No. 41 (B.E. 2537), cl.4 (2.10 m clear height over parking) | reportedly vol. 111, part 37 ก, 31 Aug 2537; confirm on the search page |
| `mr7-1974.pdf` | Ministerial Regulation No. 7 (B.E. 2517), cl.2(3), 3(1)(ค), 8 | vol. 91, part 86, 21 May 2517 |
| `mr64-2012.pdf` | Ministerial Regulation No. 64 (B.E. 2555) | vol. 129, part 112 ก, 30 Nov 2555 |

Source of this list: gm-rules, Sun 6 Dec 2026, from the ASA consolidated texts' Gazette references.

## Files received (saved by the user, Sun 6 Dec 03:32–03:43 IST)

| File | Bytes | sha256 |
|---|---|---|
| `bkk-bylaw-2001.pdf` | 25,28,938 | `b8fcbee692ecc706118e7046e2aa61c6ff5f57cbf06b10b877647b63891c3278` |
| `mr33-1992.pdf` | 7,74,254 | `69bb04d266e2660c986b4700024399817c599b96ac8ed68ca4a69db3bf5027f2` |
| `mr50-1997.pdf` | 4,28,896 | `cf9fd886405953511d516a3831dcca72b40367bbaa97dbe1f6bb88e5f64da05c` |
| `mr55-2000.pdf` | 7,77,184 | `714c0b2db79f74ea54f86b6468ce67594cbe7331485423a35595b3545f5e45a7` |
| `mr68-2020.pdf` | 1,09,649 | `e115e7ad2683fec76189f4f812e5ae7f56031050d28eb460dd107f462f0d7e7d` |

The director checked that each file is a PDF (%PDF- header). Rules verifies that each one is the cited Gazette issue (volume, part, date) before relying on it.

