"use client";

import { useState, useMemo } from "react";
import { formatDateWeekdayDay } from "@/lib/timezone-utils";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  type ScheduleDateInfo,
  type ScheduleEntry,
  type SharedScheduleData,
  getRelativeLabel,
} from "./types";
import { getDateDisplayTimeRange } from "./helpers";

interface MobileScheduleViewProps {
  schedule: SharedScheduleData;
  slug?: string;
  today: string;
  filteredMemberId: number | null;
  selectedMemberName: string | null;
  showIdentityPicker: boolean;
  showFullGroup: boolean;
  showPastDates: boolean;
  hasPastDates: boolean;
  roleOrder: { id: number; name: string }[];
  dependentRoleIdSet: Set<number>;
  personalDates: ScheduleDateInfo[];
  fullGroupDates: ScheduleDateInfo[];
  onSelectMember: (memberId: number) => void;
  onChooseFullGroup: () => void;
  onOpenIdentityPicker: () => void;
  onToggleFullGroup: () => void;
  onTogglePastDates: () => void;
  getDateDisplayLabel: (sd: ScheduleDateInfo) => string;
  hasConflict: (date: string, memberId: number) => boolean;
  isPast: (date: string) => boolean;
  t: (key: string, values?: Record<string, string | number>) => string;
}

export function MobileScheduleView({
  schedule,
  slug,
  today,
  filteredMemberId,
  selectedMemberName,
  showIdentityPicker,
  showFullGroup,
  showPastDates,
  hasPastDates,
  roleOrder,
  dependentRoleIdSet,
  personalDates,
  fullGroupDates,
  onSelectMember,
  onChooseFullGroup,
  onOpenIdentityPicker,
  onToggleFullGroup,
  onTogglePastDates,
  getDateDisplayLabel,
  hasConflict,
  isPast,
  t,
}: MobileScheduleViewProps) {
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const roleOrderIndex = useMemo(
    () => new Map(roleOrder.map((r, i) => [r.id, i])),
    [roleOrder],
  );

  // Index all entries by scheduleDateId (and fallback by date) for O(1) inline lookup
  const entriesByDateKey = useMemo(() => {
    const bySdId = new Map<number, ScheduleEntry[]>();
    const byDate = new Map<string, ScheduleEntry[]>();
    for (const e of schedule.entries) {
      if (e.scheduleDateId != null) {
        const list = bySdId.get(e.scheduleDateId) ?? [];
        list.push(e);
        bySdId.set(e.scheduleDateId, list);
      }
      const dList = byDate.get(e.date) ?? [];
      dList.push(e);
      byDate.set(e.date, dList);
    }
    const sortEntries = (list: ScheduleEntry[]) =>
      [...list].sort(
        (a, b) =>
          (roleOrderIndex.get(a.roleId) ?? 999) -
          (roleOrderIndex.get(b.roleId) ?? 999),
      );
    return (sd: ScheduleDateInfo): ScheduleEntry[] => {
      const raw =
        sd.id != null
          ? bySdId.get(sd.id) ?? byDate.get(sd.date) ?? []
          : byDate.get(sd.date) ?? [];
      return sortEntries(raw);
    };
  }, [schedule.entries, roleOrderIndex]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return schedule.members;
    return schedule.members.filter((m) => m.name.toLowerCase().includes(q));
  }, [schedule.members, search]);

  const rowKey = (sd: ScheduleDateInfo) =>
    sd.id != null ? String(sd.id) : sd.date;

  // ── State 1: Calm 1-tap first-visit identity picker ──
  if (showIdentityPicker && schedule.members.length > 0) {
    return (
      <div className="space-y-5 py-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            {t("whoAreYou")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("whoAreYouHint")}
          </p>
        </div>

        {schedule.members.length > 6 && (
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("searchYourName")}
            className="w-full rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm focus:border-primary focus:outline-none"
          />
        )}

        <div className="divide-y divide-border rounded-lg border border-border bg-card overflow-hidden">
          {filteredMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setSearch("");
                onSelectMember(m.id);
              }}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium hover:bg-muted/60 active:bg-muted transition-colors"
            >
              <span>{m.name}</span>
              <span className="text-muted-foreground" aria-hidden>
                →
              </span>
            </button>
          ))}
        </div>

        <div className="pt-2 flex flex-col items-center gap-4">
          <button
            type="button"
            onClick={onChooseFullGroup}
            className="text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
          >
            {t("justViewFullGroup")}
          </button>
          <ThemeToggle />
        </div>
      </div>
    );
  }

  const isPersonalMode =
    !showFullGroup && filteredMemberId != null && selectedMemberName != null;

  const nextShift = isPersonalMode
    ? personalDates.find(
        (sd) =>
          sd.type !== "for_everyone" && (!today || sd.date >= today),
      ) ?? null
    : null;

  const remainingPersonalDates = isPersonalMode
    ? personalDates.filter((sd) =>
        nextShift ? rowKey(sd) !== rowKey(nextShift) : true,
      )
    : [];

  const calendarExportUrl =
    isPersonalMode && schedule.calendarExportEnabled && slug
      ? `/api/cronograma/${slug}/${schedule.year}/${schedule.month}/google-calendar?memberId=${filteredMemberId}`
      : null;

  const renderInlineBandList = (entries: ScheduleEntry[], date: string) => (
    <div className="mt-3 border-t border-border/60 pt-2.5 space-y-1.5">
      {entries.map((e) => {
        const isMe = filteredMemberId === e.memberId;
        const conflict = hasConflict(date, e.memberId);
        return (
          <div
            key={`${e.id}-${e.roleId}`}
            className="flex items-center justify-between gap-2 text-xs"
          >
            <span className="text-muted-foreground">{e.roleName}</span>
            <span
              className={
                isMe ? "font-semibold text-foreground" : "text-foreground/90"
              }
            >
              {e.memberName}
              {conflict && (
                <span
                  className="ml-1 text-amber-500"
                  title={t("conflictWithHolidays")}
                >
                  ⚠
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );

  // ── State 2 & 3: Personal view or Full-group view ──
  return (
    <div className="space-y-5">
      {/* Clean identity header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          {isPersonalMode
            ? t("yourDates", { name: selectedMemberName })
            : t("fullGroup")}
        </h2>
        {schedule.members.length > 0 && (
          <button
            type="button"
            onClick={onOpenIdentityPicker}
            className="shrink-0 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            {filteredMemberId != null ? t("changePerson") : t("pickName")}
          </button>
        )}
      </div>

      {isPersonalMode ? (
        <>
          {/* Highlighted Next Shift card */}
          {nextShift && (() => {
            const key = rowKey(nextShift);
            const allEntries = entriesByDateKey(nextShift);
            const myEntries = allEntries.filter(
              (e) => e.memberId === filteredMemberId,
            );
            const timeRange = getDateDisplayTimeRange(nextShift);
            const label = getDateDisplayLabel(nextShift);
            const isOpen = expandedKey === key;

            return (
              <div className="rounded-xl border border-primary/50 bg-card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                    {t("nextShift")}
                  </span>
                  {today && (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                      {getRelativeLabel(nextShift.date, today, t)}
                    </span>
                  )}
                </div>

                <div>
                  <p className="text-base font-semibold">
                    {formatDateWeekdayDay(nextShift.date)}
                    {timeRange ? ` · ${timeRange}` : ""}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-foreground">
                    {myEntries
                      .map((e) =>
                        dependentRoleIdSet.has(e.roleId)
                          ? `★ ${e.roleName}`
                          : e.roleName,
                      )
                      .join(" · ")}
                  </p>
                  {(label || nextShift.note?.trim()) && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {label}
                      {nextShift.note?.trim()
                        ? `${label ? " — " : ""}${nextShift.note.trim()}`
                        : ""}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {calendarExportUrl && (
                    <a
                      href={calendarExportUrl}
                      className="inline-flex items-center rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity"
                    >
                      {t("saveInCalendar")}
                    </a>
                  )}
                  {allEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedKey(isOpen ? null : key)}
                      className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {isOpen ? t("hideBand") : t("seeWhoPlays")}
                    </button>
                  )}
                </div>

                {isOpen && renderInlineBandList(allEntries, nextShift.date)}
              </div>
            );
          })()}

          {/* Simple flat list of remaining dates */}
          {remainingPersonalDates.length > 0 ? (
            <div className="divide-y divide-border border-y border-border">
              {remainingPersonalDates.map((sd) => {
                const key = rowKey(sd);
                const isForEveryone = sd.type === "for_everyone";
                const allEntries = isForEveryone ? [] : entriesByDateKey(sd);
                const myEntries = allEntries.filter(
                  (e) => e.memberId === filteredMemberId,
                );
                const timeRange = getDateDisplayTimeRange(sd);
                const label = getDateDisplayLabel(sd);
                const isOpen = expandedKey === key;
                const past = isPast(sd.date);

                return (
                  <div
                    key={key}
                    className={`py-3 ${past ? "opacity-55" : ""}`}
                  >
                    <button
                      type="button"
                      disabled={allEntries.length === 0}
                      onClick={() =>
                        allEntries.length > 0 &&
                        setExpandedKey(isOpen ? null : key)
                      }
                      className="flex w-full items-center justify-between gap-3 text-left disabled:cursor-default"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {formatDateWeekdayDay(sd.date)}
                          {timeRange && (
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              · {timeRange}
                            </span>
                          )}
                        </p>
                        {(label || sd.note?.trim()) && (
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {label}
                            {sd.note?.trim()
                              ? `${label ? " · " : ""}${sd.note.trim()}`
                              : ""}
                          </p>
                        )}
                      </div>
                      <span
                        className={`shrink-0 text-xs font-medium ${
                          isForEveryone
                            ? "text-muted-foreground italic"
                            : "text-foreground"
                        }`}
                      >
                        {isForEveryone
                          ? t("forEveryone")
                          : myEntries
                              .map((e) =>
                                dependentRoleIdSet.has(e.roleId)
                                  ? `★ ${e.roleName}`
                                  : e.roleName,
                              )
                              .join(", ")}
                      </span>
                    </button>

                    {isOpen &&
                      allEntries.length > 0 &&
                      renderInlineBandList(allEntries, sd.date)}
                  </div>
                );
              })}
            </div>
          ) : (
            !nextShift && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {t("noAssignmentsThisMonth")}
              </p>
            )
          )}
        </>
      ) : (
        /* Full-group calm chronological cards */
        <div className="space-y-2.5">
          {fullGroupDates.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t("noEntries")}
            </p>
          ) : (
            fullGroupDates.map((sd) => {
              const key = rowKey(sd);
              const isForEveryone = sd.type === "for_everyone";
              const allEntries = isForEveryone ? [] : entriesByDateKey(sd);
              const timeRange = getDateDisplayTimeRange(sd);
              const label = getDateDisplayLabel(sd);
              const isOpen = expandedKey === key;
              const past = isPast(sd.date);

              return (
                <div
                  key={key}
                  className={`rounded-lg border border-border bg-card p-3.5 ${
                    past ? "opacity-55" : ""
                  }`}
                >
                  <button
                    type="button"
                    disabled={allEntries.length === 0}
                    onClick={() =>
                      allEntries.length > 0 &&
                      setExpandedKey(isOpen ? null : key)
                    }
                    className="w-full text-left disabled:cursor-default"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">
                        {formatDateWeekdayDay(sd.date)}
                        {timeRange && (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · {timeRange}
                          </span>
                        )}
                      </span>
                      {label && (
                        <span className="text-xs text-muted-foreground italic shrink-0">
                          {label}
                        </span>
                      )}
                    </div>
                    {isForEveryone ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("forEveryone")}
                      </p>
                    ) : (
                      !isOpen &&
                      allEntries.length > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground line-clamp-1">
                          {allEntries
                            .map((e) => `${e.roleName}: ${e.memberName}`)
                            .join(" · ")}
                        </p>
                      )
                    )}
                  </button>

                  {isOpen &&
                    allEntries.length > 0 &&
                    renderInlineBandList(allEntries, sd.date)}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Quiet footer bar */}
      <div className="flex items-center justify-between gap-2 border-t border-border pt-4 text-xs">
        <div className="flex items-center gap-4">
          {schedule.members.length > 0 && (
            <button
              type="button"
              onClick={
                isPersonalMode
                  ? onToggleFullGroup
                  : filteredMemberId != null
                    ? onToggleFullGroup
                    : onOpenIdentityPicker
              }
              className="font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              {isPersonalMode
                ? t("viewFullGroup")
                : filteredMemberId != null
                  ? `← ${t("backToMyDates")}`
                  : t("pickName")}
            </button>
          )}
          {hasPastDates && (
            <button
              type="button"
              onClick={onTogglePastDates}
              className="font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              {showPastDates ? t("hidePastShort") : t("showPastShort")}
            </button>
          )}
        </div>
        <ThemeToggle />
      </div>
    </div>
  );
}
