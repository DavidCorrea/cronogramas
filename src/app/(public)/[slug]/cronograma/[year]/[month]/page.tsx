import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadPublicScheduleBySlug } from "@/lib/public-schedule";
import SharedScheduleView from "@/components/SharedScheduleView";

export const revalidate = 86400;

// Without generateStaticParams, Next.js renders this dynamic route on every
// request and ignores `revalidate`. Returning [] prerenders nothing at build
// but enables ISR: each schedule is rendered on first visit, then served from
// the CDN and refreshed in the background (or on demand via revalidateCronograma).
// Anything in this route's layouts that reads cookies or headers (e.g. auth())
// makes it fail at runtime with DYNAMIC_SERVER_USAGE.
export function generateStaticParams() {
  return [];
}

export default async function SharedSchedulePage({
  params,
}: {
  params: Promise<{ slug: string; year: string; month: string }>;
}) {
  const { slug, year: yearStr, month: monthStr } = await params;

  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    notFound();
  }

  const result = await loadPublicScheduleBySlug(slug, year, month);
  if (result.status === "group_not_found") {
    notFound();
  }

  if (result.status === "schedule_not_found") {
    const t = await getTranslations("cronograma");
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="text-center">
          <h1 className="text-2xl font-bold">{t("agendaNotFound")}</h1>
          <p className="mt-2 text-muted-foreground">
            {t("noAgendaForMonth")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <SharedScheduleView
      schedule={result.data}
      basePath={`/${slug}/cronograma`}
      slug={slug}
    />
  );
}
