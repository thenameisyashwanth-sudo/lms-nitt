import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "NITT LMS", template: "%s | NITT LMS" },
  description: "Learning Management System of the National Institute of Technology, Tiruchirappalli.",
  robots: { index: false },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#12284b" }, { media: "(prefers-color-scheme: dark)", color: "#0b1322" }] };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
