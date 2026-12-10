/**
 * Creates the FIRST ADMIN account. There is no public admin registration and
 * no default credentials: run this once in a terminal and type the details.
 *
 *   npm run create-admin
 *
 * Refuses to run when an ADMIN already exists (further staff are invited by
 * an ADMIN from the app), or when input is not an interactive terminal (so a
 * password is never piped through shell history or logs). Uses the app's
 * DATABASE_URL and PASSWORD_PEPPER from the environment (.env.local locally).
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

import { z } from "zod";

import { hashPassword, PASSWORD_MIN_LENGTH } from "@/lib/security/password";
import { checkPassword, PASSWORD_PROBLEM_MESSAGES } from "@/lib/security/passwordPolicy";

// Next.js sets NODE_ENV for the app; a plain terminal script may not have it.
// (Set NODE_ENV=production yourself when APP_ENV is production.)
(process.env as Record<string, string | undefined>).NODE_ENV ??= "development";

async function ask(question: string, hidden = false): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: stdin, output, terminal: true });
  const pending = rl.question(question);
  muted = hidden;
  const answer = await pending;
  rl.close();
  if (hidden) stdout.write("\n");
  return answer;
}

const emailSchema = z
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
const nameSchema = z.string().trim().min(2).max(80);

async function main() {
  const { env } = await import("@/lib/env");
  const { db } = await import("@/server/db");
  try {
    await createFirstAdmin(env.PASSWORD_PEPPER, db);
  } finally {
    await db.$disconnect();
  }
}

type Db = (typeof import("@/server/db"))["db"];

async function createFirstAdmin(pepper: string, db: Db) {
  if (!stdin.isTTY) {
    console.error("Run this in an interactive terminal.");
    process.exit(1);
  }
  if ((await db.user.count({ where: { role: "ADMIN" } })) > 0) {
    console.error("An ADMIN already exists. Invite further staff from the admin panel.");
    process.exit(1);
  }

  const email = emailSchema.safeParse((await ask("Admin email: ")).trim());
  if (!email.success) throw new Error("That is not a valid email address.");
  const name = nameSchema.safeParse(await ask("Full name: "));
  if (!name.success) throw new Error("Name must be 2 to 80 characters.");
  if (await db.user.findUnique({ where: { email: email.data } })) {
    throw new Error("An account with that email already exists.");
  }

  const password = await ask(`Password (${PASSWORD_MIN_LENGTH}+ characters, hidden): `, true);
  const problem = checkPassword(password, { email: email.data, name: name.data });
  if (problem) throw new Error(PASSWORD_PROBLEM_MESSAGES[problem]);
  if ((await ask("Repeat password: ", true)) !== password) {
    throw new Error("The passwords did not match.");
  }

  const passwordHash = await hashPassword(password, pepper);
  await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: email.data,
        name: name.data,
        role: "ADMIN",
        status: "ACTIVE",
        passwordHash,
        emailVerifiedAt: new Date(),
        passwordChangedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        actorRole: "SYSTEM",
        action: "admin.bootstrap",
        targetType: "User",
        targetId: user.id,
      },
    });
  });
  console.log(
    "First ADMIN created. Sign in at /login: you will be asked to set up two-step verification first.",
  );
}

main().catch((error: unknown) => {
  // Never print the password or the database URL.
  console.error(error instanceof Error ? error.message : "Could not create the admin.");
  process.exitCode = 1;
});
