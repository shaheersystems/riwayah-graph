import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Isnad Graph Explorer — riwayah-graph",
  description: "Source-traceable Hadith transmission-chain knowledge graph explorer.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
