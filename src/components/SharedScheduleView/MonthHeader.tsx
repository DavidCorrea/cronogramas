"use client";

import { memo, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { getRawArray } from "@/lib/intl-utils";
import { MONTH_NAMES } from "./types";
import type { SharedScheduleData } from "./types";
import { TogglePill } from "@/components/TogglePill";
import { ThemeToggle } from "@/components/ThemeToggle";

export interface MonthHeaderProps {
  schedule: Pick<
    SharedScheduleData,
    "groupName" | "month" | "year" | "prevSchedule" | "nextSchedule" | "members"
  >;
  basePath: string;
  t: (key: string) => string;
  filteredMemberId: number | null;
  setFilteredMemberId: (id: number | null) => void;
  filteredRoleId: number | null;
  setFilteredRoleId: (id: number | null) => void;
  dayFilter: string;
  setDayFilter: (v: string) => void;
  showPastDates: boolean;
  setShowPastDates: (v: boolean) => void;
  viewMode: "list" | "calendar";
  setViewMode: (v: "list" | "calendar") => void;
  roleOrder: { id: number; name: string }[];
  availableWeekdays: string[];
}

function CalendarResultBanner({ t }: { t: (key: string) => string }) {
  const searchParams = useSearchParams();
  const calendarResult = searchParams.get("calendar");
  if (calendarResult === "success") {
    return (
      <p
        className="mt-2 text-sm text-green-600 dark:text-green-400"
        role="status"
      >
        {t("saveInCalendarSuccess")}
      </p>
    );
  }
  if (calendarResult === "error") {
    return (
      <p className="mt-2 text-sm text-destructive" role="alert">
        {t("saveInCalendarError")}
      </p>
    );
  }
  return null;
}

function MonthHeaderInner({
  schedule,
  basePath,
  t,
  filteredMemberId,
  setFilteredMemberId,
  filteredRoleId,
  setFilteredRoleId,
  dayFilter,
  setDayFilter,
  showPastDates,
  setShowPastDates,
  viewMode,
  setViewMode,
  roleOrder,
  availableWeekdays,
}: MonthHeaderProps) {
  const tSchedules = useTranslations("schedules");
  const monthNames = getRawArray(tSchedules, "months").length > 0
    ? getRawArray(tSchedules, "months")
    : MONTH_NAMES;
  const shortMonth = (m: number) => (monthNames[m - 1] ?? "").slice(0, 3);

  return (
    <header className="border-b border-border sticky top-0 z-10 bg-background">
      <div className="mx-auto max-w-7xl px-4 py-3.5 sm:py-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex items-center justify-start">
            {schedule.prevSchedule ? (
              <Link
                href={`${basePath}/${schedule.prevSchedule.year}/${schedule.prevSchedule.month}`}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
              >
                <span aria-hidden>←</span>
                <span>{shortMonth(schedule.prevSchedule.month)}</span>
              </Link>
            ) : (
              <span className="px-2 py-1 text-sm text-muted-foreground/30 cursor-default" aria-hidden>
                ←
              </span>
            )}
          </div>
          <div className="text-center">
            {schedule.groupName && (
              <p className="text-[11px] sm:text-xs text-muted-foreground uppercase tracking-widest">
                {schedule.groupName}
              </p>
            )}
            <h1 className="font-[family-name:var(--font-display)] font-semibold text-xl sm:text-3xl uppercase">
              {monthNames[schedule.month - 1]} {schedule.year}
            </h1>
          </div>
          <div className="flex items-center justify-end">
            {schedule.nextSchedule ? (
              <Link
                href={`${basePath}/${schedule.nextSchedule.year}/${schedule.nextSchedule.month}`}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
              >
                <span>{shortMonth(schedule.nextSchedule.month)}</span>
                <span aria-hidden>→</span>
              </Link>
            ) : (
              <span className="px-2 py-1 text-sm text-muted-foreground/30 cursor-default" aria-hidden>
                →
              </span>
            )}
          </div>
        </div>

        {/* Desktop filter & view bar — hidden on mobile where MobileScheduleView gives instant personal access */}
        <div className="mt-3 hidden lg:flex items-center justify-between gap-3">
          <div className="flex flex-row gap-2 items-center flex-wrap">
            <select
              value={filteredMemberId ?? ""}
              onChange={(e) =>
                setFilteredMemberId(
                  e.target.value ? parseInt(e.target.value, 10) : null
                )
              }
              className="rounded-md border border-border bg-transparent px-3.5 py-2 text-sm"
            >
              <option value="">{t("allPeople")}</option>
              {schedule.members?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <select
              value={filteredRoleId ?? ""}
              onChange={(e) =>
                setFilteredRoleId(
                  e.target.value ? parseInt(e.target.value, 10) : null
                )
              }
              className="rounded-md border border-border bg-transparent px-3.5 py-2 text-sm"
            >
              <option value="">{t("allRoles")}</option>
              {roleOrder.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            {viewMode === "list" && (
              <>
                <select
                  value={dayFilter}
                  onChange={(e) => setDayFilter(e.target.value)}
                  className="rounded-md border border-border bg-transparent px-3.5 py-2 text-sm"
                >
                  <option value="">{t("allDays")}</option>
                  {availableWeekdays.map((day) => (
                    <option key={day} value={day}>
                      {day.charAt(0).toUpperCase() + day.slice(1)}
                    </option>
                  ))}
                </select>
                <TogglePill
                  checked={showPastDates}
                  onChange={setShowPastDates}
                  label={t("showPastDates")}
                  id="show-past-desktop"
                />
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex w-fit rounded-lg border border-border p-0.5 shrink-0">
              <button
                onClick={() => {
                  setViewMode("list");
                  setDayFilter("");
                  setShowPastDates(false);
                }}
                className={`px-3 py-1 text-sm rounded-md transition-colors ${
                  viewMode === "list"
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("list")}
              </button>
              <button
                onClick={() => {
                  setViewMode("calendar");
                  setDayFilter("");
                  setShowPastDates(false);
                }}
                className={`px-3 py-1 text-sm rounded-md transition-colors ${
                  viewMode === "calendar"
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("calendar")}
              </button>
            </div>
            {/* The public cronograma has no app nav, so its theme toggle lives here. */}
            <ThemeToggle />
          </div>
        </div>

        <Suspense fallback={null}>
          <CalendarResultBanner t={t} />
        </Suspense>
      </div>
    </header>
  );
}

/**
 * The header's props are all stable across renders, so memoizing it keeps the
 * filter bar out of the re-renders driven by the clock tick and by collapsing
 * weeks in the list below.
 */
export const MonthHeader = memo(MonthHeaderInner);
