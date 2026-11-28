"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/utils/safe-action";

// Last resort when even the page frame fails to draw: records the error and offers a refresh.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    reportClientError("global", error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#0b0d12", color: "#e7e9ee", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ maxWidth: 360, padding: 24, textAlign: "center" }}>
          <h2 style={{ fontSize: 16, margin: "0 0 8px" }}>Something went wrong</h2>
          <p style={{ fontSize: 14, opacity: 0.75, margin: "0 0 16px" }}>It&apos;s been reported so it can be fixed. Refresh to carry on.</p>
          <button type="button" onClick={() => window.location.reload()} style={{ padding: "8px 16px", borderRadius: 6, border: 0, background: "#3b4bdb", color: "white", cursor: "pointer" }}>
            Refresh
          </button>
        </div>
      </body>
    </html>
  );
}
