import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { db } from "./db";
import {
  schedules,
  scheduleDateAssignments,
  scheduleDate,
  members,
  roles,
  groups,
  recurringEvents,
} from "@/db/schema";
import { eq, and, or, lt, gt, gte, inArray, asc, desc } from "drizzle-orm";
import { findHolidayConflicts, loadConflictingHolidays } from "./holiday-conflicts";
import { monthRange } from "./month-range";

/**
 * Cache tag for a group's public schedule of a given month/year. Shared by the
 * `unstable_cache` wrapper around the builder and the `revalidateTag` call in
 * {@link revalidateCronograma}, so a single mutation invalidates both the ISR
 * page and the cached builder output.
 */
function cronogramaTag(groupId: number, year: number, month: number) {
  return `cronograma:${groupId}:${year}:${month}`;
}

function cronogramaSlugTag(slug: string, year: number, month: number) {
  return `cronograma-slug:${slug}:${year}:${month}`;
}

function cronogramaGroupSlugTag(slug: string) {
  return `cronograma-group-slug:${slug}`;
}

/**
 * Revalidate TTL, kept consistent with the SSR page (`revalidate = 86400`).
 * Every mutation already calls revalidateCronograma / revalidateGroupCronogramas
 * for on-demand invalidation, so a 24-hour TTL maximizes CDN cache hits.
 */
export const CRONOGRAMA_REVALIDATE_SECONDS = 86400;

/**
 * Revalidate the public cronograma page for a schedule's month: both the ISR
 * page and the cached builder output (via the shared tags).
 * Call after any mutation that changes the public view (commit, assignment
 * edit, date add/remove, note change, schedule delete).
 */
export async function revalidateCronograma(
  groupId: number,
  month: number,
  year: number,
  /** Pass when the caller already knows it, to skip the slug lookup. */
  slug?: string,
) {
  // Next.js 16 requires a cache-life profile; "max" purges the tagged
  // `unstable_cache` entry on demand (read-after-write on the next request).
  revalidateTag(cronogramaTag(groupId, year, month), "max");

  const resolvedSlug =
    slug ??
    (await db
      .select({ slug: groups.slug })
      .from(groups)
      .where(eq(groups.id, groupId))
      .then((rows) => rows[0]?.slug));

  if (resolvedSlug) {
    revalidateTag(cronogramaSlugTag(resolvedSlug, year, month), "max");
    revalidateTag(cronogramaGroupSlugTag(resolvedSlug), "max");
    revalidatePath(`/${resolvedSlug}/cronograma/${year}/${month}`);
    revalidatePath(`/${resolvedSlug}/cronograma`);
  }
}

/**
 * Revalidate every published month of a group.
 *
 * Config changes (deleting a role, deactivating an event, recalculating
 * assignments) rewrite schedule rows across many months at once, so there is
 * no single month to invalidate.
 */
export async function revalidateGroupCronogramas(groupId: number) {
  const [group, publishedMonths] = await Promise.all([
    db
      .select({ slug: groups.slug })
      .from(groups)
      .where(eq(groups.id, groupId))
      .then((rows) => rows[0]),
    db
      .select({ month: schedules.month, year: schedules.year })
      .from(schedules)
      .where(and(eq(schedules.groupId, groupId), eq(schedules.status, "committed"))),
  ]);

  if (group) {
    revalidateTag(cronogramaGroupSlugTag(group.slug), "max");
    revalidatePath(`/${group.slug}/cronograma`);
  }

  for (const { month, year } of publishedMonths) {
    revalidateTag(cronogramaTag(groupId, year, month), "max");
    if (group) {
      revalidateTag(cronogramaSlugTag(group.slug, year, month), "max");
      revalidatePath(`/${group.slug}/cronograma/${year}/${month}`);
    }
  }
}


/**
 * Build the full public schedule response for a committed schedule.
 *
 * Pure DB reads keyed by primitives (no request/cookies access), so it is safe
 * to wrap in `unstable_cache` — see {@link buildPublicScheduleResponse}. The
 * group's name and calendar-export flag are passed in by the caller (which
 * already resolved the group), avoiding a redundant group lookup here.
 */
async function buildPublicScheduleResponseUncached(schedule: {
  id: number;
  month: number;
  year: number;
  groupId: number;
  groupName: string;
  calendarExportEnabled: boolean;
}) {
  const { id, month, year, groupId, groupName, calendarExportEnabled } = schedule;
  const { start: monthStart, end: monthEnd } = monthRange(year, month);

  const [
    entriesWithDate,
    allMembers,
    allRoles,
    scheduleDatesResult,
    prevSchedule,
    nextSchedule,
    conflictingHolidays,
  ] = await Promise.all([
    db
      .select({
        id: scheduleDateAssignments.id,
        scheduleDateId: scheduleDateAssignments.scheduleDateId,
        date: scheduleDate.date,
        roleId: scheduleDateAssignments.roleId,
        memberId: scheduleDateAssignments.memberId,
      })
      .from(scheduleDateAssignments)
      .innerJoin(scheduleDate, eq(scheduleDateAssignments.scheduleDateId, scheduleDate.id))
      .where(eq(scheduleDate.scheduleId, id)),

    db
      .select({
        id: members.id,
        name: members.name,
        userId: members.userId,
      })
      .from(members)
      .where(eq(members.groupId, groupId)),

    db
      .select({
        id: roles.id,
        name: roles.name,
        displayOrder: roles.displayOrder,
        isRelevant: roles.isRelevant,
        dependsOnRoleId: roles.dependsOnRoleId,
      })
      .from(roles)
      .where(eq(roles.groupId, groupId)),

    db
      .select({
        id: scheduleDate.id,
        date: scheduleDate.date,
        type: scheduleDate.type,
        label: scheduleDate.label,
        note: scheduleDate.note,
        startTimeUtc: scheduleDate.startTimeUtc,
        endTimeUtc: scheduleDate.endTimeUtc,
        recurringEventId: scheduleDate.recurringEventId,
        recurringEventLabel: recurringEvents.label,
      })
      .from(scheduleDate)
      .leftJoin(recurringEvents, eq(scheduleDate.recurringEventId, recurringEvents.id))
      .where(eq(scheduleDate.scheduleId, id))
      .orderBy(asc(scheduleDate.date), asc(scheduleDate.startTimeUtc)),

    db
      .select({ month: schedules.month, year: schedules.year })
      .from(schedules)
      .where(
        and(
          eq(schedules.groupId, groupId),
          eq(schedules.status, "committed"),
          or(
            lt(schedules.year, year),
            and(eq(schedules.year, year), lt(schedules.month, month))
          )
        )
      )
      .orderBy(desc(schedules.year), desc(schedules.month))
      .limit(1)
      .then((rows) => rows[0] ?? null),

    db
      .select({ month: schedules.month, year: schedules.year })
      .from(schedules)
      .where(
        and(
          eq(schedules.groupId, groupId),
          eq(schedules.status, "committed"),
          or(
            gt(schedules.year, year),
            and(eq(schedules.year, year), gt(schedules.month, month))
          )
        )
      )
      .orderBy(asc(schedules.year), asc(schedules.month))
      .limit(1)
      .then((rows) => rows[0] ?? null),

    loadConflictingHolidays(groupId, monthStart, monthEnd),
  ]);

  const holidayConflicts = findHolidayConflicts(
    entriesWithDate.map((e) => ({ date: e.date, memberId: e.memberId })),
    allMembers.map((m) => ({ id: m.id, name: m.name, userId: m.userId })),
    conflictingHolidays,
  );

  // Pure computation
  const dependentRoleIds = allRoles
    .filter((r) => r.dependsOnRoleId != null)
    .map((r) => r.id);

  const memberNameById = new Map(allMembers.map((m) => [m.id, m.name]));
  const roleNameById = new Map(allRoles.map((r) => [r.id, r.name]));

  const enrichedEntries = entriesWithDate.map((entry) => ({
    ...entry,
    memberName: memberNameById.get(entry.memberId) ?? "Desconocido",
    roleName: roleNameById.get(entry.roleId) ?? "Desconocido",
  }));

  const uniqueMembers = [
    ...new Map(
      entriesWithDate.map((e) => [
        e.memberId,
        { id: e.memberId, name: memberNameById.get(e.memberId) ?? "Desconocido" },
      ])
    ).values(),
  ].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  return {
    groupName: groupName ?? undefined,
    calendarExportEnabled,
    month,
    year,
    entries: enrichedEntries,
    members: uniqueMembers,
    scheduleDates: scheduleDatesResult.map((sd) => ({
      id: sd.id,
      date: sd.date,
      type: (String(sd.type).toLowerCase() === "for_everyone" ? "for_everyone" : "assignable") as "assignable" | "for_everyone",
      label: sd.label,
      note: sd.note,
      startTimeUtc: sd.startTimeUtc ?? "00:00",
      endTimeUtc: sd.endTimeUtc ?? "23:59",
      recurringEventLabel: sd.recurringEventLabel ?? null,
    })),
    dependentRoleIds,
    // Only the columns the public view renders (name, order, relevance).
    roles: allRoles.map((r) => ({
      id: r.id,
      name: r.name,
      displayOrder: r.displayOrder,
      isRelevant: r.isRelevant,
    })),
    prevSchedule,
    nextSchedule,
    // memberName is intentionally dropped — the view only needs date + memberId.
    holidayConflicts: holidayConflicts.map((c) => ({ date: c.date, memberId: c.memberId })),
  };
}

/**
 * Cached wrapper around {@link buildPublicScheduleResponseUncached}.
 *
 * Keyed by groupId + year + month + scheduleId and tagged with
 * `cronograma:${groupId}:${year}:${month}` so {@link revalidateCronograma}
 * invalidates it on commit/edit. TTL matches the SSR page (300s). This makes
 * the dynamic JSON API path cheap instead of re-querying on every request.
 */
export async function buildPublicScheduleResponse(schedule: {
  id: number;
  month: number;
  year: number;
  groupId: number;
  groupName: string;
  calendarExportEnabled: boolean;
}) {
  const { id, month, year, groupId } = schedule;
  const cached = unstable_cache(
    () => buildPublicScheduleResponseUncached(schedule),
    ["public-schedule", String(groupId), String(year), String(month), String(id)],
    {
      revalidate: CRONOGRAMA_REVALIDATE_SECONDS,
      tags: [cronogramaTag(groupId, year, month)],
    },
  );
  return cached();
}

export type PublicScheduleLookupResult =
  | { status: "group_not_found" }
  | { status: "schedule_not_found"; groupName: string }
  | {
      status: "ok";
      data: Awaited<ReturnType<typeof buildPublicScheduleResponseUncached>>;
    };

async function loadPublicScheduleBySlugUncached(
  slug: string,
  year: number,
  month: number,
): Promise<PublicScheduleLookupResult> {
  // Resolve the group and its committed schedule for (year, month) in a single
  // joined query instead of two sequential round trips.
  const row = (
    await db
      .select({
        groupId: groups.id,
        groupName: groups.name,
        calendarExportEnabled: groups.calendarExportEnabled,
        scheduleId: schedules.id,
      })
      .from(groups)
      .leftJoin(
        schedules,
        and(
          eq(schedules.groupId, groups.id),
          eq(schedules.month, month),
          eq(schedules.year, year),
          eq(schedules.status, "committed"),
        ),
      )
      .where(eq(groups.slug, slug))
      .limit(1)
  )[0];

  if (!row) {
    return { status: "group_not_found" };
  }

  if (row.scheduleId == null) {
    return { status: "schedule_not_found", groupName: row.groupName };
  }

  const data = await buildPublicScheduleResponseUncached({
    id: row.scheduleId,
    month,
    year,
    groupId: row.groupId,
    groupName: row.groupName,
    calendarExportEnabled: row.calendarExportEnabled,
  });

  return { status: "ok", data };
}

/**
 * Cached end-to-end loader for a public cronograma by `(slug, year, month)`.
 *
 * Wraps both the group/schedule lookup and the schedule response builder in a
 * single `unstable_cache` entry so public API requests and ISR misses pay zero
 * uncached DB round trips when warm. Invalidated on demand by
 * {@link revalidateCronograma} and {@link revalidateGroupCronogramas}.
 */
export async function loadPublicScheduleBySlug(
  slug: string,
  year: number,
  month: number,
): Promise<PublicScheduleLookupResult> {
  const cached = unstable_cache(
    () => loadPublicScheduleBySlugUncached(slug, year, month),
    ["public-schedule-by-slug", slug, String(year), String(month)],
    {
      revalidate: CRONOGRAMA_REVALIDATE_SECONDS,
      tags: [
        cronogramaSlugTag(slug, year, month),
        cronogramaGroupSlugTag(slug),
      ],
    },
  );
  return cached();
}

export interface PublicFeedEntry {
  id: number;
  roleId: number;
  roleName: string;
  memberId: number;
  memberName: string;
}

export interface PublicFeedDate {
  id: number;
  date: string;
  year: number;
  month: number;
  type: "assignable" | "for_everyone";
  label: string | null;
  note: string | null;
  startTimeUtc: string;
  endTimeUtc: string;
  recurringEventLabel: string | null;
  entries: PublicFeedEntry[];
}

export interface PublicUpcomingFeedData {
  groupName: string;
  slug: string;
  calendarExportEnabled: boolean;
  members: { id: number; name: string }[];
  roles: { id: number; name: string; displayOrder: number; isRelevant: boolean; dependsOnRoleId: number | null }[];
  dates: PublicFeedDate[];
  holidayConflicts: { date: string; memberId: number }[];
}

export type PublicUpcomingFeedResult =
  | { status: "group_not_found" }
  | { status: "ok"; data: PublicUpcomingFeedData };

async function loadPublicUpcomingFeedBySlugUncached(
  slug: string,
): Promise<PublicUpcomingFeedResult> {
  const group = (
    await db
      .select({
        id: groups.id,
        name: groups.name,
        slug: groups.slug,
        calendarExportEnabled: groups.calendarExportEnabled,
      })
      .from(groups)
      .where(eq(groups.slug, slug))
      .limit(1)
  )[0];

  if (!group) {
    return { status: "group_not_found" };
  }

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;

  const committedSchedules = await db
    .select({
      id: schedules.id,
      month: schedules.month,
      year: schedules.year,
    })
    .from(schedules)
    .where(
      and(
        eq(schedules.groupId, group.id),
        eq(schedules.status, "committed"),
        or(
          gt(schedules.year, currentYear),
          and(eq(schedules.year, currentYear), gte(schedules.month, currentMonth)),
        ),
      ),
    )
    .orderBy(asc(schedules.year), asc(schedules.month));

  if (committedSchedules.length === 0) {
    return {
      status: "ok",
      data: {
        groupName: group.name,
        slug: group.slug,
        calendarExportEnabled: group.calendarExportEnabled,
        members: [],
        roles: [],
        dates: [],
        holidayConflicts: [],
      },
    };
  }

  const scheduleIds = committedSchedules.map((s) => s.id);
  const scheduleMetaById = new Map(
    committedSchedules.map((s) => [s.id, { year: s.year, month: s.month }]),
  );
  const firstSchedule = committedSchedules[0];
  const lastSchedule = committedSchedules[committedSchedules.length - 1];
  const rangeStart = monthRange(firstSchedule.year, firstSchedule.month).start;
  const rangeEnd = monthRange(lastSchedule.year, lastSchedule.month).end;

  const [scheduleDatesRows, assignmentRows, allMembers, allRoles, conflictingHolidays] =
    await Promise.all([
      db
        .select({
          id: scheduleDate.id,
          scheduleId: scheduleDate.scheduleId,
          date: scheduleDate.date,
          type: scheduleDate.type,
          label: scheduleDate.label,
          note: scheduleDate.note,
          startTimeUtc: scheduleDate.startTimeUtc,
          endTimeUtc: scheduleDate.endTimeUtc,
          recurringEventLabel: recurringEvents.label,
        })
        .from(scheduleDate)
        .leftJoin(recurringEvents, eq(scheduleDate.recurringEventId, recurringEvents.id))
        .where(inArray(scheduleDate.scheduleId, scheduleIds))
        .orderBy(asc(scheduleDate.date), asc(scheduleDate.startTimeUtc)),

      db
        .select({
          id: scheduleDateAssignments.id,
          scheduleDateId: scheduleDateAssignments.scheduleDateId,
          date: scheduleDate.date,
          roleId: scheduleDateAssignments.roleId,
          memberId: scheduleDateAssignments.memberId,
        })
        .from(scheduleDateAssignments)
        .innerJoin(scheduleDate, eq(scheduleDateAssignments.scheduleDateId, scheduleDate.id))
        .where(inArray(scheduleDate.scheduleId, scheduleIds)),

      db
        .select({
          id: members.id,
          name: members.name,
          userId: members.userId,
        })
        .from(members)
        .where(eq(members.groupId, group.id)),

      db
        .select({
          id: roles.id,
          name: roles.name,
          displayOrder: roles.displayOrder,
          isRelevant: roles.isRelevant,
          dependsOnRoleId: roles.dependsOnRoleId,
        })
        .from(roles)
        .where(eq(roles.groupId, group.id))
        .orderBy(asc(roles.displayOrder)),

      loadConflictingHolidays(group.id, rangeStart, rangeEnd),
    ]);

  const memberNameById = new Map(allMembers.map((m) => [m.id, m.name]));
  const roleNameById = new Map(allRoles.map((r) => [r.id, r.name]));
  const roleOrderById = new Map(allRoles.map((r, i) => [r.id, i]));

  const entriesByScheduleDateId = new Map<number, PublicFeedEntry[]>();
  const activeMemberIds = new Set<number>();

  for (const row of assignmentRows) {
    activeMemberIds.add(row.memberId);
    const list = entriesByScheduleDateId.get(row.scheduleDateId) ?? [];
    list.push({
      id: row.id,
      roleId: row.roleId,
      roleName: roleNameById.get(row.roleId) ?? "Desconocido",
      memberId: row.memberId,
      memberName: memberNameById.get(row.memberId) ?? "Desconocido",
    });
    entriesByScheduleDateId.set(row.scheduleDateId, list);
  }

  for (const list of entriesByScheduleDateId.values()) {
    list.sort(
      (a, b) =>
        (roleOrderById.get(a.roleId) ?? 999) - (roleOrderById.get(b.roleId) ?? 999),
    );
  }

  const holidayConflicts = findHolidayConflicts(
    assignmentRows.map((e) => ({ date: e.date, memberId: e.memberId })),
    allMembers.map((m) => ({ id: m.id, name: m.name, userId: m.userId })),
    conflictingHolidays,
  );

  const feedMembers = [...activeMemberIds]
    .map((id) => ({ id, name: memberNameById.get(id) ?? "Desconocido" }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const dates: PublicFeedDate[] = scheduleDatesRows.map((sd) => {
    const meta = scheduleMetaById.get(sd.scheduleId);
    const [yStr, mStr] = sd.date.split("-");
    return {
      id: sd.id,
      date: sd.date,
      year: meta?.year ?? parseInt(yStr, 10),
      month: meta?.month ?? parseInt(mStr, 10),
      type:
        String(sd.type).toLowerCase() === "for_everyone"
          ? "for_everyone"
          : "assignable",
      label: sd.label,
      note: sd.note,
      startTimeUtc: sd.startTimeUtc ?? "00:00",
      endTimeUtc: sd.endTimeUtc ?? "23:59",
      recurringEventLabel: sd.recurringEventLabel ?? null,
      entries: entriesByScheduleDateId.get(sd.id) ?? [],
    };
  });

  return {
    status: "ok",
    data: {
      groupName: group.name,
      slug: group.slug,
      calendarExportEnabled: group.calendarExportEnabled,
      members: feedMembers,
      roles: allRoles,
      dates,
      holidayConflicts: holidayConflicts.map((c) => ({
        date: c.date,
        memberId: c.memberId,
      })),
    },
  };
}

/**
 * Cached loader for the continuous upcoming feed (`/[slug]/cronograma`).
 * Returns all committed dates from the current month onward across all
 * published months, invalidated on demand via `cronograma-group-slug:${slug}`.
 */
export async function loadPublicUpcomingFeedBySlug(
  slug: string,
): Promise<PublicUpcomingFeedResult> {
  const cached = unstable_cache(
    () => loadPublicUpcomingFeedBySlugUncached(slug),
    ["public-upcoming-feed", slug],
    {
      revalidate: CRONOGRAMA_REVALIDATE_SECONDS,
      tags: [cronogramaGroupSlugTag(slug)],
    },
  );
  return cached();
}
