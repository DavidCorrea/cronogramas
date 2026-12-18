import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import esMessages from "../../../messages/es.json";

const PUBLIC_NAMESPACES = [
  "cronograma",
  "schedules",
  "common",
  "errorBoundary",
  "nav",
] as const;

function pickPublicMessages(all: Record<string, unknown>) {
  const picked: Record<string, unknown> = {};
  for (const ns of PUBLIC_NAMESPACES) {
    if (ns in all) {
      picked[ns] = all[ns];
    }
  }
  return picked;
}

/**
 * Layout for public routes (cronograma). Never reads cookies or session so
 * ISR/CDN caching stays intact, omits QueryProvider, and only serializes the
 * translation namespaces used on the public view.
 */
export default async function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const allMessages = ((await getMessages()) ?? esMessages) as Record<
    string,
    unknown
  >;
  const messages = pickPublicMessages(allMessages);
  return (
    <NextIntlClientProvider locale="es" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
