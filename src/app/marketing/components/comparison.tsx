import { Section, SectionHeading } from "./section-heading";

const ROWS = [
  ["Setup", "Already done", "An afternoon", "Months"],
  ["Revision control", "File names", "Built in", "Built in"],
  ["Change approvals", "Email threads", "Routed workflows", "Routed workflows"],
  ["Viewing CAD", "Download and open", "In the browser", "Depends"],
  ["BOMs", "One flat sheet", "Multi-level, with rollups", "Multi-level, with rollups"],
  ["Who runs it", "Whoever made the sheet", "Your team", "A dedicated admin"],
  ["Cost", "Free", "Free in beta", "Per seat, per year"],
] as const;

export function Comparison() {
  return (
    <Section id="compare">
      <SectionHeading
        eyebrow="Compare"
        title="More than a spreadsheet. Less than a rollout."
        center
      />
      <div className="mt-14 overflow-x-auto">
        <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="w-1/4 py-3 pr-4 text-left font-normal" />
              <th className="w-1/4 px-4 py-3 text-left font-medium text-muted-foreground">
                Spreadsheet
              </th>
              <th className="w-1/4 rounded-t-xl border-x border-t border-primary/25 bg-primary/8 px-4 py-3 text-left font-medium text-primary">
                PACE PDM
              </th>
              <th className="w-1/4 px-4 py-3 text-left font-medium text-muted-foreground">
                Enterprise PLM
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([label, sheet, pace, plm], i) => {
              const last = i === ROWS.length - 1;
              return (
                <tr key={label}>
                  <td className="border-t border-foreground/8 py-3.5 pr-4 font-medium">{label}</td>
                  <td className="border-t border-foreground/8 px-4 py-3.5 text-muted-foreground">
                    {sheet}
                  </td>
                  <td
                    className={`border-x border-t border-x-primary/25 border-t-foreground/8 bg-primary/8 px-4 py-3.5 ${
                      last ? "rounded-b-xl border-b border-b-primary/25" : ""
                    }`}
                  >
                    {pace}
                  </td>
                  <td className="border-t border-foreground/8 px-4 py-3.5 text-muted-foreground">
                    {plm}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
