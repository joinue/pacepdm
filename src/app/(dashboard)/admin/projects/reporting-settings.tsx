"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, X } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { FormattedDate } from "@/components/ui/formatted-date";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionLabel } from "@/components/ui/section-label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { UnsavedChangesBar } from "@/components/ui/unsaved-changes-bar";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { TimeZoneInput } from "@/components/timezone/time-zone-input";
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

/**
 * One message's row: what it is, when it goes, who gets it. Three columns on
 * a wide screen; on a narrower one the people drop to a line of their own.
 * The middle column is the same width in every row so the columns line up,
 * and the first is capped so the time sits beside what it is the time of.
 */
const MESSAGE_GRID =
  "grid items-center gap-x-8 gap-y-2 md:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,22rem)_auto_minmax(0,1fr)]";
const WHEN_CELL = "flex flex-wrap items-center gap-2 md:w-80";
const TO_CELL = "md:col-span-2 xl:col-span-1";

/**
 * What the form sends. `reportingSince` is the server's to set: it is stamped
 * when reporting is switched on, never taken from the browser.
 */
function valuesOf(state: ReportingFormState): ReportingFormValues {
  const values: Partial<ReportingFormState> = { ...state };
  delete values.reportingSince;
  return values as ReportingFormValues;
}

/** Whether the form holds what was last saved. A list is the same in any order. */
function sameValues(a: ReportingFormValues, b: ReportingFormValues): boolean {
  return (Object.keys(a) as Array<keyof ReportingFormValues>).every((key) => {
    const [mine, theirs] = [a[key], b[key]];
    return Array.isArray(mine) && Array.isArray(theirs)
      ? mine.length === theirs.length && mine.every((id) => theirs.includes(id))
      : mine === theirs;
  });
}

/** One message the board sends: what it is, when it goes, and who gets it. */
function Message({
  id,
  title,
  about,
  when,
  children,
}: {
  /** The id of the title, which names the row's controls. */
  id: string;
  title: string;
  about: string;
  when: React.ReactNode;
  /** Who gets it. */
  children: React.ReactNode;
}) {
  return (
    <div className={`${MESSAGE_GRID} py-3`}>
      <div className="space-y-0.5">
        <Label id={id}>{title}</Label>
        <p className="text-xs text-muted-foreground">{about}</p>
      </div>
      <div className={WHEN_CELL}>{when}</div>
      <div className={TO_CELL}>{children}</div>
    </div>
  );
}

/**
 * Who gets one message: a chip per person, and a menu to add more.
 *
 * Everyone on the list is always on screen, and a click on a name takes it
 * off. Someone who was on a list and can no longer see the board is still
 * shown, because the server refuses to save a list with them on it: without
 * the chip there would be nothing to remove and no way to save.
 */
function Recipients({
  list,
  people,
  ids,
  onToggle,
}: {
  /** The message's name, for the labels: "Chase list". */
  list: string;
  people: Person[];
  ids: string[];
  onToggle: (id: string, on: boolean) => void;
}) {
  const known = new Set(people.map((person) => person.id));
  const chosen = people.filter((person) => ids.includes(person.id));
  const gone = ids.filter((id) => !known.has(id));

  return (
    <div
      role="group"
      aria-label={`${list}: sent to`}
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="text-xs text-muted-foreground xl:hidden">Sent to</span>
      {ids.length === 0 && <span className="text-sm text-muted-foreground">Nobody yet</span>}
      {chosen.map((person) => {
        const name = person.fullName ?? "Unnamed";
        return (
          <Button
            key={person.id}
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onToggle(person.id, false)}
            aria-label={`Remove ${name} from ${list}`}
            title="Remove"
          >
            {name}
            <X data-icon="inline-end" />
          </Button>
        );
      })}
      {gone.map((id) => (
        <Button
          key={id}
          type="button"
          variant="destructive"
          size="xs"
          onClick={() => onToggle(id, false)}
          aria-label={`Remove someone who can no longer see the board from ${list}`}
          title="Remove. The settings cannot be saved while they are on this list."
        >
          Can no longer see the board
          <X data-icon="inline-end" />
        </Button>
      ))}
      {people.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={`Add people to ${list}`}
              />
            }
          >
            <Plus data-icon="inline-start" />
            Add
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {people.map((person) => (
              <DropdownMenuCheckboxItem
                key={person.id}
                checked={ids.includes(person.id)}
                onCheckedChange={(checked) => onToggle(person.id, checked)}
              >
                {person.fullName ?? "Unnamed"}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/**
 * Weekly reporting: the part of the board that replaces status emails.
 *
 * Off by default. A workspace that never switches it on has a plain board
 * that sends nothing on a schedule. Everything here is the workspace's own
 * choice: its timezone, its deadline, its working hours, and the people each
 * message goes to. Only people who can see the board can be chosen, because
 * every message names cards.
 *
 * The form reads in the order the week runs: the switch, the deadline, then
 * each message the board sends as one row saying what it is, when it goes and
 * who gets it. A message's time and its people used to sit in two different
 * halves of the card, with what the message was in a third place below.
 * Rows are told apart by spacing, not rules (docs/decisions/ios-design.md).
 *
 * Nothing is saved until Save, and the server's reason is shown if it
 * refuses: switching on without a timezone is the usual one. Save sits in a
 * bar that appears once something changes and stays in view: the form runs
 * well past one screen, and its button used to be at the foot of it.
 *
 * The timezone is the workspace's, not this form's (docs/plans/timezones.md).
 * Someone who may change Admin → Settings picks it here too; Save writes it
 * first, through its own route, so switching on in the same save finds it.
 */
export function ReportingSettings({
  initial,
  people,
  canSetTimezone = false,
}: {
  initial: ReportingFormState;
  people: Person[];
  canSetTimezone?: boolean;
}) {
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState<ReportingFormValues>(() => valuesOf(initial));
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof ReportingFormValues>(key: K, value: ReportingFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const toggle = (key: ListKey, id: string, on: boolean) =>
    set(key, on ? [...new Set([...values[key], id])] : values[key].filter((other) => other !== id));

  const turningOn = values.reportingEnabled && !saved.reportingEnabled;
  const unsaved = !sameValues(values, valuesOf(saved));
  const needsTimezone = values.reportingEnabled && !values.timezone.trim();
  useUnsavedChangesGuard(unsaved || saving);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const zone = values.timezone.trim();
      if (canSetTimezone && zone !== "" && zone !== saved.timezone) {
        await fetchJson("/api/settings/timezone", { method: "PUT", body: { timezone: zone } });
        // Kept if the reporting save below is refused: the zone did change.
        setSaved((prev) => ({ ...prev, timezone: zone }));
      }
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

  /** A day and a time: "Monday at 09:00". Named by the element with `labelId`. */
  const dayAndTime = (labelId: string, label: string, dayKey: DayKey, timeKey: TimeKey) => (
    <>
      <Select
        value={String(values[dayKey])}
        onValueChange={(next) => next !== null && set(dayKey, Number(next))}
      >
        <SelectTrigger className="w-36" aria-labelledby={labelId}>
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
    </>
  );

  const recipients = (list: string, key: ListKey) => (
    <Recipients
      list={list}
      people={people}
      ids={values[key]}
      onToggle={(id, on) => toggle(key, id, on)}
    />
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
          Every live project owes one update a week. Switch this on and the board chases the late
          ones and sends a weekly digest, at the times and to the people chosen here.
        </p>

        <Card>
          <CardContent>
            <form onSubmit={save} className="space-y-6">
              <label className="flex items-center justify-between gap-4 rounded-lg bg-fill p-3">
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium">Send reminders and digests</span>
                  <span className="block text-xs text-muted-foreground">
                    {turningOn
                      ? "The clock starts when you save. Deadlines from before then are not counted as missed, and every card gets a new card's grace first."
                      : values.reportingEnabled
                        ? "On: the board reminds, chases, escalates and sends the digest at the times below."
                        : "Off: the board sends nothing on a schedule. Everything below can be set up and previewed first."}
                  </span>
                </span>
                <Switch
                  checked={values.reportingEnabled}
                  onCheckedChange={(checked) => set("reportingEnabled", checked)}
                />
              </label>

              <div className="@container space-y-3">
                <SectionLabel as="h3">Deadline and hours</SectionLabel>
                {/*
                  Label above, control right under it, so the four read across
                  as one line of values. Four columns only when the card is wide
                  enough for a day and a time side by side; each column is as
                  wide as its controls (min-w-min) and the hints wrap beneath.
                */}
                <div className="grid grid-cols-1 gap-x-8 gap-y-5 @2xl:grid-cols-2 @6xl:grid-cols-[repeat(4,auto)]">
                  <Field
                    className="min-w-min"
                    label={<span id="reporting-updateDueDow">Update due</span>}
                    hint="The weekly deadline for every live project."
                  >
                    <div className="flex items-center gap-2 *:shrink-0">
                      {dayAndTime(
                        "reporting-updateDueDow",
                        "Update due",
                        "updateDueDow",
                        "updateDueTime"
                      )}
                    </div>
                  </Field>
                  <Field
                    className="min-w-min"
                    label="Working hours"
                    htmlFor="reporting-workday-start"
                    hint="Scheduled messages go out only on weekdays between these."
                  >
                    <div className="flex items-center gap-2 *:shrink-0">
                      {time("workdayStart", null, "reporting-workday-start")}
                      <span className="text-xs text-muted-foreground">to</span>
                      {time("workdayEnd", "Working hours end", "reporting-workday-end")}
                    </div>
                  </Field>
                  <Field
                    className="min-w-min"
                    label="Timezone"
                    htmlFor="reporting-timezone"
                    hint={
                      <span className={needsTimezone ? "text-destructive" : undefined}>
                        {canSetTimezone
                          ? "The workspace's clock: changing it here changes it in Admin → Settings too."
                          : needsTimezone
                            ? "The workspace has no timezone yet. An admin sets it in Admin → Settings."
                            : "Every time here is on the workspace's clock, set in Admin → Settings."}
                      </span>
                    }
                  >
                    {/* The workspace's zone, not this page's (docs/plans/timezones.md). */}
                    {canSetTimezone ? (
                      <TimeZoneInput
                        id="reporting-timezone"
                        className="w-full max-w-80"
                        value={values.timezone}
                        onChange={(zone) => set("timezone", zone)}
                        invalid={needsTimezone}
                      />
                    ) : (
                      <div className="flex items-center gap-2 *:shrink-0">
                        <Input
                          id="reporting-timezone"
                          className="w-full max-w-64"
                          value={values.timezone}
                          placeholder="Not set"
                          readOnly
                          aria-invalid={needsTimezone || undefined}
                        />
                        <Link
                          href="/admin/settings"
                          className="text-xs text-primary hover:underline"
                        >
                          Change
                        </Link>
                      </div>
                    )}
                  </Field>
                  <Field
                    className="min-w-min"
                    label="Grace for a new card"
                    htmlFor="reporting-grace"
                    hint="A new card's first deadline is at least this far off."
                  >
                    <div className="flex items-center gap-2 *:shrink-0">
                      <Input
                        id="reporting-grace"
                        type="number"
                        className="w-20"
                        min={0}
                        max={GRACE_DAYS_MAX}
                        value={values.newCardGraceDays}
                        onChange={(e) => set("newCardGraceDays", Number(e.target.value))}
                        required
                      />
                      <span className="text-xs text-muted-foreground">days</span>
                    </div>
                  </Field>
                </div>
              </div>

              <div>
                <SectionLabel as="h3">What the board sends</SectionLabel>
                <div
                  aria-hidden
                  className={`${MESSAGE_GRID} hidden pt-3 text-xs text-muted-foreground xl:grid`}
                >
                  <span>Message</span>
                  <span className={WHEN_CELL}>When</span>
                  <span className={TO_CELL}>Sent to</span>
                </div>
                <Message
                  id="reporting-leadReminderDow"
                  title="Reminder to the lead"
                  about="Each lead with a late card is told which of their cards need an update."
                  when={dayAndTime(
                    "reporting-leadReminderDow",
                    "Reminder to the lead",
                    "leadReminderDow",
                    "leadReminderTime"
                  )}
                >
                  <p className="text-sm text-muted-foreground">
                    <span className="text-xs xl:hidden">Sent to </span>
                    The lead of each late card
                  </p>
                </Message>
                <Message
                  id="reporting-chaseDow"
                  title="Chase list"
                  about="The cards still missing their update, and any card with no lead."
                  when={dayAndTime("reporting-chaseDow", "Chase list", "chaseDow", "chaseTime")}
                >
                  {recipients("Chase list", "chaseUserIds")}
                </Message>
                <Message
                  id="reporting-escalation"
                  title="Escalation"
                  about="A card that keeps missing its update. One missed week is only chased."
                  when={
                    <>
                      <span className="text-xs text-muted-foreground">After</span>
                      <Input
                        type="number"
                        className="w-20"
                        aria-label="Escalate after"
                        aria-describedby="reporting-escalation-unit"
                        min={1}
                        max={ESCALATE_WEEKS_MAX}
                        value={values.missedWeeksToEscalate}
                        onChange={(e) => set("missedWeeksToEscalate", Number(e.target.value))}
                        required
                      />
                      <span
                        id="reporting-escalation-unit"
                        className="text-xs text-muted-foreground"
                      >
                        missed weeks in a row
                      </span>
                    </>
                  }
                >
                  {recipients("Escalation", "escalateUserIds")}
                </Message>
                <Message
                  id="reporting-digestDow"
                  title="Weekly digest"
                  about="The week's updates, slipped dates and blocked cards."
                  when={dayAndTime(
                    "reporting-digestDow",
                    "Weekly digest",
                    "digestDow",
                    "digestTime"
                  )}
                >
                  {recipients("Weekly digest", "digestUserIds")}
                </Message>
                <Message
                  id="reporting-alerts"
                  title="Same-day alerts"
                  about="A target date slips, or a card is blocked."
                  when={
                    <p className="text-sm text-muted-foreground">
                      As it happens, even while reporting is off
                    </p>
                  }
                >
                  {recipients("Same-day alerts", "alertUserIds")}
                </Message>
                <p className="pt-1 text-xs text-muted-foreground">
                  {people.length === 0
                    ? "Nobody can see the project board yet, so there is nobody to add."
                    : "Only people who can see the project board can be added."}
                </p>
              </div>

              <UnsavedChangesBar
                dirty={unsaved}
                saving={saving}
                saveLabel={turningOn ? "Save and switch on" : "Save changes"}
                onDiscard={() => setValues(valuesOf(saved))}
              />
            </form>
          </CardContent>
        </Card>
      </section>
      <ReportingPreview saved={saved} unsaved={unsaved} />
    </>
  );
}
