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
import { useHasMounted } from "@/hooks/use-has-mounted";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  ESCALATE_WEEKS_MAX,
  GRACE_DAYS_MAX,
  WEEKDAYS,
  type ReportingFormState,
  type ReportingFormValues,
} from "@/lib/projects";

interface Person {
  id: string;
  fullName: string | null;
}

type DayKey = "updateDueDow" | "leadReminderDow" | "chaseDow" | "digestDow";
type TimeKey =
  "updateDueTime" | "leadReminderTime" | "chaseTime" | "digestTime" | "workdayStart" | "workdayEnd";
type ListKey = "chaseUserIds" | "escalateUserIds" | "alertUserIds" | "digestUserIds";

/**
 * What the form sends. `reportingSince` is the server's to set: it is stamped
 * when reporting is switched on, never taken from the browser.
 */
function valuesOf(state: ReportingFormState): ReportingFormValues {
  const values: Partial<ReportingFormState> = { ...state };
  delete values.reportingSince;
  return values as ReportingFormValues;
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

  /** A day and a time on one line: "Monday at 09:00". */
  const slot = (label: string, hint: string, dayKey: DayKey, timeKey: TimeKey) => (
    <div className="space-y-1.5">
      <Label id={`reporting-${dayKey}`}>{label}</Label>
      <div className="flex items-center gap-2">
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
        <Input
          type="time"
          className="w-28"
          aria-label={`${label}: time`}
          value={values[timeKey]}
          onChange={(e) => set(timeKey, e.target.value)}
          required
        />
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );

  const list = (label: string, hint: string, key: ListKey) => (
    <div className="space-y-1.5">
      <Label id={`reporting-${key}`}>{label}</Label>
      <div
        role="group"
        aria-labelledby={`reporting-${key}`}
        className="max-h-36 space-y-1 overflow-y-auto rounded-lg border p-2"
      >
        {people.length === 0 && (
          <p className="p-1 text-xs text-muted-foreground">Nobody can see the board yet.</p>
        )}
        {people.map((person) => (
          <label key={person.id} className="flex items-center gap-2 p-1 text-sm">
            <Checkbox
              checked={values[key].includes(person.id)}
              onCheckedChange={(checked) => toggle(key, person.id, checked === true)}
            />
            {person.fullName ?? "Unnamed"}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );

  const count = (
    id: string,
    label: string,
    hint: string,
    key: "newCardGraceDays" | "missedWeeksToEscalate",
    min: number,
    max: number
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        className="w-24"
        min={min}
        max={max}
        value={values[key]}
        onChange={(e) => set(key, Number(e.target.value))}
        required
      />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );

  return (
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
        Every live project owes one update a week. When this is on, the board reminds the lead of a
        late card, tells the chase list what is still missing, escalates a card that keeps missing,
        and sends a weekly digest. When it is off, the board sends nothing on a schedule.
      </p>

      <Card>
        <CardContent>
          <form onSubmit={save} className="space-y-6">
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={values.reportingEnabled}
                onCheckedChange={(checked) => set("reportingEnabled", checked === true)}
                className="mt-0.5"
              />
              <span>
                Send reminders and digests
                {turningOn && (
                  <span className="block text-xs text-muted-foreground">
                    The clock starts when you save. Deadlines from before then are not counted as
                    missed, and every card gets a new card&rsquo;s grace first.
                  </span>
                )}
              </span>
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="reporting-timezone">Timezone</Label>
                <Input
                  id="reporting-timezone"
                  list="reporting-timezones"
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
                <p className="text-xs text-muted-foreground">
                  Every time below is on this clock. Needed before reporting can be switched on.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reporting-workday-start">Working hours</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="reporting-workday-start"
                    type="time"
                    className="w-28"
                    value={values.workdayStart}
                    onChange={(e) => set("workdayStart", e.target.value)}
                    required
                  />
                  <span className="text-xs text-muted-foreground">to</span>
                  <Input
                    type="time"
                    className="w-28"
                    aria-label="Working hours end"
                    value={values.workdayEnd}
                    onChange={(e) => set("workdayEnd", e.target.value)}
                    required
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Reminders and digests go out only on weekdays between these.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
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
                "Grace for a new card (days)",
                "A new card's first deadline is at least this far off.",
                "newCardGraceDays",
                0,
                GRACE_DAYS_MAX
              )}
              {count(
                "reporting-escalate",
                "Escalate after (missed weeks in a row)",
                "One missed week is chased. This many in a row is escalated.",
                "missedWeeksToEscalate",
                1,
                ESCALATE_WEEKS_MAX
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {list("Chase list", "Gets the list of late cards, to chase them.", "chaseUserIds")}
              {list(
                "Escalation",
                "Told when a card has missed that many weeks in a row.",
                "escalateUserIds"
              )}
              {list(
                "Same-day alerts",
                "Told the same day a target date slips or a card is blocked.",
                "alertUserIds"
              )}
              {list("Weekly digest", "Gets the weekly digest.", "digestUserIds")}
            </div>

            <div className="flex items-center gap-3">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : turningOn ? "Save and switch on" : "Save"}
              </Button>
              <p className="text-xs text-muted-foreground">
                Only people who can see the project board are listed.
              </p>
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
