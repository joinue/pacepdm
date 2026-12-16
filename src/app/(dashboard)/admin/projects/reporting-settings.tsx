"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FormattedDate } from "@/components/ui/formatted-date";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionLabel } from "@/components/ui/section-label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  ESCALATE_WEEKS_MAX,
  GRACE_DAYS_MAX,
  WEEKDAYS,
  type ReportingFormState,
  type ReportingFormValues,
} from "@/lib/projects";
import { ReportingPreview } from "./reporting-preview";

interface Person {
  id: string;
  fullName: string | null;
}

type DayKey = "updateDueDow" | "leadReminderDow" | "chaseDow" | "digestDow";
type TimeKey =
  "updateDueTime" | "leadReminderTime" | "chaseTime" | "digestTime" | "workdayStart" | "workdayEnd";
type ListKey = "chaseUserIds" | "escalateUserIds" | "alertUserIds" | "digestUserIds";

/** The four lists a person can be on, in the order their columns are drawn. */
const LISTS: ReadonlyArray<{ key: ListKey; label: string; hint: string }> = [
  {
    key: "chaseUserIds",
    label: "Chase list",
    hint: "Gets the list of late cards each week, to chase them.",
  },
  {
    key: "escalateUserIds",
    label: "Escalation",
    hint: "Told when a card has missed its update too many weeks in a row.",
  },
  {
    key: "alertUserIds",
    label: "Same-day alerts",
    hint: "Told the same day a target date slips or a card is blocked.",
  },
  { key: "digestUserIds", label: "Weekly digest", hint: "Gets the weekly digest." },
];

/**
 * What the form sends. `reportingSince` is the server's to set: it is stamped
 * when reporting is switched on, never taken from the browser.
 */
function valuesOf(state: ReportingFormState): ReportingFormValues {
  const values: Partial<ReportingFormState> = { ...state };
  delete values.reportingSince;
  return values as ReportingFormValues;
}

/** One setting: what it is and what it does on the left, its control on the right. */
function Setting({
  label,
  hint,
  children,
}: {
  label: React.ReactNode;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-48 flex-1 space-y-0.5">
        {label}
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

/**
 * Weekly reporting: the part of the board that replaces status emails.
 *
 * Off by default. A workspace that never switches it on has a plain board
 * that sends nothing on a schedule. Everything here is the workspace's own
 * choice: its timezone, its deadline, its working hours, and the people on
 * each list. Only people who can see the board can be put on a list, because
 * every list emails the names of cards.
 *
 * The schedule is one setting per row, with space and no rule between rows
 * (docs/decisions/ios-design.md). The four lists are one table, a row per
 * person and a column per list, so who is told what is all on screen at
 * once: as four scrolling boxes, a person ticked below the fold looked like
 * a list with nobody on it.
 *
 * Nothing is saved until Save, and the server's reason is shown if it
 * refuses: switching on without a timezone is the usual one.
 */
export function ReportingSettings({
  initial,
  people,
}: {
  initial: ReportingFormState;
  people: Person[];
}) {
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState<ReportingFormValues>(() => valuesOf(initial));
  const [saving, setSaving] = useState(false);
  const mounted = useHasMounted();

  // The browser's list of zone names, as suggestions. Read after mount: the
  // server's list and the browser's need not match.
  const zones = useMemo(
    () =>
      mounted && typeof Intl.supportedValuesOf === "function"
        ? Intl.supportedValuesOf("timeZone")
        : [],
    [mounted]
  );

  const set = <K extends keyof ReportingFormValues>(key: K, value: ReportingFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const toggle = (key: ListKey, id: string, on: boolean) =>
    set(key, on ? [...new Set([...values[key], id])] : values[key].filter((other) => other !== id));

  const turningOn = values.reportingEnabled && !saved.reportingEnabled;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await fetchJson<ReportingFormState>("/api/project-settings", {
        method: "PUT",
        body: values,
      });
      setSaved(result);
      setValues(valuesOf(result));
      toast.success(
        turningOn
          ? "Reporting is on"
          : saved.reportingEnabled && !result.reportingEnabled
            ? "Reporting is off"
            : "Reporting settings saved"
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  /** A time of day. Named by `label`, or by the <Label> that points at `id`. */
  const time = (key: TimeKey, label: string | null, id?: string) => (
    <Input
      id={id}
      type="time"
      // Wide enough for "12:00 PM" and the browser's clock button.
      className="w-36"
      aria-label={label ?? undefined}
      value={values[key]}
      onChange={(e) => set(key, e.target.value)}
      required
    />
  );

  /** A day and a time: "Monday at 09:00". */
  const slot = (label: string, hint: string, dayKey: DayKey, timeKey: TimeKey) => (
    <Setting label={<Label id={`reporting-${dayKey}`}>{label}</Label>} hint={hint}>
      <Select
        value={String(values[dayKey])}
        onValueChange={(next) => next !== null && set(dayKey, Number(next))}
      >
        <SelectTrigger className="w-36" aria-labelledby={`reporting-${dayKey}`}>
          <SelectValue>{(day) => WEEKDAYS[Number(day)] ?? ""}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start">
          {WEEKDAYS.map((name, index) => (
            <SelectItem key={name} value={String(index)}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-xs text-muted-foreground">at</span>
      {time(timeKey, `${label}: time`)}
    </Setting>
  );

  const count = (
    id: string,
    label: string,
    unit: string,
    hint: string,
    key: "newCardGraceDays" | "missedWeeksToEscalate",
    min: number,
    max: number
  ) => (
    <Setting label={<Label htmlFor={id}>{label}</Label>} hint={hint}>
      <Input
        id={id}
        type="number"
        className="w-20"
        min={min}
        max={max}
        value={values[key]}
        onChange={(e) => set(key, Number(e.target.value))}
        required
      />
      <span className="text-xs text-muted-foreground">{unit}</span>
    </Setting>
  );

  return (
    <>
      <section className="space-y-3">
        <SectionLabel
          trailing={
            saved.reportingEnabled ? (
              <Badge variant="success">
                On
                {saved.reportingSince && (
                  <>
                    {" "}
                    since <FormattedDate date={saved.reportingSince} variant="date" />
                  </>
                )}
              </Badge>
            ) : (
              <Badge variant="muted">Off</Badge>
            )
          }
        >
          Weekly reporting
        </SectionLabel>
        <p className="text-sm text-muted-foreground">
          Every live project owes one update a week. When this is on, the board reminds the lead of
          a late card, tells the chase list what is still missing, escalates a card that keeps
          missing, and sends a weekly digest. When it is off, the board sends nothing on a schedule.
        </p>

        <Card>
          <CardContent>
            <form onSubmit={save} className="space-y-5">
              <div className="grid gap-x-10 gap-y-6 xl:grid-cols-2">
                <div>
                  <SectionLabel as="h3">Schedule</SectionLabel>
                  <div>
                    <label className="flex items-start gap-2.5 py-3">
                      <Checkbox
                        checked={values.reportingEnabled}
                        onCheckedChange={(checked) => set("reportingEnabled", checked === true)}
                        className="mt-0.5"
                      />
                      <span className="space-y-0.5">
                        <span className="block text-sm font-medium">
                          Send reminders and digests
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {turningOn
                            ? "The clock starts when you save. Deadlines from before then are not counted as missed, and every card gets a new card's grace first."
                            : values.reportingEnabled
                              ? "On: the board reminds, chases, escalates and sends the digest at the times below."
                              : "Off: the board sends nothing on a schedule."}
                        </span>
                      </span>
                    </label>
                    <Setting
                      label={<Label htmlFor="reporting-timezone">Timezone</Label>}
                      hint="Every time here is on this clock. Needed before reporting can be switched on."
                    >
                      <Input
                        id="reporting-timezone"
                        list="reporting-timezones"
                        className="w-56"
                        value={values.timezone}
                        onChange={(e) => set("timezone", e.target.value)}
                        placeholder="America/Phoenix"
                        autoComplete="off"
                      />
                      <datalist id="reporting-timezones">
                        {zones.map((zone) => (
                          <option key={zone} value={zone} />
                        ))}
                      </datalist>
                    </Setting>
                    <Setting
                      label={<Label htmlFor="reporting-workday-start">Working hours</Label>}
                      hint="Reminders and digests go out only on weekdays between these."
                    >
                      {time("workdayStart", null, "reporting-workday-start")}
                      <span className="text-xs text-muted-foreground">to</span>
                      {time("workdayEnd", "Working hours end", "reporting-workday-end")}
                    </Setting>
                    {slot(
                      "Update due",
                      "The weekly deadline for every live project.",
                      "updateDueDow",
                      "updateDueTime"
                    )}
                    {slot(
                      "Remind the lead",
                      "Leads with a late card are reminded then.",
                      "leadReminderDow",
                      "leadReminderTime"
                    )}
                    {slot(
                      "Send the chase list",
                      "What is still missing, and cards with no lead.",
                      "chaseDow",
                      "chaseTime"
                    )}
                    {slot(
                      "Send the weekly digest",
                      "The week's updates, slips and blocked cards.",
                      "digestDow",
                      "digestTime"
                    )}
                    {count(
                      "reporting-grace",
                      "Grace for a new card",
                      "days",
                      "A new card's first deadline is at least this far off.",
                      "newCardGraceDays",
                      0,
                      GRACE_DAYS_MAX
                    )}
                    {count(
                      "reporting-escalate",
                      "Escalate after",
                      "missed weeks in a row",
                      "One missed week is chased. This many in a row is escalated.",
                      "missedWeeksToEscalate",
                      1,
                      ESCALATE_WEEKS_MAX
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <SectionLabel as="h3">Who is told</SectionLabel>
                  {people.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nobody can see the board yet.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Person</TableHead>
                          {LISTS.map((list) => (
                            <TableHead
                              key={list.key}
                              className="w-22 py-2 text-center leading-tight whitespace-normal"
                            >
                              {list.label}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {people.map((person) => {
                          const name = person.fullName ?? "Unnamed";
                          return (
                            <TableRow key={person.id}>
                              <TableCell className="font-medium whitespace-normal">
                                {name}
                              </TableCell>
                              {LISTS.map((list) => (
                                <TableCell key={list.key} className="text-center">
                                  <Checkbox
                                    aria-label={`${name}: ${list.label}`}
                                    className="mx-auto"
                                    checked={values[list.key].includes(person.id)}
                                    onCheckedChange={(checked) =>
                                      toggle(list.key, person.id, checked === true)
                                    }
                                  />
                                </TableCell>
                              ))}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                  <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
                    {LISTS.map((list) => (
                      <div key={list.key}>
                        <dt className="font-medium">{list.label}</dt>
                        <dd className="text-muted-foreground">{list.hint}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-muted-foreground">
                    Only people who can see the project board are listed.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving…" : turningOn ? "Save and switch on" : "Save"}
                </Button>
                <p className="text-xs text-muted-foreground">Nothing changes until you save.</p>
              </div>
            </form>
          </CardContent>
        </Card>
      </section>
      <ReportingPreview saved={saved} />
    </>
  );
}
