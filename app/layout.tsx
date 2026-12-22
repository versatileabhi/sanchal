import type { Metadata } from "next";
import {
  Plus_Jakarta_Sans,
  Tiro_Devanagari_Hindi,
  Tiro_Devanagari_Marathi,
} from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const tiroDevanagariMarathi = Tiro_Devanagari_Marathi({
  variable: "--font-tiro-marathi",
  subsets: ["devanagari", "latin"],
  weight: "400",
  display: "swap",
});

const tiroDevanagariHindi = Tiro_Devanagari_Hindi({
  variable: "--font-tiro-hindi",
  subsets: ["devanagari", "latin"],
  weight: "400",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000",
  ),
  title: "GallaFlow — Kirana Command Center",
  description:
    "Offline-first billing, Khata, and AI copilot for Indian Kirana stores.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "GallaFlow",
    description: "Kirana billing, Khata & AI copilot",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  manifest: "/site.webmanifest",
};

const THEME_INIT_SCRIPT = `(function(){try{var k="gallaflow_theme";var s=localStorage.getItem(k);var t=(s==="light"||s==="dark")?s:"light";var d=document.documentElement;d.dataset.theme=t;d.classList.toggle("dark",t==="dark");d.style.colorScheme=t;}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${tiroDevanagariMarathi.variable} ${tiroDevanagariHindi.variable} h-full antialiased`}
    >
      <head>
        <meta
          name="theme-color"
          content="#1A73E8"
          media="(prefers-color-scheme: light)"
        />
        <meta
          name="theme-color"
          content="#0D1B2A"
          media="(prefers-color-scheme: dark)"
        />
        <meta name="msapplication-TileColor" content="#1A73E8" />
        <meta
          name="msapplication-TileImage"
          content="/android-chrome-192x192.png"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col overflow-x-hidden bg-bazaar-motif text-foreground selection:bg-saffron/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
