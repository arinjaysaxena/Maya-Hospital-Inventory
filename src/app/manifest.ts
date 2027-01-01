import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Maya Pharmacy & Inventory",
    short_name: "Maya Pharmacy",
    description: "Pharmacy billing, package tabs and inventory for Maya Hospital",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#12314e",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
