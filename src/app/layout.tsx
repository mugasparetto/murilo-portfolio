import { PrismicPreview } from "@prismicio/next";
import { repositoryName } from "@/prismicio";

import ClientProvider from "./components/ClientProvider";
import ScrollRail from "./components/ScrollRail";
import SiteNav from "./components/SiteNav";
import IntroShell from "./loading/IntroShell";
import { introHeadScript } from "./loading/headScript";

import "./globals.css";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // the head script marks <html> for the intro before React sees it
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* first, before anything is painted: see loading/headScript */}
        <script dangerouslySetInnerHTML={{ __html: introHeadScript }} />
      </head>
      <body>
        <ClientProvider>{children}</ClientProvider>
        {/* outside the provider: fixed to the viewport, so it belongs to the
            page rather than the scroller or the canvas */}
        <SiteNav />
        <ScrollRail />
        {/* the door's outline and the count, from the first paint */}
        <IntroShell />
      </body>
      <PrismicPreview repositoryName={repositoryName} />
    </html>
  );
}
