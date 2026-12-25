import type { NextConfig } from "next";
import { BASE_PATH } from "./lib/utils/app-url";

const nextConfig: NextConfig = {
  basePath: BASE_PATH,
  // Read from node_modules at run time instead of being bundled: the connector draws PDF pages on the
  // server with this native drawing module, which can't be bundled.
  serverExternalPackages: ["@napi-rs/canvas"],
  // The connector opens the PDF reader from its own file at run time (lib/mcp/pdf-pages.ts), and the reader loads its
  // worker, fonts and character maps by path, which the build can't see, so they are listed for the routes that
  // draw or open PDFs.
  outputFileTracingIncludes: Object.fromEntries(
    ["/api/mcp", "/api/mcp-upload/[token]/complete", "/api/content-board/attachments/[attachmentId]/pages", "/api/talent/read-resume"].map((route) => [
      route,
      [
        "./node_modules/pdfjs-dist/legacy/build/pdf.mjs",
        "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
        "./node_modules/pdfjs-dist/standard_fonts/**",
        "./node_modules/pdfjs-dist/cmaps/**",
      ],
    ]),
  ),
  turbopack: {
    root: __dirname,
  },
  experimental: {
    // Keep pages the browser has already loaded for 30 seconds, so going back and forth between
    // them is instant. Saving anything (server actions) refreshes them straight away.
    staleTimes: {
      dynamic: 30,
    },
    // Talent Bank's spreadsheet import sends the file to a server action; so does Newsletter's contact upload.
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  // These pages were folded into the Dashboard (the full tool catalog and the admin overview) or
  // removed. Old links and bookmarks land on the Dashboard instead of a 404.
  async redirects() {
    const folded = ["/tools", "/admin", "/admin/settings", "/admin/tools"].map((source) => ({
      source,
      destination: "/dashboard",
      permanent: false,
    }));
    // The application form's address used to end in a key (/apply/FDdx…). Links already shared, like
    // the ones on the careers page, go to the plain address.
    return [...folded, { source: "/apply/:key", destination: "/apply", permanent: false }];
  },
  // The public event form is one plain page (public/intake.html), so it loads fast on a phone and
  // works the same at /teams/intake and at buildablelabs.com/intake (the website rewrites there).
  async rewrites() {
    return [
      { source: "/intake", destination: "/intake.html" },
      { source: "/intake/", destination: "/intake.html" },
    ];
  },
  async headers() {
    const intakeHeaders = [
      { key: "X-Robots-Tag", value: "noindex" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ];
    // Logos and brand pictures: the browser shows its own copy at once and checks for a newer one in the
    // background, instead of asking about each of ~40 files on every visit.
    const pictures = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }];
    return [
      ...["/intake", "/intake/", "/intake.html"].map((source) => ({ source, headers: intakeHeaders })),
      ...["/app-icons/:file*", "/brand/:file*"].map((source) => ({ source, headers: pictures })),
    ];
  },
};

export default nextConfig;
