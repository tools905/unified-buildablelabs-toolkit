"use client";

import { AdminOnly } from "@/components/dashboard/admin-only";
import type React from "react";
import { HoverLink } from "@/components/dashboard/hover-link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bot,
  BookOpen,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  FileBarChart,
  KanbanSquare,
  LayoutDashboard,
  MessageCircle,
  Newspaper,
  QrCode,
  Radar,
  Plug,
  Settings,
  Share2,
  UserSearch,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  adminOnly?: boolean;
};

// The Dashboard is the one place for every tool (it replaced the separate Tools catalog) and,
// for admins, the workspace overview that used to be Admin Reports.
const baseLinks: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, exact: true },
  // Settings → Downloads (the only section so far).
  { href: "/settings/downloads", label: "Settings", icon: Settings },
];

// Only admins see these, and each page also turns non-admins away on the server.
const adminLinks: NavItem[] = [
  { href: "/connected-apps", label: "Connected apps", icon: Plug, exact: true },
  { href: "/team", label: "Team", icon: Users, exact: true },
  { href: "/team/logs", label: "Workspace Logs", icon: Activity },
  { href: "/tools/talent-bank", label: "Talent Bank", icon: UserSearch },
  { href: "/tools/event-intake", label: "Event Intake", icon: QrCode },
];

const toolNav: Array<{
  // The pages this section belongs to.
  match: string[];
  title: string;
  items: NavItem[];
}> = [
  {
    match: ["/tools/peer-review"],
    title: "Peer Review",
    items: [
      { href: "/tools/peer-review", label: "Overview", icon: ClipboardCheck, exact: true },
      { href: "/tools/peer-review/admin", label: "Admin", icon: Settings, adminOnly: true },
      { href: "/tools/peer-review/member", label: "My Reviews", icon: ClipboardCheck },
      { href: "/tools/peer-review/reports", label: "Reports", icon: FileBarChart, adminOnly: true },
    ],
  },
  {
    match: ["/tools/linkedin-assessor"],
    title: "LinkedIn Assessor",
    items: [
      { href: "/tools/linkedin-assessor", label: "Overview", icon: Share2, exact: true },
      { href: "/tools/linkedin-assessor/admin", label: "Dashboard", icon: LayoutDashboard, adminOnly: true, exact: true },
      { href: "/tools/linkedin-assessor/admin/posts", label: "Posts", icon: Newspaper, adminOnly: true },
      { href: "/tools/linkedin-assessor/admin/settings", label: "Settings", icon: Settings, adminOnly: true },
    ],
  },
  {
    match: ["/tools/hr-bot"],
    title: "HR Bot",
    items: [
      { href: "/tools/hr-bot", label: "Overview", icon: Bot, exact: true },
      { href: "/tools/hr-bot/chat", label: "Chat", icon: MessageCircle },
      { href: "/tools/hr-bot/admin", label: "Admin", icon: Settings, adminOnly: true },
    ],
  },
  {
    match: ["/tools/tickets"],
    title: "Tickets",
    items: [
      { href: "/tools/tickets", label: "Board", icon: KanbanSquare, exact: true },
      { href: "/tools/tickets/reviews", label: "Reviews", icon: ClipboardCheck },
      { href: "/tools/tickets/admin", label: "Admin", icon: Settings, adminOnly: true },
    ],
  },
  {
    match: ["/tools/resources"],
    title: "Upskill",
    items: [
      { href: "/tools/resources", label: "Browse", icon: BookOpen, exact: true },
      { href: "/tools/resources/admin", label: "Admin", icon: Settings, adminOnly: true },
    ],
  },
  {
    match: ["/tools/meetings"],
    title: "Meetings",
    items: [{ href: "/tools/meetings", label: "Recaps", icon: CalendarClock, exact: true }],
  },
  {
    match: ["/tools/talent-bank"],
    title: "Talent Bank",
    items: [
      { href: "/tools/talent-bank", label: "Candidates", icon: UserSearch, exact: true, adminOnly: true },
      { href: "/tools/talent-bank/sources", label: "Sources", icon: Radar, adminOnly: true },
    ],
  },
  {
    match: ["/tools/event-intake"],
    title: "Event Intake",
    items: [{ href: "/tools/event-intake", label: "Entries", icon: QrCode, exact: true, adminOnly: true }],
  },
  {
    // Newsletter is part of Content Board: it sits right below Calendar, and its pages show this
    // same section.
    match: ["/tools/content-board", "/tools/newsletter"],
    title: "Content Board",
    items: [
      { href: "/tools/content-board", label: "Board", icon: KanbanSquare, exact: true },
      { href: "/tools/content-board/calendar", label: "Calendar", icon: CalendarDays, exact: true },
      { href: "/tools/newsletter", label: "Newsletter", icon: Newspaper },
    ],
  },
];

function isActive(pathname: string, item: NavItem) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

// Badge above restricted pages, including nested editors with no separate sidebar link.
// Connected apps, Talent Bank and Event Intake already identify themselves in their headers.
export function AdminPageNotice() {
  const path = usePathname();
  const restricted = adminLinks.some(item => isActive(path, item)) ||
    toolNav.some(section => section.items.some(item => item.adminOnly && isActive(path, item))) ||
    path.startsWith("/tools/linkedin-assessor/admin/") || path.startsWith("/tools/newsletter/send/");
  if (!restricted || path === "/connected-apps" || path.startsWith("/tools/talent-bank") || path === "/tools/event-intake") return null;
  return <AdminOnly className="mb-3" />;
}

function NavLink({ item, pathname, collapsed }: { item: NavItem; pathname: string; collapsed: boolean }) {
  const Icon = item.icon;
  const active = isActive(pathname, item);
  const restricted = item.adminOnly || adminLinks.includes(item);
  const label = restricted ? item.label + " · Admins only" : item.label;

  return (
    <HoverLink
      href={item.href}
      aria-current={active ? "page" : undefined}
      // Collapsed to icons: the name shows on hover and is read out by screen readers.
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={cn(
        "relative flex min-h-10 items-center gap-2 rounded-md py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        collapsed ? "justify-center px-0" : "px-3",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {collapsed ? null : <span>{item.label}</span>}
      {restricted && (
        <AdminOnly compact={collapsed} className={cn(
          collapsed ? "absolute right-0.5 top-0.5" : "ml-auto",
          active && "border-white/30 bg-transparent text-white",
        )} />
      )}
    </HoverLink>
  );
}

export function SidebarNav({ admin, collapsed = false }: { admin: boolean; collapsed?: boolean }) {
  const pathname = usePathname();
  const globalLinks = admin ? [...baseLinks, ...adminLinks] : baseLinks;
  const activeTool = toolNav.find((tool) => tool.match.some((prefix) => pathname.startsWith(prefix)));
  const activeToolItems =
    activeTool?.items.filter((item) => admin || !item.adminOnly) ?? [];

  return (
    <nav className="space-y-5">
      <div>
        {collapsed ? null : (
          <div className="mb-2 px-3 text-xs font-semibold uppercase text-muted-foreground">Workspace</div>
        )}
        <div className="grid gap-1">
          {globalLinks.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} />
          ))}
        </div>
      </div>
      {activeTool && activeToolItems.length > 0 ? (
        <div>
          {collapsed ? (
            <div className="mx-2 mb-2 border-t border-border" aria-hidden="true" />
          ) : (
            <div className="mb-2 px-3 text-xs font-semibold uppercase text-muted-foreground">{activeTool.title}</div>
          )}
          <div className="grid gap-1">
            {activeToolItems.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} />
            ))}
          </div>
        </div>
      ) : null}
    </nav>
  );
}
