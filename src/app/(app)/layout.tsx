import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import esMessages from "../../../messages/es.json";
import { auth } from "@/lib/auth";
import QueryProvider from "@/components/QueryProvider";
import SessionProvider from "@/components/SessionProvider";
import AppNavBar from "@/components/AppNavBar";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";

/**
 * Layout for the signed-in app. The session, React Query provider, and full
 * translation bundle live here (not in the root layout) so the public
 * cronograma under (public) stays cacheable and lean.
 */
export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [session, messages] = await Promise.all([auth(), getMessages()]);
  return (
    <NextIntlClientProvider messages={messages ?? esMessages}>
      <QueryProvider>
        <SessionProvider session={session}>
          <AppNavBar />
          <KeyboardShortcuts />
          {children}
        </SessionProvider>
      </QueryProvider>
    </NextIntlClientProvider>
  );
}
