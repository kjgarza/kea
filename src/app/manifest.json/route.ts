import { APP_DESCRIPTION, APP_NAME, APP_SHORT_NAME } from "@/config/app";

// A route instead of `app/manifest.ts` keeps the URL at /manifest.json, which
// installed apps already point to. Written to out/manifest.json at build time.
export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      name: APP_NAME,
      short_name: APP_SHORT_NAME,
      description: APP_DESCRIPTION,
      start_url: "./",
      display: "standalone",
      background_color: "#1d3026",
      theme_color: "#1d3026",
      icons: [
        { src: "./icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "./icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
