/**
 * The admin overview counts (/admin): ADMIN only, and each count uses the
 * same filter as the page it links to. Test data only.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { GUEST } from "@/server/authz/actor";
import { ForbiddenError } from "@/server/errors";
import { getAdminOverview } from "@/server/repositories/overview";
import { createBookingRequest } from "@/server/services/bookingService";

import {
  bookingInput,
  dateInDays,
  dbAvailable,
  makeCoverage,
  makeService,
  makeUser,
  owner,
  resetDb,
} from "./helpers";

describe.runIf(dbAvailable)("admin overview counts", () => {
  beforeEach(resetDb);

  it("refuses anyone but an ADMIN", async () => {
    const { actor: rep } = await makeUser("REPRESENTATIVE");
    const { actor: practitioner } = await makeUser("PRACTITIONER");
    const { actor: customer } = await makeUser("CUSTOMER");
    for (const actor of [rep, practitioner, customer, GUEST]) {
      await expect(getAdminOverview(actor)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("counts new and open requests, and leaves out completed and cancelled ones", async () => {
    const { actor: admin } = await makeUser("ADMIN");
    await makeCoverage("110001");
    const service = await makeService("physiotherapy-home-visit");
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const { bookingId } = await createBookingRequest(
        GUEST,
        bookingInput({
          serviceId: service.id,
          preferredDate: dateInDays(3 + i),
          contactMobile: `98765 4321${i}`,
        }),
      );
      ids.push(bookingId);
    }
    await owner.booking.update({
      where: { id: ids[1]! },
      data: { status: "AWAITING_CUSTOMER_CALL" },
    });
    await owner.booking.update({ where: { id: ids[2]! }, data: { status: "COMPLETED" } });
    await owner.booking.update({ where: { id: ids[3]! }, data: { status: "CANCELLED" } });
    await owner.contactMessage.create({
      data: { name: "Test Person", email: "test@example.test", messageEnc: "x" },
    });
    await owner.contactMessage.create({
      data: { name: "Test Person", email: "test@example.test", messageEnc: "x", status: "HANDLED" },
    });

    const o = await getAdminOverview(admin);
    expect(o.newRequests).toBe(1);
    expect(o.openRequests).toBe(2);
    expect(o.newMessages).toBe(1);
    expect(o.openChangeRequests).toBe(0);
    expect(o.pendingCharges).toBe(0);
    expect(o.openDataRequests).toBe(0);
  });
});
