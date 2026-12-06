// Generates src/engine/rules/RULES.md from rules.json (owner: rules).
// Facts (statements, parameters, sources, verification, interpretations, inputs) come from rules.json,
// so they cannot drift. The "How it is checked" text is written by hand, once per rule.
// Run: node src/engine/rules/gen_rules_doc.mjs
import { readFileSync, writeFileSync } from "node:fs";
const rf = JSON.parse(readFileSync(new URL("./rules.json", import.meta.url), "utf-8"));

const HOW = {
  R1: ["Reads the zone code and the building type. Pass when the code is Y.10 and the type is not among the uses prohibited in cl. 17 of the plan (the 29 listed uses). Multi-family residential is not prohibited.", "Unknown if the zone code is missing."],
  R2: ["Reads whether the whole plot lies inside a Y.10 polygon (checked live against the BMA zoning layer for plots drawn on the map).", "Containment is checked once at the nominal plot, not at the expanded plot bound; that is stated as an unchecked item, so the result is at most Conditional."],
  R3: ["Looks for a public road that abuts the plot, with continuity to the wider network known. Pass when there is one; Fail when the only abutting roads are known not to be public; Unknown when public status or continuity is not established.", "Road width, continuity and public status are approximate inputs: each carries its own source and tolerance and each is tested at both bounds."],
  R4: ["Plan floor area ÷ plot area ≤ 8, for every reading of planGFA (balconies counted or not, parking counted or not, basements counted or not) and for the plot at its contracted, nominal and expanded bounds.", "Unknown if the design has no floor area or a plot bound cannot be built."],
  R5: ["Applies only if the design claims a FAR bonus. With no claim the rule is Not applicable (Pass, labelled). A claim fails unless evidence for it is recorded; a claim with evidence is Unknown, because no bonus rule is encoded."],
  R6: ["Open space ÷ plan floor area (as a percentage) ≥ 4 %, for every planGFA reading and every plot bound. Open space is the plot minus the building's ground footprint."],
  R7: ["Water-permeable planted area ≥ 50 % of open space, measured against the open space provided or the minimum required (both readings are run). The design supplies its planted ground as polygons.", "By default planting over a basement slab, and the fire road, do not count. Both are interpretation questions with default No."],
  R8: ["Open space ≥ 30 % of the plot (residential), at every plot bound."],
  R9: ["For each public road fronting the plot, measures how far the building line is from the road (centreline or road line, depending on the road width) and compares it with the distance the road's width requires. No part of the building may project into the setback. Road width is an approximate input, tested at both bounds. A road of unknown public status is tested both ways and the result is capped at Conditional."],
  R10: ["Distance from every wall to the plot boundary: 2 m or 3 m for walls with openings (by height), 2 m open space all round buildings over 15 m, and 6 m from other owners' land and public roads for high-rise or extra-large buildings (above and below ground). Measured at the contracted and expanded plot bounds."],
  R11: ["Height plane: no point of the building may be higher than 2 × its horizontal distance to the opposite side of the nearest public road. The road width, the road crown level and the plot are approximate inputs, so it is run at both bounds of each. The height is measured above the road crown and above site grade (both readings). Roads of unknown public status are tested as public at their most restrictive plausible position, and the result is capped at Conditional.", "If a road crown level is not given, the approved default applies (site grade ± 0.5 m), marked assumed, never surveyed, and the result is capped at Conditional."],
  R12: ["Classifies the building: high-rise (≥ 23 m to the roof deck), large (> 2,000 m², or ≥ 15 m high with > 1,000 m²) or extra-large (≥ 10,000 m²). Pass when the classification is the same at every bound; Conditional when it flips with the plot tolerance."],
  R13: ["Applies to high-rise or extra-large buildings. Checks a plot side ≥ 12 m long on a public road of ≥ 10 m (≥ 18 m if the floor area exceeds 30,000 m²) that continues to another road of that width, and a 12 m wide strip kept open for fire appliances. Below the thresholds it is Not applicable (Pass, labelled)."],
  R14: ["Applies to high-rise or extra-large buildings. Checks a fire road ≥ 6 m wide, uncovered, all round the building (it may lie in setback zones); a fire-appliance bay ≥ 3 × 10 m, open and not under a link bridge; and an ambulance bay ≥ 2.40 × 7 m with ≥ 2.85 m clear height and ≤ 60 m from the fire lift. Bays must be rectangles. The ambulance walking distance is declared by the design, not measured.", "MR33 cl. 29/1(1) also requires the appliance bay to be nearest the external fire-brigade inlet. The clause states no distance, so a declared inlet position is disclosed, not checked, and the rule stays at most Conditional. Below the thresholds the rule is Not applicable (Pass, labelled)."],
  R15: ["Plan cl. 17 sets no road-width condition for multi-family residential in Y.10 (confirmed). The plan's general provisions are not reviewed, so the rule shows Pass on cl. 17 but is capped at Conditional."],
  R16: ["Applies when the design has more than one building. Compares the distance between buildings on the same plot with the opening-wall distances of MR55 cl. 48 (for example ≥ 6 m between buildings 9–23 m high). Heights outside 9–23 m are Unknown. A single building is Not applicable (Pass, labelled). The 2543 wording of MR55 cl. 48 differs in structure from the consolidated text, so the source stays secondary."],
  R17: ["Applies when the design has basements. Basements of a high-rise or extra-large building keep ≥ 6 m from other owners' land and public roads, are not used for habitation, and stay out from under the fire road unless that is allowed (interpretation question, default Not allowed). Deep basements (≥ 3 levels or ≥ 7 m below the road) trigger lift and escape-stair requirements that are disclosed, not geometrically checked. No basement is Not applicable (Pass, labelled)."],
  R18: ["Reads the Gazette-derived Don Mueang/Suvarnabhumi safety-zone overlay. State absent gives Pass. Inside a zone gives Conditional: Air Navigation Act B.E. 2497 s. 59 requires prior written permission from the aviation authority, whether or not the indicative Gazette-map height is exceeded. The map-derived height is disclosed when available; fringe cases the simplified geometry cannot prove outside remain Unknown."],
  R19: ["Reads each special control area the plot meets. A stated height limit above site grade is checked (Fail if exceeded). BMA retail/signs areas with encoded restrictions pass for a condominium when none matches. Victory Monument MR B.E. 2563 cl. 1 gives Conditional facade controls (cream walls, dark-grey roof, non-reflective facade) inside 300 m. Phahonyothin MR No. 3/4 remains Unknown because its full effect is not encoded; if applicable it is Conditional, never Fail. State absent gives Pass."],
  R20: ["Required stalls = the larger of (a) one per unit of 60 m² or more (readings: those units only, or all units if any reaches 60 m²) and (b) one per 120 m² of building floor area for large buildings (floor area including or excluding parking). Provided stalls are counted only from a physically validated layout (stalls, aisles, columns, ramps, cores and circulation). Every reading is run; Pass only if all pass.", "Without a validated layout the result is Unknown, labelled \"Unverified: layout not established\". A stall count estimated from area never passes."],
  R21: ["Reads the physical validator's checks for stall dimensions, aisle widths, every stall reaching an aisle, and circulation connected to the street, and compares each vehicle entrance width with the two-way (6 m) or one-way driveway width. Pass is capped at Conditional because turning areas at dead-end aisles are not encoded."],
  R22: ["Reads the validator's ramp and clear-height checks (slope, run rise, landings, headroom), and checks that a ground ramp starts at least 6 m from each vehicle entrance and, when the design gives them, each building entrance. Without building entrances that is stated as unchecked. MR41 cl. 4 (clear height) is confirmed against the official Gazette scan, while ramp values remain on Bangkok bylaw cl. 99-100."],
  R23: ["Checks each vehicle entrance: it sits on the frontage of its road, and is the required distance from the nearest junction and bridge-ramp point (straight-line distance, with the point's own tolerance applied at both bounds). A junction point on a road of unknown public status can only give Conditional. Also checks the access-road width conditions for larger parking counts."],
  R24: ["Residential building with ≥ 80 units or ≥ 4,000 m² floor area needs an approved Environmental Impact Assessment. This is external approval, so the best status is Conditional."],
  R25: ["Checks that the building's road-facing line is longer than 1/8 of its outer perimeter and within 20 m of the public way. If not, the front open space alternative (cl. 52(6)) is not encoded, so the result is Unknown, never Fail."],
  R26: ["Composite: the worst status of its component rules (R9, R10, R11, R14, R17, R18, R19). It has no source or parameters of its own."],
};

const esc = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
const keyCount = (r) => rf.interpretations.filter((q) => q.ruleIds.includes(r.id)).reduce((n, q) => n * q.defaultApplicable.length, 1);

let o = `# How each rule is checked

Generated from \`src/engine/rules/rules.json\` by \`gen_rules_doc.mjs\` (do not edit by hand; edit the generator). Contract version ${rf.contractVersion}. Facts only.

## What a status means

Every compliance check shows exactly one of four statuses.

- **Pass**: every case run passes, and nothing the rule depends on is unconfirmed or assumed. The cases are every applicable interpretation reading and, for each approximate input, its contracted and expanded bound. If every case passes but a source is not confirmed, an input is assumed, or an external approval is needed, the result is capped at Conditional and the cap is stated. "Not applicable" results (shown as Pass, labelled) come from a design fact or a confirmed threshold and carry no caps.
- **Fail**: every case run fails.
- **Conditional**: at least one case fails but not all (for example it passes at the nominal plot but fails at the contracted bound); or a case is itself Conditional; or every case passes but the result is capped as described under Pass. The reason is always stated.
- **Unknown**: a required case is missing, or any single case is Unknown (a needed input or rule is missing, a bound cannot be built, for example the plot collapses at its tolerance, or the check is not implemented). One Unknown case makes the whole rule Unknown. Unknown never uses Pass styling.

Cases: each rule runs once per combination of its interpretation readings and its input cases. Input cases are the plot at its contracted bound (−tolerance), nominal and expanded bound (+tolerance), plus the road width, continuity and public-status cases a rule reads. The status is the aggregate over all cases, in this order: a missing or Unknown case gives Unknown; all Fail gives Fail; a mix with any Fail gives Conditional; any Conditional case gives Conditional; otherwise Pass, subject to the caps above.

Each result shows its input sources and tolerances beside it. Legal area measures (plot area, footprint, plan GFA, BCA floor area, open space, permeable area, saleable area) are kept separate; no rule reuses another rule's total.

## Plot bounds (contract v4)

A plot boundary is approximate, with a tolerance d. Every rule that reads the plot runs at three plots: the drawn plot, the contracted bound (every point at least d inside the plot) and the expanded bound (every point within d of it), each computed 1 cm conservatively. The true plot, whatever its exact shape, lies between the two, so a Pass holds for any plot in between. The drawn ring is never changed.

- A drawn edge shorter than the shrink has no counterpart at the contracted bound; the plot does not collapse. The evaluation discloses, for each drawn edge, how many parts of the bound come from it and their length.
- A road whose frontage edges all vanish at a bound has its edge checks (setback, height plane, access, entrance placement) Unknown at that bound only, with the reason. Other roads are unaffected.
- The contracted bound can split into several pieces. Its area is the sum of the pieces and FAR (R4) uses it. Rules that need the boundary geometry (setbacks, height planes, frontage, access, open space and planting measured against the plot ring) are Unknown at that bound, with the reason: they are never evaluated on one piece of the plot alone.
- The plot is "collapsed" (every case at that bound Unknown) only when the contracted region is empty or under 1 m².
- Zone containment (R2) is checked by the map against the BMA layer for the drawn plot; the expanded bound is not yet checked and is stated as an unchecked item.

## Source verification labels

- **confirmed**: every clause cited was read in the Royal Gazette scan (docs/sources/gazette/) and agrees with the consolidated text. Caveats are in each note.
- **secondary**: taken from a consolidated or summary text; not read in the Gazette.
- **unverified**: no source text in hand.

## Interpretation questions

| Question | Rules | Options | Default applicable |
|---|---|---|---|
${rf.interpretations.map((q) => `| ${esc(q.id)}: ${esc(q.question)} | ${q.ruleIds.join(", ")} | ${q.options.map((x) => x.id).join(" / ")} | ${q.defaultApplicable.join(" + ")} |`).join("\n")}

Rules run every default-applicable option; the strictest governs.

## Approved default inputs

${rf.toleranceDefaults.map((d) => `- **${d.input}**: ${d.tolerance.kind} ${d.tolerance.value} ${d.tolerance.unit} (${d.tolerance.basis}). ${esc(d.rationale ?? "")}`).join("\n")}

## Rules

`;
for (const r of rf.rules) {
  o += `### ${r.id}. ${r.title}\n\n`;
  o += `- **Rule** (${r.category}; applies: ${r.appliesWhen}; building types: ${r.buildingTypes.join(", ")}): ${r.statement}\n`;
  o += `- **Interpretation readings run**: ${keyCount(r)} per input case${rf.interpretations.filter((q) => q.ruleIds.includes(r.id)).length ? " (" + rf.interpretations.filter((q) => q.ruleIds.includes(r.id)).map((q) => q.id).join(", ") + ")" : ""}\n`;
  o += `- **Approximate inputs tested at both bounds**: ${r.approximateInputs.length ? r.approximateInputs.join(", ") : "none"}\n`;
  o += `- **Other inputs read**: ${r.inputs.length ? r.inputs.join(", ") : "none"}${r.datums?.length ? "; datums: " + r.datums.join(", ") : ""}${r.areaMeasures?.length ? "; area measures: " + r.areaMeasures.join(", ") : ""}\n`;
  if (r.requiresExternalApproval) o += `- **External approval required**: yes (best status Conditional)\n`;
  o += `\n**How it is checked.** ${(HOW[r.id] ?? ["(not described)"]).join(" ")}\n\n`;
  const ps = Object.entries(r.params);
  if (ps.length) {
    o += `| Parameter | Value | Source (clause) | Verification |\n|---|---|---|---|\n`;
    for (const [k, p] of ps) o += `| ${k} | ${p.value === null ? "(none)" : p.value + (p.unit ? " " + p.unit : "")} | ${esc(p.provenance.instrument)} — ${esc(p.provenance.clause)} | ${p.provenance.verification} |\n`;
    o += "\n";
  }
  if (r.notes?.length) o += r.notes.map((n) => `> ${esc(n)}`).join("\n") + "\n\n";
}
writeFileSync(new URL("./RULES.md", import.meta.url), o);
console.log("wrote RULES.md", o.length, "chars");
