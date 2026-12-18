"use client";

import { useEffect, useLayoutEffect, useState, useRef, useCallback, useTransition, useMemo } from "react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import {
  formatDateRange,
} from "@/lib/timezone-utils";
import {
  type ScheduleDateInfo,
  type SharedScheduleData,
  getTodayISO,
  getWeekDateRange,
} from "./types";
import { MonthHeader } from "./MonthHeader";
import { MobileScheduleView } from "./MobileScheduleView";
import { getDateDisplayTimeRange } from "./helpers";
import { DesktopTable } from "./DesktopTable";
import { useScheduleData } from "./useScheduleData";
import { useIsDesktop } from "@/lib/use-is-desktop";

const CalendarGrid = dynamic(
  () => import("./CalendarGrid").then((m) => ({ default: m.CalendarGrid })),
);
const MemberAgendaCard = dynamic(
  () => import("./MemberAgendaCard").then((m) => ({ default: m.MemberAgendaCard })),
);
const DateDetailModal = dynamic(
  () => import("./DateDetailModal").then((m) => ({ default: m.DateDetailModal })),
);

export type {
  ScheduleEntry,
  DateNote,
  ScheduleDateInfo,
  RoleInfo,
  ScheduleNavLink,
  HolidayConflict,
  SharedScheduleData,
} from "./types";

export { MONTH_NAMES } from "./types";

function computeCollapsedWeeks(
  datesByWeek: { weekNumber: number; dates?: string[] }[],
  scheduleDatesByWeek: { weekNumber: number; scheduleDates?: ScheduleDateInfo[] }[],
  useScheduleDateRows: boolean,
): Set<number> {
  const weekData = useScheduleDateRows ? scheduleDatesByWeek : datesByWeek;
  if (weekData.length === 0) return new Set();
  const todayStr = getTodayISO();
  const weekWithToday = useScheduleDateRows
    ? (scheduleDatesByWeek as { weekNumber: number; scheduleDates: ScheduleDateInfo[] }[]).find(
        (w) => w.scheduleDates.some((sd) => sd.date === todayStr),
      )?.weekNumber
    : (datesByWeek as { weekNumber: number; dates: string[] }[]).find((w) =>
        w.dates.includes(todayStr),
      )?.weekNumber;
  const allWeekNumbers = weekData.map((w) => w.weekNumber);
  const toCollapse =
    weekWithToday != null
      ? allWeekNumbers.filter((n) => n !== weekWithToday)
      : allWeekNumbers;
  return new Set(toCollapse);
}

function memberStorageKey(slug?: string) {
  return slug ? `cronograma-member:${slug}` : null;
}

export default function SharedScheduleView({
  schedule,
  basePath = "/shared",
  slug,
}: {
  schedule: SharedScheduleData;
  basePath?: string;
  slug?: string;
}) {
  const t = useTranslations("cronograma");
  // Both layouts render until the breakpoint is known (the CSS classes below
  // hide the wrong one, so the first paint is correct at any width). After
  // that only the visible one is mounted: keeping both alive meant every
  // filter change re-rendered a whole month of rows nobody could see.
  const isDesktop = useIsDesktop();
  const renderMobileList = isDesktop !== true;
  const renderDesktopTable = isDesktop !== false;
  const [, startTransition] = useTransition();
  const [filteredMemberId, setFilteredMemberId] = useState<number | null>(null);
  const [mobileShowPicker, setMobileShowPicker] = useState(false);
  const [mobileShowFullGroup, setMobileShowFullGroup] = useState(false);
  const [filteredRoleId, setFilteredRoleId] = useState<number | null>(null);
  const [today, setToday] = useState("");
  const [dayFilter, setDayFilter] = useState("");
  const [showPastDates, setShowPastDates] = useState(false);
  const [selectedDateForModal, setSelectedDateForModal] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const currentTimeRef = useRef(currentTime);

  const persistMemberChoice = useCallback(
    (value: number | "all" | null) => {
      const key = memberStorageKey(slug);
      if (!key) return;
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, String(value));
      } catch {
        // Ignore storage errors (private browsing, quota, etc.)
      }
    },
    [slug],
  );

  // Hydrate remembered member choice per group after mount (no SSR mismatch).
  useEffect(() => {
    const key = memberStorageKey(slug);
    let stored: string | null = null;
    if (key) {
      try {
        stored = localStorage.getItem(key);
      } catch {
        stored = null;
      }
    }
    queueMicrotask(() => {
      if (stored === "all") {
        setMobileShowFullGroup(true);
        setMobileShowPicker(false);
      } else if (stored) {
        const id = parseInt(stored, 10);
        if (!isNaN(id) && schedule.members.some((m) => m.id === id)) {
          setFilteredMemberId(id);
          setMobileShowFullGroup(false);
          setMobileShowPicker(false);
        } else if (schedule.members.length > 0) {
          setMobileShowPicker(true);
        }
      } else if (schedule.members.length > 0) {
        setMobileShowPicker(true);
      }
    });
  }, [slug, schedule.members]);

  const setFilteredMemberIdTransition = useCallback(
    (id: number | null) => {
      persistMemberChoice(id === null ? "all" : id);
      startTransition(() => {
        setFilteredMemberId(id);
        setMobileShowPicker(false);
        setMobileShowFullGroup(id === null);
      });
    },
    [startTransition, persistMemberChoice],
  );
  const setFilteredRoleIdTransition = useCallback(
    (id: number | null) => startTransition(() => setFilteredRoleId(id)),
    [startTransition],
  );
  const setDayFilterTransition = useCallback(
    (v: string) => startTransition(() => setDayFilter(v)),
    [startTransition],
  );
  const setViewModeTransition = useCallback(
    (v: "list" | "calendar") => startTransition(() => setViewMode(v)),
    [startTransition],
  );

  useLayoutEffect(() => {
    queueMicrotask(() => setToday(getTodayISO()));
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      const now = Date.now();
      currentTimeRef.current = now;
      setCurrentTime(now);
    });
    const interval = setInterval(() => {
      const now = Date.now();
      const prev = currentTimeRef.current;
      currentTimeRef.current = now;
      const scheduleDates = schedule.scheduleDates ?? [];
      if (showPastDates || scheduleDates.length === 0) return;
      const crossed = scheduleDates.some((sd) => {
        const endUtc = sd.endTimeUtc ?? sd.recurringEventEndTimeUtc ?? "23:59";
        const [h, m] = endUtc.split(":").map(Number);
        const endMs = new Date(
          `${sd.date}T${String(h).padStart(2, "0")}:${String(m ?? 0).padStart(2, "0")}:00.000Z`,
        ).getTime();
        return endMs >= prev && endMs < now;
      });
      if (crossed) setCurrentTime(now);
    }, 60000);
    return () => clearInterval(interval);
  }, [schedule.scheduleDates, showPastDates]);

  useEffect(() => {
    queueMicrotask(() => setSelectedDateForModal(null));
  }, [filteredMemberId]);

  const data = useScheduleData({
    schedule,
    filteredMemberId,
    filteredRoleId,
    dayFilter,
    showPastDates,
    today,
    currentTime,
    t,
  });

  const {
    dependentRoleIdSet,
    entryDateSet,
    scheduleDateByDateMap,
    roleOrder,
    forEveryoneSet,
    availableWeekdays,
    hasActiveFilter,
    selectedMember,
    filteredDateSet,
    assignedDateCount,
    upcomingDate,
    displayDates,
    displayDatesByWeek,
    tableDatesByWeek,
    displayScheduleDatesByWeek,
    tableScheduleDatesByWeek,
    useScheduleDateRows,
    getDateDisplayLabel,
    hasConflict,
    isPast,
    hasDependentRoleOnDate,
    hasRelevantRoleOnDate,
    getDependentRoleNamesOnDate,
    getNonDependentRolesForDate,
  } = data;

  const [collapsedWeeks, setCollapsedWeeks] = useState<Set<number>>(() =>
    computeCollapsedWeeks(tableDatesByWeek, tableScheduleDatesByWeek, useScheduleDateRows),
  );
  const initialCollapseKeyRef = useRef<string | null>(
    `${schedule.year}-${schedule.month}-all-all-${useScheduleDateRows}`,
  );

  const desktopTableRef = useRef<HTMLDivElement>(null);
  const [desktopContainerWidth, setDesktopContainerWidth] = useState(0);
  useEffect(() => {
    const el = desktopTableRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setDesktopContainerWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
    // Re-attaches when crossing the breakpoint remounts the table.
  }, [renderDesktopTable]);
  const toggleWeek = useCallback((weekNumber: number) => {
    setCollapsedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(weekNumber)) next.delete(weekNumber);
      else next.add(weekNumber);
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    if (viewMode !== "list") return;
    const byWeek = filteredMemberId ? displayDatesByWeek : tableDatesByWeek;
    const byWeekSd = filteredMemberId
      ? displayScheduleDatesByWeek
      : tableScheduleDatesByWeek;
    const weekData = useScheduleDateRows ? byWeekSd : byWeek;
    if (weekData.length === 0) return;
    const key = `${schedule.year}-${schedule.month}-${filteredMemberId ?? "all"}-${filteredRoleId ?? "all"}-${useScheduleDateRows}`;
    if (initialCollapseKeyRef.current === key) return;
    initialCollapseKeyRef.current = key;
    queueMicrotask(() => setCollapsedWeeks(computeCollapsedWeeks(
      byWeek as { weekNumber: number; dates: string[] }[],
      byWeekSd as { weekNumber: number; scheduleDates: ScheduleDateInfo[] }[],
      useScheduleDateRows,
    )));
  }, [
    viewMode,
    schedule.year,
    schedule.month,
    filteredMemberId,
    filteredRoleId,
    displayDatesByWeek,
    tableDatesByWeek,
    displayScheduleDatesByWeek,
    tableScheduleDatesByWeek,
    useScheduleDateRows,
  ]);

  // Stable across renders so DesktopTable's memo actually holds: a new
  // function here re-rendered the whole table on every filter change. It also
  // computed the same week range twice per call.
  const weekDateRangeLabel = useCallback(
    (weekNumber: number) => {
      const { start, end } = getWeekDateRange(schedule.year, schedule.month, weekNumber);
      return formatDateRange(start, end);
    },
    [schedule.year, schedule.month],
  );

  // Mobile chronological date lists (flat, no week accordions).
  const allMonthScheduleDates = useMemo<ScheduleDateInfo[]>(() => {
    if (data.scheduleDateList.length > 0) {
      return [...data.scheduleDateList].sort((a, b) => {
        const cmp = a.date.localeCompare(b.date);
        if (cmp !== 0) return cmp;
        return (a.startTimeUtc ?? "00:00").localeCompare(b.startTimeUtc ?? "00:00");
      });
    }
    return data.allDates.map((d) => ({
      date: d,
      type: forEveryoneSet.has(d) ? ("for_everyone" as const) : ("assignable" as const),
    }));
  }, [data.scheduleDateList, data.allDates, forEveryoneSet]);

  const hasPastDates = useMemo(
    () => (today ? allMonthScheduleDates.some((sd) => sd.date < today) : false),
    [allMonthScheduleDates, today],
  );

  const mobileFullGroupDates = useMemo(() => {
    if (showPastDates || !today) return allMonthScheduleDates;
    return allMonthScheduleDates.filter((sd) => sd.date >= today);
  }, [allMonthScheduleDates, showPastDates, today]);

  const mobilePersonalDates = useMemo(() => {
    if (filteredMemberId == null) return [];
    return mobileFullGroupDates.filter((sd) => {
      if (sd.type === "for_everyone") return true;
      return schedule.entries.some(
        (e) =>
          e.memberId === filteredMemberId &&
          e.date === sd.date &&
          (e.scheduleDateId == null || sd.id == null || e.scheduleDateId === sd.id),
      );
    });
  }, [mobileFullGroupDates, filteredMemberId, schedule.entries]);

  const handleMobileSelectMember = useCallback(
    (memberId: number) => {
      setFilteredMemberIdTransition(memberId);
    },
    [setFilteredMemberIdTransition],
  );

  const handleMobileChooseFullGroup = useCallback(() => {
    persistMemberChoice("all");
    startTransition(() => {
      setFilteredMemberId(null);
      setMobileShowPicker(false);
      setMobileShowFullGroup(true);
    });
  }, [persistMemberChoice, startTransition]);

  const handleMobileOpenPicker = useCallback(() => {
    setMobileShowPicker(true);
  }, []);

  const handleMobileToggleFullGroup = useCallback(() => {
    setMobileShowFullGroup((prev) => !prev);
  }, []);

  const handleMobileTogglePast = useCallback(() => {
    setShowPastDates((prev) => !prev);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <MonthHeader
        schedule={schedule}
        basePath={basePath}
        t={t}
        filteredMemberId={filteredMemberId}
        setFilteredMemberId={setFilteredMemberIdTransition}
        filteredRoleId={filteredRoleId}
        setFilteredRoleId={setFilteredRoleIdTransition}
        dayFilter={dayFilter}
        setDayFilter={setDayFilterTransition}
        showPastDates={showPastDates}
        setShowPastDates={setShowPastDates}
        viewMode={viewMode}
        setViewMode={setViewModeTransition}
        roleOrder={roleOrder}
        availableWeekdays={availableWeekdays}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 lg:py-8 sm:px-6 lg:px-8">
        {renderMobileList && (
          <div className="lg:hidden">
            <MobileScheduleView
              schedule={schedule}
              slug={slug}
              today={today}
              filteredMemberId={filteredMemberId}
              selectedMemberName={selectedMember?.name ?? null}
              showIdentityPicker={mobileShowPicker}
              showFullGroup={mobileShowFullGroup}
              showPastDates={showPastDates}
              hasPastDates={hasPastDates}
              roleOrder={roleOrder}
              dependentRoleIdSet={dependentRoleIdSet}
              personalDates={mobilePersonalDates}
              fullGroupDates={mobileFullGroupDates}
              onSelectMember={handleMobileSelectMember}
              onChooseFullGroup={handleMobileChooseFullGroup}
              onOpenIdentityPicker={handleMobileOpenPicker}
              onToggleFullGroup={handleMobileToggleFullGroup}
              onTogglePastDates={handleMobileTogglePast}
              getDateDisplayLabel={getDateDisplayLabel}
              hasConflict={hasConflict}
              isPast={isPast}
              t={t}
            />
          </div>
        )}

        <div className="hidden lg:block">
          {filteredMemberId && selectedMember && (
            <MemberAgendaCard
              memberName={selectedMember.name}
              assignedDateCount={assignedDateCount}
              upcomingDate={upcomingDate}
              today={today}
              getNonDependentRolesForDate={getNonDependentRolesForDate}
              hasDependentRoleOnDate={hasDependentRoleOnDate}
              getDependentRoleNamesOnDate={getDependentRoleNamesOnDate}
              scheduleDateByDateMap={scheduleDateByDateMap}
              t={t}
            />
          )}

          {viewMode === "calendar" && (
            <CalendarGrid
              year={schedule.year}
              month={schedule.month}
              today={today}
              entryDates={entryDateSet}
              filteredDateSet={filteredDateSet}
              forEveryoneSet={forEveryoneSet}
              hasActiveFilter={hasActiveFilter}
              hasDependentRoleOnDate={hasDependentRoleOnDate}
              hasRelevantRoleOnDate={hasRelevantRoleOnDate}
              isPast={isPast}
              onSelectDate={setSelectedDateForModal}
              t={t}
            />
          )}

          {renderDesktopTable && (
            <div
              ref={desktopTableRef}
              className={`space-y-8 ${viewMode !== "list" ? "hidden" : ""}`}
            >
              <DesktopTable
                datesByWeek={filteredMemberId ? displayDatesByWeek : tableDatesByWeek}
                roleOrder={roleOrder}
                filteredRoleId={filteredRoleId}
                filteredMemberId={filteredMemberId}
                entries={schedule.entries}
                scheduleDateByDateMap={scheduleDateByDateMap}
                forEveryoneSet={forEveryoneSet}
                collapsedWeeks={collapsedWeeks}
                toggleWeek={toggleWeek}
                weekDateRangeLabel={weekDateRangeLabel}
                desktopContainerWidth={desktopContainerWidth}
                getDateDisplayLabel={getDateDisplayLabel}
                hasConflict={hasConflict}
                isPast={isPast}
                t={t}
              />
            </div>
          )}

          {displayDates.length === 0 && !upcomingDate && (
            <div className="text-center py-12">
              <p className="text-muted-foreground">
                {filteredMemberId
                  ? t("noAssignmentsThisMonth")
                  : hasActiveFilter
                    ? t("noAssignmentsFilter")
                    : t("noEntries")}
              </p>
            </div>
          )}
        </div>
      </main>

      {selectedDateForModal && (
        <DateDetailModal
          open
          onOpenChange={(open) => !open && setSelectedDateForModal(null)}
          selectedDate={selectedDateForModal}
          schedule={schedule}
          roleOrder={roleOrder}
          scheduleDateByDateMap={scheduleDateByDateMap}
          getDateDisplayLabel={getDateDisplayLabel}
          getDateDisplayTimeRange={getDateDisplayTimeRange}
          hasConflict={hasConflict}
          filteredMemberId={filteredMemberId}
          t={t}
        />
      )}
    </div>
  );
}
