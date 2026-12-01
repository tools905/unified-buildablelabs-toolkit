"use client";

import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { History, Search, X } from "lucide-react";
import { BASE_PATH } from "@/lib/utils/app-url";
import { PLATFORM_META } from "@/components/content-board/types";
import type { OlderPost } from "@/lib/services/content-idea-service";

// The Board's Posted column keeps the last 15 days. Everything older is still here: listed by month,
// searchable, and each opens on the calendar where it went out.
export function OlderPostsLink({ posts }: { posts: OlderPost[] }) {
  const [open, setOpen] = useState(false);
  if (!posts.length) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border py-2 text-xs text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
      >
        <History className="h-3.5 w-3.5" />
        See {posts.length} older {posts.length === 1 ? "post" : "posts"}
      </button>
      {open ? <OlderPostsDialog posts={posts} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function OlderPostsDialog({ posts, onClose }: { posts: OlderPost[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const months = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const groups = new Map<string, OlderPost[]>();
    for (const post of posts) {
      if (needle && !post.title.toLowerCase().includes(needle)) continue;
      const key = post.posted_at.slice(0, 7);
      groups.set(key, [...(groups.get(key) ?? []), post]);
    }
    return [...groups.entries()];
  }, [posts, query]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="older-posts-title"
        className="popover-shadow flex max-h-[85vh] w-full flex-col rounded-t-lg border border-border bg-card sm:max-w-lg sm:rounded-lg"
      >
        <div className="flex items-start justify-between gap-3 p-5 pb-3">
          <div>
            <h2 id="older-posts-title" className="text-base font-semibold">
              Older posts
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Posted more than 15 days ago. Still on the calendar and in every export.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 grid h-8 w-8 place-items-center hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
        <label className="mx-5 flex items-center gap-2 rounded-md border border-border bg-background px-3">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search older posts…"
            className="h-9 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
        </label>
        <div className="mt-3 overflow-y-auto px-5 pb-5">
          {months.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No posts match.</p> : null}
          {months.map(([month, items]) => (
            <section key={month} className="mb-4">
              <h3 className="sticky top-0 bg-card py-1 font-mono text-[11px] uppercase tracking-[0.14em] text-primary-hover">
                {format(parseISO(`${month}-01`), "MMMM yyyy")} · {items.length}
              </h3>
              <ul className="divide-y divide-border">
                {items.map((post) => {
                  const platforms = post.platforms?.length ? post.platforms : post.platform ? [post.platform] : [];
                  return (
                    <li key={post.id}>
                      <a
                        href={`${BASE_PATH}/tools/content-board/calendar?month=${month}&idea=${post.id}`}
                        className="flex items-center gap-3 py-2.5 hover:bg-muted/40"
                      >
                        <span className="w-12 shrink-0 text-xs tabular-nums text-muted-foreground">{format(parseISO(post.posted_at), "d MMM")}</span>
                        <span className="min-w-0 flex-1 truncate text-sm">{post.title}</span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">{platforms.map((platform) => PLATFORM_META[platform]?.label ?? platform).join(" · ")}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
