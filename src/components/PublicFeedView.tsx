"use client";

import { useEffect, useMemo, useState, useCallback, useTransition } from "react";
import { useTranslations } from "next-intl";
import { formatDateLong, formatDateWeekdayDay } from "@/lib/timezone-utils";
import { getRawArray } from "@/lib/intl-utils";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  getRelativeLabel,
  getTodayISO,
  MONTH_NAMES,
} from "@/components/SharedScheduleView/types";
import {
  getDateDisplayLabel,
  getDateDisplayTimeRange,
} from "@/components/SharedScheduleView/helpers";
import type {
  PublicFeedDate,
  PublicFeedEntry,
  PublicUpcomingFeedData,
} from "@/lib/public-schedule";

type StoredChoice =
  | { mode: "all" }
  | { mode: "member"; id: number; name: string };

function storageKey(slug: string) {
  return `cronograma-member:${slug}`;
}

function readStoredChoice(
  slug: string,
  members: { id: number; name: string }[],
): StoredChoice | null {
  try {
    const raw = localStorage.getItem(storageKey(slug));
    if (!raw) return null;
    if (raw === "all") return { mode: "all" };
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw) as Partial<StoredChoice>;
      if (parsed.mode === "all") return { mode: "all" };
      if (
        parsed.mode === "member" &&
        typeof parsed.id === "number" &&
        typeof parsed.name === "string"
      ) {
        const live = members.find((m) => m.id === parsed.id);
        return { mode: "member", id: parsed.id, name: live?.name ?? parsed.name };
      }
      return null;
    }
    const id = parseInt(raw, 10);
    if (!isNaN(id)) {
      const match = members.find((m) => m.id === id);
      if (match) return { mode: "member", id: match.id, name: match.name };
    }
  } catch {
    // Ignore storage errors (private browsing, etc.)
  }
  return null;
}

function writeStoredChoice(slug: string, choice: StoredChoice) {
  try {
    localStorage.setItem(storageKey(slug), JSON.stringify(choice));
  } catch {
    // Ignore storage errors
  }
}

/** Parse YYYY-MM-DD into calendar badge parts (e.g. VIE / 18 / DIC) without timezone drift. */
function getDateBadgeParts(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const weekday = new Intl.DateTimeFormat("es-ES", { weekday: "short" })
    .format(date)
    .replace(/\.$/, "")
    .toUpperCase();
  const month = new Intl.DateTimeFormat("es-ES", { month: "short" })
    .format(date)
    .replace(/\.$/, "")
    .toUpperCase();
  return { weekday, day: String(d), month };
}

function capitalizeFirst(str: string): string {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

/** Group entries by role (preserving role order) so large ensembles stay compact. */
function groupEntriesByRole(entries: PublicFeedEntry[]) {
  const grouped: {
    roleId: number;
    roleName: string;
    members: { id: number; name: string }[];
  }[] = [];
  const byRoleId = new Map<number, (typeof grouped)[number]>();

  for (const e of entries) {
    let group = byRoleId.get(e.roleId);
    if (!group) {
      group = { roleId: e.roleId, roleName: e.roleName, members: [] };
      byRoleId.set(e.roleId, group);
      grouped.push(group);
    }
    if (!group.members.some((m) => m.id === e.memberId)) {
      group.members.push({ id: e.memberId, name: e.memberName });
    }
  }
  return grouped;
}

export default function PublicFeedView({
  feed,
}: {
  feed: PublicUpcomingFeedData;
}) {
  const t = useTranslations("cronograma");
  const tSchedules = useTranslations("schedules");
  const monthNames =
    getRawArray(tSchedules, "months").length > 0
      ? getRawArray(tSchedules, "months")
      : MONTH_NAMES;

  const [, startTransition] = useTransition();
  const [today, setToday] = useState("");
  const [selectedMember, setSelectedMember] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showFullGroup, setShowFullGroup] = useState(false);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    const todayIso = getTodayISO();
    const stored = readStoredChoice(feed.slug, feed.members);
    queueMicrotask(() => {
      setToday(todayIso);
      if (stored?.mode === "member") {
        setSelectedMember({ id: stored.id, name: stored.name });
        setShowFullGroup(false);
        setShowPicker(false);
      } else if (stored?.mode === "all") {
        setShowFullGroup(true);
        setShowPicker(false);
      } else if (feed.members.length > 0) {
        setShowPicker(true);
      }
    });
  }, [feed.slug, feed.members]);

  const dependentRoleIdSet = useMemo(
    () =>
      new Set(
        feed.roles
          .filter((r) => r.dependsOnRoleId != null)
          .map((r) => r.id),
      ),
    [feed.roles],
  );

  const conflictSet = useMemo(
    () =>
      new Set(feed.holidayConflicts.map((c) => `${c.date}-${c.memberId}`)),
    [feed.holidayConflicts],
  );

  const hasConflict = useCallback(
    (date: string, memberId: number) => conflictSet.has(`${date}-${memberId}`),
    [conflictSet],
  );

  const upcomingDates = useMemo(() => {
    if (!today) return feed.dates;
    return feed.dates.filter((d) => d.date >= today);
  }, [feed.dates, today]);

  const personalDates = useMemo(() => {
    if (!selectedMember) return [];
    return upcomingDates.filter((d) => {
      if (d.type === "for_everyone") return true;
      return d.entries.some((e) => e.memberId === selectedMember.id);
    });
  }, [upcomingDates, selectedMember]);

  const isPersonalMode = !showFullGroup && selectedMember != null;

  const nextShift = useMemo(() => {
    if (!isPersonalMode) return null;
    return personalDates.find((d) => d.type !== "for_everyone") ?? null;
  }, [isPersonalMode, personalDates]);

  const timelineDates = useMemo(() => {
    if (isPersonalMode) {
      return nextShift
        ? personalDates.filter((d) => d.id !== nextShift.id)
        : personalDates;
    }
    return upcomingDates;
  }, [isPersonalMode, personalDates, upcomingDates, nextShift]);

  const datesByMonth = useMemo(() => {
    const groups: {
      key: string;
      label: string;
      dates: PublicFeedDate[];
    }[] = [];
    const byKey = new Map<string, (typeof groups)[number]>();
    for (const d of timelineDates) {
      const key = `${d.year}-${String(d.month).padStart(2, "0")}`;
      let group = byKey.get(key);
      if (!group) {
        group = {
          key,
          label: `${monthNames[d.month - 1] ?? ""} ${d.year}`,
          dates: [],
        };
        byKey.set(key, group);
        groups.push(group);
      }
      group.dates.push(d);
    }
    return groups;
  }, [timelineDates, monthNames]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return feed.members;
    return feed.members.filter((m) => m.name.toLowerCase().includes(q));
  }, [feed.members, search]);

  const handleSelectMember = useCallback(
    (member: { id: number; name: string }) => {
      writeStoredChoice(feed.slug, {
        mode: "member",
        id: member.id,
        name: member.name,
      });
      startTransition(() => {
        setSelectedMember(member);
        setShowFullGroup(false);
        setShowPicker(false);
        setSearch("");
        setExpandedId(null);
      });
    },
    [feed.slug, startTransition],
  );

  const handleChooseFullGroup = useCallback(() => {
    writeStoredChoice(feed.slug, { mode: "all" });
    startTransition(() => {
      setShowFullGroup(true);
      setShowPicker(false);
      setExpandedId(null);
    });
  }, [feed.slug, startTransition]);

  const renderGroupedLineup = (entries: PublicFeedEntry[], date: string) => {
    const grouped = groupEntriesByRole(entries);
    return (
      <div className="divide-y divide-border/50 bg-background/40">
        {grouped.map((g) => (
          <div
            key={g.roleId}
            className="grid grid-cols-[minmax(0,6.5rem)_1fr] sm:grid-cols-[minmax(0,8rem)_1fr] items-baseline gap-x-3 px-4 sm:px-5 py-2 text-xs"
          >
            <span className="truncate font-medium text-muted-foreground">
              {g.roleName}
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-foreground/90">
              {g.members.map((m, idx) => {
                const isMe = selectedMember?.id === m.id;
                const conflict = hasConflict(date, m.id);
                return (
                  <span
                    key={m.id}
                    className={
                      isMe
                        ? "whitespace-nowrap rounded bg-primary/15 px-1.5 py-0.5 font-semibold text-primary"
                        : "whitespace-nowrap"
                    }
                  >
                    {m.name}
                    {conflict && (
                      <span
                        className="ml-0.5 text-amber-500"
                        title={t("conflictWithHolidays")}
                      >
                        ⚠
                      </span>
                    )}
                    {!isMe && idx < g.members.length - 1 && (
                      <span className="text-muted-foreground/60">,</span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Calm single-row header */}
      <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-3.5">
          <h1 className="min-w-0 truncate font-[family-name:var(--font-display)] text-base sm:text-lg font-semibold uppercase tracking-wide">
            {feed.groupName}
          </h1>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:py-8">
        {/* State 1: First-visit identity picker */}
        {showPicker && feed.members.length > 0 ? (
          <div className="space-y-5">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">
                {t("whoAreYou")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("whoAreYouHint")}
              </p>
            </div>

            {feed.members.length > 6 && (
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("searchYourName")}
                className="w-full rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            )}

            <button
              type="button"
              onClick={handleChooseFullGroup}
              className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-left text-sm font-medium text-foreground hover:bg-muted/60 active:bg-muted transition-colors"
            >
              <span>{t("viewFullGroup")}</span>
              <span className="text-muted-foreground" aria-hidden>
                →
              </span>
            </button>

            <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
              {filteredMembers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectMember(m)}
                  className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-sm font-medium hover:bg-muted/60 active:bg-muted transition-colors"
                >
                  <span>{m.name}</span>
                  <span className="text-muted-foreground" aria-hidden>
                    →
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Identity bar */}
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-semibold">
                {isPersonalMode
                  ? t("yourDates", { name: selectedMember.name })
                  : t("fullGroup")}
              </h2>
              {feed.members.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPicker(true)}
                  className="shrink-0 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                >
                  {selectedMember ? t("changePerson") : t("pickName")}
                </button>
              )}
            </div>

            {/* Next shift hero card (personal mode) */}
            {isPersonalMode && nextShift && (() => {
              const myEntries = nextShift.entries.filter(
                (e) => e.memberId === selectedMember.id,
              );
              const timeRange = getDateDisplayTimeRange(nextShift);
              const label = getDateDisplayLabel(nextShift, t);
              const note = nextShift.note?.trim() ?? "";
              const badge = getDateBadgeParts(nextShift.date);
              const fullDate = capitalizeFirst(formatDateLong(nextShift.date));
              const teammateCount = new Set(
                nextShift.entries.map((e) => e.memberId),
              ).size;
              const isOpen = expandedId === nextShift.id;
              const calendarExportUrl = feed.calendarExportEnabled
                ? `/api/cronograma/${feed.slug}/${nextShift.year}/${nextShift.month}/google-calendar?memberId=${selectedMember.id}`
                : null;
              const hasFooter = Boolean(
                calendarExportUrl || nextShift.entries.length > 0,
              );

              return (
                <div className="rounded-xl border border-primary/50 bg-card overflow-hidden">
                  {/* Top label + relative badge */}
                  <div className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-3.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                      {t("nextShift")}
                    </span>
                    {today && (
                      <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary">
                        {getRelativeLabel(nextShift.date, today, t)}
                      </span>
                    )}
                  </div>

                  {/* Ticket body: date badge + event/time/roles */}
                  <div className="flex items-center gap-4 px-4 sm:px-5 py-4">
                    <div
                      aria-label={fullDate}
                      className="shrink-0 w-16 sm:w-[72px] rounded-xl border border-primary/30 bg-primary/10 px-2 py-2.5 text-center"
                    >
                      <div
                        aria-hidden="true"
                        className="text-[10px] font-semibold uppercase tracking-wider text-primary"
                      >
                        {badge.weekday}
                      </div>
                      <div
                        aria-hidden="true"
                        className="my-0.5 text-2xl sm:text-3xl font-bold leading-none tabular-nums text-foreground"
                      >
                        {badge.day}
                      </div>
                      <div
                        aria-hidden="true"
                        className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
                      >
                        {badge.month}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div>
                        <p className="text-base sm:text-lg font-semibold leading-snug text-foreground">
                          {label || timeRange || fullDate}
                        </p>
                        {label && timeRange && (
                          <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                            {timeRange}
                          </p>
                        )}
                      </div>

                      {myEntries.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {myEntries.map((e) => (
                            <span
                              key={e.roleId}
                              className="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary"
                            >
                              {dependentRoleIdSet.has(e.roleId)
                                ? `★ ${e.roleName}`
                                : e.roleName}
                            </span>
                          ))}
                        </div>
                      )}

                      {note && (
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          {note}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Footer action bar */}
                  {hasFooter && (
                    <div className="flex items-stretch border-t border-border/70 bg-muted/30">
                      {nextShift.entries.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(isOpen ? null : nextShift.id)
                          }
                          aria-expanded={isOpen}
                          className="flex flex-1 cursor-pointer items-center justify-between gap-2 px-4 sm:px-5 py-2.5 text-left text-xs font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
                        >
                          <span>
                            {isOpen
                              ? t("hideBand")
                              : `${t("seeWhoPlays")} (${teammateCount})`}
                          </span>
                          <span aria-hidden="true" className="text-[10px]">
                            {isOpen ? "▴" : "▾"}
                          </span>
                        </button>
                      ) : (
                        <span className="flex-1" />
                      )}
                      {calendarExportUrl && (
                        <div className="flex shrink-0 items-center border-l border-border/70 px-3 py-2">
                          <a
                            href={calendarExportUrl}
                            className="inline-flex items-center rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity"
                          >
                            {t("saveInCalendar")}
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  {isOpen && (
                    <div className="border-t border-border/70">
                      {renderGroupedLineup(nextShift.entries, nextShift.date)}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Month-grouped continuous timeline */}
            {datesByMonth.length > 0 ? (
              <div className="space-y-6">
                {datesByMonth.map((group) => (
                  <section key={group.key} className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      {group.label}
                    </h3>
                    <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
                      {group.dates.map((d) => {
                        const isForEveryone = d.type === "for_everyone";
                        const timeRange = getDateDisplayTimeRange(d);
                        const label = getDateDisplayLabel(d, t);
                        const isOpen = expandedId === d.id;
                        const myEntries = isPersonalMode
                          ? d.entries.filter(
                              (e) => e.memberId === selectedMember.id,
                            )
                          : [];

                        return (
                          <div key={d.id}>
                            <button
                              type="button"
                              disabled={d.entries.length === 0}
                              onClick={() =>
                                d.entries.length > 0 &&
                                setExpandedId(isOpen ? null : d.id)
                              }
                              className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors disabled:cursor-default disabled:hover:bg-transparent"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium">
                                  {formatDateWeekdayDay(d.date)}
                                  {timeRange && (
                                    <span className="font-normal text-muted-foreground">
                                      {" "}
                                      · {timeRange}
                                    </span>
                                  )}
                                </p>
                                {(label || d.note?.trim()) && (
                                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                    {label}
                                    {d.note?.trim()
                                      ? `${label ? " · " : ""}${d.note.trim()}`
                                      : ""}
                                  </p>
                                )}
                                {!isPersonalMode &&
                                  !isForEveryone &&
                                  !isOpen &&
                                  d.entries.length > 0 && (
                                    <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                                      {groupEntriesByRole(d.entries)
                                        .map(
                                          (g) =>
                                            `${g.roleName}: ${g.members.map((m) => m.name).join(", ")}`,
                                        )
                                        .join(" · ")}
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
                                  : isPersonalMode
                                    ? myEntries
                                        .map((e) =>
                                          dependentRoleIdSet.has(e.roleId)
                                            ? `★ ${e.roleName}`
                                            : e.roleName,
                                        )
                                        .join(", ")
                                    : isOpen
                                      ? "▾"
                                      : "▸"}
                              </span>
                            </button>

                            {isOpen && d.entries.length > 0 && (
                              <div className="border-t border-border/70">
                                {renderGroupedLineup(d.entries, d.date)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              !nextShift && (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  {isPersonalMode
                    ? t("noUpcomingAssignments")
                    : t("noUpcomingDates")}
                </p>
              )
            )}
          </div>
        )}
      </main>
    </div>
  );
}
