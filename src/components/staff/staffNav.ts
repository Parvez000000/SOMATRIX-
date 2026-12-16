import type { Role } from "@/generated/prisma/enums";

/**
 * The staff navigation, in groups. The server still checks the role on every
 * page and action: this list only decides which links are shown.
 */
export interface StaffNavLink {
  href: string;
  label: string;
}

export interface StaffNavGroup {
  heading: string;
  /** Roles that see this group. Every page in it checks the role again. */
  roles: readonly Role[];
  links: readonly StaffNavLink[];
}

const OPS = ["REPRESENTATIVE", "ADMIN"] as const;
const ADMIN = ["ADMIN"] as const;

const STAFF_NAV: readonly StaffNavGroup[] = [
  {
    heading: "Overview",
    roles: ADMIN,
    links: [{ href: "/admin", label: "Admin overview" }],
  },
  {
    heading: "Bookings",
    roles: OPS,
    links: [
      { href: "/ops", label: "Request queue" },
      { href: "/ops/changes", label: "Change requests" },
      { href: "/ops/issues", label: "Issues and credentials" },
    ],
  },
  {
    heading: "Practitioners",
    roles: OPS,
    links: [{ href: "/ops/practitioners", label: "Availability" }],
  },
  {
    heading: "Practitioners",
    roles: ADMIN,
    links: [{ href: "/admin/practitioners", label: "Verification and approvals" }],
  },
  {
    heading: "Services and coverage",
    roles: ADMIN,
    links: [
      { href: "/admin/services", label: "Services and fee guidance" },
      { href: "/admin/concerns", label: "Concerns" },
      { href: "/admin/coverage", label: "Coverage areas" },
    ],
  },
  {
    heading: "Money",
    roles: ADMIN,
    links: [
      { href: "/admin/charges", label: "Pending charges" },
      { href: "/admin/reconciliation", label: "Visits and collections" },
    ],
  },
  {
    heading: "Customers",
    roles: ADMIN,
    links: [
      { href: "/admin/messages", label: "Contact messages" },
      { href: "/admin/feedback", label: "Feedback" },
      { href: "/admin/data-requests", label: "Data requests" },
    ],
  },
  {
    heading: "Team and settings",
    roles: ADMIN,
    links: [
      { href: "/admin/users", label: "Staff accounts" },
      { href: "/admin/settings", label: "Settings" },
      { href: "/admin/audit", label: "Audit log" },
    ],
  },
];

/** The groups a role sees, with groups of the same heading merged (in order). */
export function staffNavFor(role: Role): StaffNavGroup[] {
  const out: StaffNavGroup[] = [];
  for (const g of STAFF_NAV) {
    if (!g.roles.includes(role)) continue;
    const same = out.find((o) => o.heading === g.heading);
    if (same) same.links = [...same.links, ...g.links];
    else out.push({ ...g, links: [...g.links] });
  }
  return out;
}

/**
 * The link for a path: the longest href that is the path or a parent of it,
 * so /ops/requests/123 belongs to the request queue (/ops).
 */
export function activeStaffLink(
  groups: readonly StaffNavGroup[],
  pathname: string,
): { group: StaffNavGroup; link: StaffNavLink } | null {
  let best: { group: StaffNavGroup; link: StaffNavLink } | null = null;
  for (const group of groups) {
    for (const link of group.links) {
      const match = pathname === link.href || pathname.startsWith(`${link.href}/`);
      if (match && (!best || link.href.length > best.link.href.length)) best = { group, link };
    }
  }
  return best;
}
