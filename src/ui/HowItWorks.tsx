import { StatusLegend } from './StatusBadge';

/** Plain-language explanation of the four statuses, the tolerance rule and where the data comes from. */
export function HowItWorks() {
  return (
    <section className="panel how" aria-label="How this works" data-testid="how-it-works">
      <p>
        You pick a plot; the tool checks it against the Bangkok building rules for a condominium on Y.10 land, builds concept
        designs for it, and shows what each design does and does not satisfy. It is an early-stage feasibility study, not a
        permit approval.
      </p>

      <h3>The four statuses</h3>
      <StatusLegend />
      <p className="hint">Conditional and Unknown are never shown as a pass, and neither is hidden to make a result look tidier.</p>

      <h3>When a result can be a Pass</h3>
      <p>
        A Pass needs a confirmed rule, and the design must comply under every applicable legal reading and at both ends of every
        approximate input: the plot boundary shrunk and grown by its stated tolerance, the road width and the road level. Each
        result shows where its inputs came from and how far they could be off. If a case fails the result is not a Pass; if an
        input is missing or only assumed, it is at best Conditional.
      </p>

      <h3>Where the data comes from</h3>
      <ul>
        <li>Zoning and road layers: Bangkok Metropolitan Administration (BMA) City Planning Department open data.</li>
        <li>Plot outlines and surrounding buildings: OpenStreetMap contributors (ODbL), and BMA building data (surveyed 2008).</li>
        <li>Basemap: OpenFreeMap, with OpenStreetMap data.</li>
        <li>Rules: Thai building regulations (Royal Gazette ministerial regulations and the Bangkok building bylaws), each with its source clause and how far it has been verified.</li>
      </ul>
      <p className="hint">
        Plot boundaries are approximate, never surveyed. The rule register (RULES.md) and the decision log (DECISIONS.md) are in
        the project repository.
      </p>
    </section>
  );
}
