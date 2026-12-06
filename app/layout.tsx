import type { Metadata, Viewport } from "next";
import { Figtree, Syne } from "next/font/google";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
  display: "swap",
});

const syne = Syne({
  variable: "--font-syne",
  subsets: ["latin"],
  display: "swap",
});

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://lumoedge.com";

const brandDescription =
  "Lumoedge — a calm edge for modern trading workflows.";

export const viewport: Viewport = {
  themeColor: "#06080c",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  // No "%s · Lumoedge" template — iOS Add to Home Screen must show "Lumoedge" only.
  title: "Lumoedge",
  description: brandDescription,
  applicationName: "Lumoedge",
  metadataBase: new URL(siteUrl),
  appleWebApp: {
    capable: true,
    title: "Lumoedge",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      {
        url: "/apple-touch-icon-precomposed.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  openGraph: {
    type: "website",
    url: siteUrl,
    siteName: "Lumoedge",
    title: "Lumoedge",
    description: brandDescription,
    images: [
      {
        url: "/icons/og-share.jpg",
        width: 1200,
        height: 630,
        alt: "Lumoedge",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Lumoedge",
    description: brandDescription,
    images: ["/icons/og-share.jpg"],
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${figtree.variable} ${syne.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-ink text-ivory">
        {children}
      </body>
    </html>
  );
}
