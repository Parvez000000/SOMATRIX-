import { describe, expect, it } from "vitest";

import { formToObject } from "./formData";

describe("formToObject", () => {
  it("keeps expected fields and drops React's internal fields", () => {
    const f = new FormData();
    f.set("email", "a@b.in");
    f.set("$ACTION_ID_abc", "");
    expect(formToObject(f, ["email", "password"])).toEqual({ email: "a@b.in" });
  });

  it("rejects smuggled fields such as role (mass assignment)", () => {
    const f = new FormData();
    f.set("email", "a@b.in");
    f.set("role", "ADMIN");
    expect(() => formToObject(f, ["email"])).toThrow("Some details need fixing.");
  });

  it("rejects repeated fields and files", () => {
    const f = new FormData();
    f.append("email", "a@b.in");
    f.append("email", "c@d.in");
    expect(() => formToObject(f, ["email"])).toThrow();
    const g = new FormData();
    g.set("email", new Blob(["x"]));
    expect(() => formToObject(g, ["email"])).toThrow();
  });
});
