"use client";

import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

export const CLIENT_LISTS_ID = "client-lists";

// Opens the Client lists section further down the Newsletter page, which is closed by default.
export function ImportListButton() {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        const section = document.getElementById(CLIENT_LISTS_ID) as HTMLDetailsElement | null;
        if (!section) return;
        section.open = true;
        section.scrollIntoView({ block: "start" });
        section.querySelector("summary")?.focus();
      }}
    >
      <Upload className="h-4 w-4" />
      Import client list
    </Button>
  );
}
