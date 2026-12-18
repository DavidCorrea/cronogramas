import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/api-helpers";
import { checkCronogramaRateLimit } from "@/lib/rate-limit";
import { loadPublicScheduleBySlug } from "@/lib/public-schedule";

const CACHE_CONTROL_HEADER = "public, s-maxage=3600, stale-while-revalidate=86400";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; year: string; month: string }> }
) {
  if (!checkCronogramaRateLimit(request)) {
    return apiError("Demasiadas solicitudes. Intenta de nuevo en un minuto.", 429, "RATE_LIMITED");
  }
  const { slug, year: yearStr, month: monthStr } = await params;

  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    return apiError("Parámetros inválidos", 400, "VALIDATION");
  }

  const result = await loadPublicScheduleBySlug(slug, year, month);
  if (result.status === "group_not_found") {
    return apiError("Grupo no encontrado", 404, "GROUP_NOT_FOUND");
  }

  if (result.status === "schedule_not_found") {
    return NextResponse.json(
      { error: "Agenda no encontrada" },
      { status: 404 }
    );
  }

  return NextResponse.json(result.data, {
    headers: { "Cache-Control": CACHE_CONTROL_HEADER },
  });
}
