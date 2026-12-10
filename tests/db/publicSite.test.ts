import { beforeEach, describe, expect, it } from "vitest";

import { GUEST } from "@/server/authz/actor";
import { ValidationError } from "@/server/errors";
import { createContactMessage } from "@/server/repositories/contact";
import { getPublicChargeRules } from "@/server/repositories/settings";

import { dbAvailable, owner, ownerQuery, resetDb } from "./helpers";

describe.runIf(dbAvailable)("public site repositories", () => {
  beforeEach(resetDb);

  it("saves a contact message with the message encrypted", async () => {
    await createContactMessage(GUEST, {
      name: "Asha",
      mobile: "98765 43210",
      email: "",
      message: "Knee pain after surgery, do you visit Dwarka?",
    });
    const rows = await ownerQuery<{
      name: string;
      mobileE164: string;
      email: string | null;
      messageEnc: string;
    }>(`SELECT name, "mobileE164", email, "messageEnc" FROM "ContactMessage"`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.mobileE164).toBe("+919876543210");
    expect(rows[0]!.email).toBeNull();
    expect(rows[0]!.messageEnc).not.toContain("Knee");
  });

  it("needs a mobile number or an email, and rejects unknown fields", async () => {
    await expect(createContactMessage(GUEST, { name: "A", message: "Hello" })).rejects.toThrow(
      ValidationError,
    );
    await expect(
      createContactMessage(GUEST, {
        name: "A",
        email: "a@example.com",
        message: "Hi",
        status: "HANDLED",
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      createContactMessage(GUEST, { name: "A", mobile: "12345", message: "Hi" }),
    ).rejects.toThrow(ValidationError);
    expect(await owner.contactMessage.count()).toBe(0);
  });

  it("shows the charge rules from settings, falling back to the defaults", async () => {
    expect(await getPublicChargeRules(GUEST)).toEqual({
      cancellationChargePaise: 10000,
      rescheduleChargePaise: 5000,
      chargeFromStatus: "CONFIRMED",
    });
    await owner.setting.create({ data: { key: "cancellationChargePaise", value: 15000 } });
    expect((await getPublicChargeRules(GUEST)).cancellationChargePaise).toBe(15000);
  });
});
