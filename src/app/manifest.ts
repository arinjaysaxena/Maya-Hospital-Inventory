import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Maya Pharmacy & Inventory",
    short_name: "Maya Pharmacy",
    description: "Pharmacy billing, package tabs and inventory for Maya Hospital",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#245BFF",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
