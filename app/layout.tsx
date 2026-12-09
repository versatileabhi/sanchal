import type { Metadata } from "next";
import {
  Inter,
  Plus_Jakarta_Sans,
  Tiro_Devanagari_Hindi,
  Tiro_Devanagari_Marathi,
} from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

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
  title: "GallaFlow — Retail OS for Neighbourhood Stores",
  description:
    "AI-first, vernacular-first dark telemetry operating system for Indian neighbourhood kirana stores.",
  icons: {
    icon: [
      { url: "/brand/gallaflow-avatar.png", type: "image/png" },
      { url: "/favicon.ico" },
    ],
    apple: "/brand/gallaflow-avatar.png",
  },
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
      className={`${inter.variable} ${plusJakartaSans.variable} ${tiroDevanagariMarathi.variable} ${tiroDevanagariHindi.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col overflow-x-hidden bg-bazaar-motif text-foreground selection:bg-saffron/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
