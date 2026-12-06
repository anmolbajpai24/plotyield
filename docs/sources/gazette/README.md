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

## Optional second batch (requested Sun 6 Dec ~14:33 IST)

References come from rules' ASA source notes, and their mastheads are unchecked. Search ratchakitcha.soc.go.th by volume (เล่ม) and part (ตอน). The B.E. years for 58, 61 and 66 are inferred from the volume numbers.

| Priority | Save as | Instrument | Gazette | Effect |
|---|---|---|---|---|
| **1** | `mr69-2021.pdf` | MR69 (B.E. 2564), amends MR33 and adds cl. 29/1 fire and ambulance bays | vol. 138, part 38 ก, 4 Jun 2564 | R14 can reach Pass on both high-rise designs, with the bays modelled |
| 2 | `mr41-1994.pdf` | MR41 (B.E. 2537), cl. 4: 2.10 m clear height over parking | reportedly vol. 111, part 37 ก, 31 Aug 2537 | Firms up R22 |
| 3 | `mr58.pdf` | MR55 amendment No. 58 | vol. 120, part 13 ก (≈ B.E. 2546) | Removes the "not read" caveat; R16 |
| 3 | `mr61.pdf` | MR55 amendment No. 61 | vol. 124, part 17 ก (≈ B.E. 2550) | Same |
| 3 | `mr66.pdf` | MR55 amendment No. 66 | vol. 133, part 72 ก (≈ B.E. 2559) | Same |

## Third batch: site A overlays (requested Sun 6 Dec ~14:33 IST, from map)

Site A lies inside two BMA bylaw areas (BMA layer BMAGI_Planing/MapServer/2). Rules needs their text to decide whether either one limits a residential condominium. The airport item is needed to close R18.

| Priority | Save as | Document | Link |
|---|---|---|---|
| **1** | `bkk-retail-bylaw-2548.pdf` | BMA bylaw on retail/wholesale commercial buildings B.E. 2548 (area 3, which includes site A). Gazette vol. 122 special part 36 ง p. 5, 30 Apr 2548 (masthead read by rules; earlier lists said 31 ง) | https://www.ratchakitcha.soc.go.th/DATA/PDF/2548/00156929.PDF |
| **1** | `bkk-signs-bylaw-2549.pdf` | BMA bylaw on signs B.E. 2549 (area 3). Gazette vol. 123 part 31 ง p. 127, 23 Mar 2549 | https://www.ratchakitcha.soc.go.th/DATA/PDF/2549/00185224.PDF |
| **2** | `caat-obstacle-guidance.pdf` | CAAT Guidance Material for Control of Obstacle (2022). Not the instrument in force; rules decides whether it is enough | https://www.caat.or.th/wp-content/uploads/2022/08/Guidance-Material-for-Control-of-Obstacle.pdf |

Better than item 2, if obtainable: the current Gazette notices designating the air navigation safety zones for Suvarnabhumi (VTBS) and Don Mueang (VTBD) under the Air Navigation Act B.E. 2497 s. 58–59, or a CAAT height check for the site. Site A is about 17.5 km from Suvarnabhumi and 21.1 km from Don Mueang (BMA layer 43).

## Files received (saved by the user, Sun 6 Dec 03:32–03:43 IST)

| File | Bytes | sha256 |
|---|---|---|
| `bkk-bylaw-2001.pdf` | 25,28,938 | `b8fcbee692ecc706118e7046e2aa61c6ff5f57cbf06b10b877647b63891c3278` |
| `mr33-1992.pdf` | 7,74,254 | `69bb04d266e2660c986b4700024399817c599b96ac8ed68ca4a69db3bf5027f2` |
| `mr50-1997.pdf` | 4,28,896 | `cf9fd886405953511d516a3831dcca72b40367bbaa97dbe1f6bb88e5f64da05c` |
| `mr55-2000.pdf` | 7,77,184 | `714c0b2db79f74ea54f86b6468ce67594cbe7331485423a35595b3545f5e45a7` |
| `mr68-2020.pdf` | 1,09,649 | `e115e7ad2683fec76189f4f812e5ae7f56031050d28eb460dd107f462f0d7e7d` |

The director checked that each file is a PDF (%PDF- header). Rules verifies that each one is the cited Gazette issue (volume, part, date) before relying on it.

### Second batch received

| File | Bytes | sha256 |
|---|---|---|
| `mr69-2021.pdf` | 972,263 | `41a261bcaf824bef129231fc3d9157baf354f09c80d6b5211e89ca15eccbd75b` |

Saved by the user Sun 6 Dec 17:39 IST. The %PDF- header is checked. Rules verifies the masthead.

### Overlay and amendment batch received

Official Gazette/CAAT files:

| File | Bytes | sha256 |
|---|---:|---|
| `bkk-retail-bylaw-2548.pdf` | 2,090,959 | `7283ecb07753b933f2e289d1a5d30322c033de1d4091584387a64f92bde133a5` |
| `bkk-signs-bylaw-2549.pdf` | 369,621 | `e128b92035b71d1b75cd07bb3f556f1db292ec83e1542c6cff42b2774d59ca89` |
| `caat-obstacle-guidance.pdf` | 662,694 | `3fe2f7c073d5b669e73df791d9e35c5133ef2e691c61c43924b674fe83ffd70f` |
| `mr61.pdf` | 75,859 | `2192f323666cea58947ff8451c5d18c29a140701c2fd2f59dab187c8bbdf98d9` |
| `mr64-2012.pdf` | 57,057 | `4a90aae6f36c343b32c4d66ad092dae03d4ef3fd50583f2be10b69b24539bf3b` |

Unofficial copies (secondary evidence at most):

| File | Bytes | sha256 |
|---|---:|---|
| `mr7-1974-unofficial.pdf` | 279,232 | `88eb68dff1710b8a3b55d9e9fafda233bae51b9c96b352516cb8cfe533190593` |
| `mr41-1994-unofficial.pdf` | 54,589 | `d05f5559ce44252bab47058356bd7fe59aa97018e756a1cb0f9d1f0a6e02eb35` |
| `mr58-unofficial.pdf` | 31,517 | `9cdaf05e03c97b60ada9b0d9188398b269a3a3eca44e0845940f79fc74705aef` |
| `mr66-unofficial.pdf` | 46,162 | `f6537785529e5e263b0ab8d6006707d1ab5cd202bf0982f9cf590f155d99f567` |

Checked Sun 6 Dec 2026: each file is a PDF. The official BMA retail and signs PDFs have text-layer mastheads matching the cited Gazette volume/part/date. The CAAT document is guidance, not the air-navigation-zone instrument in force. MR61 and MR64 have text-layer Gazette mastheads; the unofficial copies are not evidence above `secondary` even where their text matches.

### Gazette rule-status batch received

Official Gazette PDFs used for the R18/R19/R22 status update:

| File | Gazette masthead checked | sha256 |
|---|---|---|
| `donmueang-safety-zone-2540.pdf` | Don Mueang air navigation safety zone notice, vol. 114 part 86 ง pp. 5-7, 28 Oct 2540 | `78d7de34f4db77294e32867109e522a57322ab844d513cd754bda188a46f6c74` |
| `suvarnabhumi-safety-zone-2551.pdf` | Suvarnabhumi air navigation safety zone notice, vol. 125 special part 26 ง p. 5, 6 Feb 2551 | `7d9a6209a9a56632dc8207399e6babaded8cc958f8e374aa6953fec1322c4e69` |
| `victory-monument-mr-2563.pdf` | Victory Monument Ministerial Regulation, vol. 137 part 41 ก pp. 33-35, 9 Jun 2563 | `4599866d77b5e2db5068befdc3a220c5a4cb4f718110d80d1577972fa687b822` |
| `mr3-2498-phahonyothin.pdf` | Ministerial Regulation No. 3 (B.E. 2498), vol. 72 part 73 special pp. 1-5, 13 Sep 2498 | `5e8d14ed4ca731ec273bb37e8f168c909fd2139b1d6c73b403f453aec819c70d` |
| `mr4-2503-phahonyothin.pdf` | Ministerial Regulation No. 4 (B.E. 2503), vol. 77 part 112 special pp. 45-47, 27 Dec 2503 | `4b6086a665361de7b372add29e0d45aceb77fe633202559aeadb304dbc9edc3d` |
| `mr41-1994.pdf` | Ministerial Regulation No. 41 (B.E. 2537), vol. 111 part 37 ก p. 25, 31 Aug 2537 | `00703990bdc4a7361fa14c1c1ab79e74fe77daa89ea18ab605bbc7b26b4886b7` |

These are the evidence for the confirmed Gazette citations in R18, R19 and R22. The Don Mueang notice is issued under Air Navigation Act s.58 and does not itself contain the s.59 permit text; s.59 is cited separately for the approval condition.
