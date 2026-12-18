import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { WebVitals } from "@/components/WebVitals";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Cronogramas",
  description: "Genera cronogramas justos y rotacionales para tu banda",
};

const THEME_KEY = "band-scheduler-theme";

/** Inline script runs before first paint so first-time visitors get prefers-color-scheme without flash. */
const themeScript = `
(function(){
  try {
    var stored = localStorage.getItem("${THEME_KEY}");
    var dark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    var doc = document.documentElement;
    doc.classList.add(dark ? "dark" : "light");
    doc.classList.remove(dark ? "light" : "dark");
    doc.style.colorScheme = dark ? "dark" : "light";
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // No session, QueryProvider, or full i18n messages here: this layout also
  // wraps (public), which stays cacheable, avoids shipping React Query, and
  // only serializes the translation namespaces it needs in (public)/layout.tsx.
  return (
    <html lang="es" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <script
          dangerouslySetInnerHTML={{ __html: themeScript }}
          suppressHydrationWarning
        />
        {children}
        <Analytics />
        <SpeedInsights />
        <WebVitals />
      </body>
    </html>
  );
}
