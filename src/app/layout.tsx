import type { Metadata, Viewport } from "next";
import { Cinzel, Montserrat, Montserrat_Alternates } from "next/font/google";
import { AppShell } from "@/components/app-shell";
import { ServiceWorkerRegister } from "@/components/sw-register";
import "./globals.css";

// Same typefaces as the Maya Hospital Reception app.
const cinzel = Cinzel({ variable: "--font-cinzel", subsets: ["latin"], weight: "400" });
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"] });
const montserratAlt = Montserrat_Alternates({ variable: "--font-montserrat-alt", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Maya Pharmacy & Inventory",
  description: "Pharmacy billing, package tabs and inventory for Maya Hospital & Multi Speciality Centre",
  icons: { icon: "/brand/icon-192.png", apple: "/brand/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#12314e" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${cinzel.variable} ${montserrat.variable} ${montserratAlt.variable}`}>
      <body>
        <ServiceWorkerRegister />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
