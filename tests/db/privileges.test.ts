import { describe, expect, it } from "vitest";

import { db } from "@/server/db";
import { checkDatabasePrivileges } from "@/server/repositories/dbPrivileges";

import { dbAvailable, owner, ownerQuery, resetDb } from "./helpers";

describe.runIf(dbAvailable)("least-privilege app role", () => {
  it("connects as somatrix_app, which passes the start-up check", async () => {
    const rows = await db.$queryRaw<{ current_user: string }[]>`SELECT current_user`;
    expect(rows[0]?.current_user).toBe("somatrix_app");
    const report = await checkDatabasePrivileges({ requireSsl: false });
    expect(report.problems).toEqual([]);
  });

  it("fails the start-up check when TLS is required and the connection has none", async () => {
    const report = await checkDatabasePrivileges({ requireSsl: true });
    expect(report.problems).toEqual(["the database connection is not using TLS"]);
  });

  it("cannot create, alter or drop tables", async () => {
    await expect(db.$executeRaw`CREATE TABLE should_fail (id int)`).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.$executeRaw`DROP TABLE "Booking"`).rejects.toThrow(
      /must be owner|permission denied/,
    );
    await expect(db.$executeRaw`ALTER TABLE "Booking" ADD COLUMN x int`).rejects.toThrow(
      /must be owner|permission denied/,
    );
    await expect(db.$executeRaw`TRUNCATE "Booking"`).rejects.toThrow(/permission denied/);
  });

  it("cannot read migration history", async () => {
    await expect(db.$queryRaw`SELECT * FROM "_prisma_migrations"`).rejects.toThrow(
      /permission denied/,
    );
  });

  it("can append to the audit log but never change or delete it", async () => {
    await resetDb();
    const row = await db.auditLog.create({
      data: { actorRole: "SYSTEM", action: "test.event", targetType: "Test" },
    });
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { action: "x" } }),
    ).rejects.toThrow();
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
    // Even the table owner is stopped by the append-only trigger.
    await expect(owner.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    expect(await ownerQuery(`SELECT 1 FROM "AuditLog" WHERE id = $1`, [row.id])).toHaveLength(1);
  });

  it("the migration role owns the tables, so the app must never use it", async () => {
    // The owner client is not a superuser either, but it owns the tables.
    const rows = await owner.$queryRaw<{ owned: number }[]>`
      SELECT count(*)::int AS owned FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user`;
    expect(rows[0]!.owned).toBeGreaterThan(0);
  });
});
