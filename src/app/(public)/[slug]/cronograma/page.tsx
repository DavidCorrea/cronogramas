import { notFound } from "next/navigation";
import { loadPublicUpcomingFeedBySlug } from "@/lib/public-schedule";
import PublicFeedView from "@/components/PublicFeedView";

export const revalidate = 86400;

export function generateStaticParams() {
  return [];
}

/**
 * Primary public cronograma: a continuous upcoming feed from today onward
 * across all published months, with remembered personal identity.
 */
export default async function CronogramaPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await loadPublicUpcomingFeedBySlug(slug);
  if (result.status === "group_not_found") {
    notFound();
  }

  return <PublicFeedView feed={result.data} />;
}
