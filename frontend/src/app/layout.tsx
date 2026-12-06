import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "StreamShield | Centro de seguridad en vivo",
  description: "Protege tus comunidades en directo con detección de actividad sospechosa, inteligencia de amenazas y gestión de incidentes.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.ico",
    apple: "/icon.svg",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-cyber-bg antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
