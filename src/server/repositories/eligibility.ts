/**
 * Which practitioners can be assigned to a booking, and why not
 * (CLAUDE.md "Hard rules"). Loads the facts and applies the pure rules in
 * src/server/practitioners/eligibility.ts. REPRESENTATIVE and ADMIN only.
 *
 * The visit time is the agreed arrival window, or the preferred date and
 * time slot while no window is set yet. Other visits count as busy while
 * they are PRACTITIONER_ASSIGNED, CONFIRMED or VISIT_IN_PROGRESS.
 */
import "server-only";

import { z } from "zod";

import type { BookingStatus } from "@/generated/prisma/enums";
import {
  dateOnlyToDb,
  dbDateToString,
  istWallClockToUtc,
  TIME_SLOT_MINUTES,
} from "@/lib/utils/time";
import type { Actor } from "@/server/authz/actor";
import { authorizeOr404 } from "@/server/authz/can";
import { db } from "@/server/db";
import type { EligibilityDTO } from "@/server/dto/practitioner";
import { NotFoundError } from "@/server/errors";
import {
  availabilityFor,
  INELIGIBLE_REASONS,
  ineligibleReasons,
} from "@/server/practitioners/eligibility";
import { isExcludedServiceText } from "@/server/services/serviceGuard";

import { loadSettings } from "./settings";

export const BUSY_STATUSES: readonly BookingStatus[] = [
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "VISIT_IN_PROGRESS",
];

function visitWindow(b: {
  arrivalWindowStart: Date | null;
  arrivalWindowEnd: Date | null;
  preferredDate: Date;
  preferredTimeSlot: keyof typeof TIME_SLOT_MINUTES;
}): { start: Date; end: Date } {
  if (b.arrivalWindowStart && b.arrivalWindowEnd) {
    return { start: b.arrivalWindowStart, end: b.arrivalWindowEnd };
  }
  const date = dbDateToString(b.preferredDate);
  const slot = TIME_SLOT_MINUTES[b.preferredTimeSlot];
  return { start: istWallClockToUtc(date, slot.start), end: istWallClockToUtc(date, slot.end) };
}

/**
 * Every practitioner with `eligible` and the reasons they are not. Eligible
 * practitioners come first.
 */
export async function getEligiblePractitioners(
  actor: Actor,
  bookingId: unknown,
  now: Date = new Date(),
): Promise<EligibilityDTO[]> {
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) throw new NotFoundError();
  const booking = await db.booking.findUnique({
    where: { id: id.data },
    select: {
      id: true,
      userId: true,
      assignedPractitioner: { select: { userId: true } },
      requestedServiceId: true,
      finalServiceId: true,
      pinCode: true,
      arrivalWindowStart: true,
      arrivalWindowEnd: true,
      preferredDate: true,
      preferredTimeSlot: true,
      practitionerShareConsentAt: true,
    },
  });
  if (!booking) throw new NotFoundError();
  authorizeOr404(actor, "booking.assign", {
    type: "booking",
    customerUserId: booking.userId,
    assignedPractitionerUserId: booking.assignedPractitioner?.userId ?? null,
  });

  const serviceId = booking.finalServiceId ?? booking.requestedServiceId;
  const service = serviceId
    ? await db.service.findUnique({ where: { id: serviceId }, select: { name: true, slug: true } })
    : null;
  const window = visitWindow(booking);
  const settings = await loadSettings();

  // Busy windows: other visits within a day either side of this one.
  const dayMs = 86_400_000;
  const from = new Date(window.start.getTime() - dayMs);
  const to = new Date(window.end.getTime() + dayMs);
  const [profiles, busy] = await Promise.all([
    db.practitionerProfile.findMany({
      orderBy: { displayName: "asc" },
      take: 1000,
      select: {
        id: true,
        displayName: true,
        status: true,
        identityVerifiedAt: true,
        displayConsentAt: true,
        user: { select: { status: true } },
        serviceApprovals: { where: { revokedAt: null }, select: { serviceId: true } },
        coverage: { select: { pinCode: true } },
        credentials: { select: { isRequired: true, verifiedAt: true, expiresAt: true } },
        availabilityRules: true,
        availabilityExceptions: {
          where: {
            date: {
              gte: dateOnlyToDb(dbDateToString(new Date(window.start.getTime() - dayMs))),
              lte: dateOnlyToDb(dbDateToString(new Date(window.end.getTime() + dayMs))),
            },
          },
        },
      },
    }),
    db.booking.findMany({
      where: {
        id: { not: booking.id },
        assignedPractitionerId: { not: null },
        status: { in: [...BUSY_STATUSES] },
        OR: [
          { arrivalWindowStart: { lt: to }, arrivalWindowEnd: { gt: from } },
          {
            arrivalWindowStart: null,
            preferredDate: {
              gte: dateOnlyToDb(dbDateToString(from)),
              lte: dateOnlyToDb(dbDateToString(to)),
            },
          },
        ],
      },
      select: {
        assignedPractitionerId: true,
        arrivalWindowStart: true,
        arrivalWindowEnd: true,
        preferredDate: true,
        preferredTimeSlot: true,
      },
    }),
  ]);

  const busyBy = new Map<string, { start: Date; end: Date }[]>();
  for (const b of busy) {
    const list = busyBy.get(b.assignedPractitionerId!) ?? [];
    list.push(visitWindow(b));
    busyBy.set(b.assignedPractitionerId!, list);
  }

  const facts = {
    serviceId,
    serviceExcluded: service
      ? isExcludedServiceText(service.name) || isExcludedServiceText(service.slug)
      : false,
    pinCode: booking.pinCode,
    windowStart: window.start,
    windowEnd: window.end,
    practitionerShareConsentAt: booking.practitionerShareConsentAt,
  };

  const out: EligibilityDTO[] = profiles.map((p) => {
    const reasons = ineligibleReasons(
      facts,
      {
        userStatus: p.user.status,
        status: p.status,
        identityVerifiedAt: p.identityVerifiedAt,
        displayConsentAt: p.displayConsentAt,
        approvedServiceIds: p.serviceApprovals.map((a) => a.serviceId),
        pinCodes: p.coverage.map((c) => c.pinCode),
        credentials: p.credentials.map((c) => ({
          isRequired: c.isRequired,
          verifiedAt: c.verifiedAt,
          expiresAt: c.expiresAt ? dbDateToString(c.expiresAt) : null,
        })),
        busyWindows: busyBy.get(p.id) ?? [],
      },
      { travelBufferMinutes: settings.travelBufferMinutes, now },
    );
    return {
      practitionerId: p.id,
      displayName: p.displayName,
      eligible: reasons.length === 0,
      reasons: reasons.map((code) => ({ code, message: INELIGIBLE_REASONS[code] })),
      availability: availabilityFor(
        window,
        p.availabilityRules.map((r) => ({
          weekday: r.weekday,
          startMinute: r.startMinute,
          endMinute: r.endMinute,
          validFrom: r.validFrom ? dbDateToString(r.validFrom) : null,
          validUntil: r.validUntil ? dbDateToString(r.validUntil) : null,
        })),
        p.availabilityExceptions.map((x) => ({
          date: dbDateToString(x.date),
          kind: x.kind,
          startMinute: x.startMinute,
          endMinute: x.endMinute,
        })),
      ),
    };
  });
  return out.sort((a, b) => Number(b.eligible) - Number(a.eligible));
}
