import { describe, expect, it } from "vitest";

import { API_BODY_LIMIT, FORM_BODY_LIMIT, methodDecision, UPLOAD_BODY_LIMIT } from "./requestRules";

const base = { contentType: null, contentLength: null, isServerAction: false };

describe("methodDecision", () => {
  it("allows only each API route's own methods (405 otherwise, with Allow)", () => {
    expect(
      methodDecision({
        ...base,
        pathname: "/api/coverage-check",
        method: "POST",
        contentLength: "20",
      }),
    ).toEqual({ kind: "allow" });
    expect(methodDecision({ ...base, pathname: "/api/coverage-check", method: "GET" })).toEqual({
      kind: "methodNotAllowed",
      allow: ["POST"],
    });
    expect(methodDecision({ ...base, pathname: "/api/cron/retention", method: "GET" }).kind).toBe(
      "methodNotAllowed",
    );
    expect(methodDecision({ ...base, pathname: "/api/files/photo/abc", method: "HEAD" }).kind).toBe(
      "allow",
    );
    expect(
      methodDecision({ ...base, pathname: "/api/files/photo/abc", method: "DELETE" }).kind,
    ).toBe("methodNotAllowed");
    for (const method of ["OPTIONS", "PUT", "PATCH", "DELETE", "TRACE"]) {
      expect(methodDecision({ ...base, pathname: "/api/coverage-check", method }).kind).toBe(
        "methodNotAllowed",
      );
    }
  });

  it("pages take GET/HEAD, and POST only as a server action or form post", () => {
    expect(methodDecision({ ...base, pathname: "/book", method: "GET" }).kind).toBe("allow");
    expect(
      methodDecision({ ...base, pathname: "/book", method: "POST", isServerAction: true }).kind,
    ).toBe("allow");
    expect(
      methodDecision({
        ...base,
        pathname: "/book",
        method: "POST",
        contentType: "multipart/form-data; boundary=x",
      }).kind,
    ).toBe("allow");
    expect(
      methodDecision({
        ...base,
        pathname: "/book",
        method: "POST",
        contentType: "application/json",
      }).kind,
    ).toBe("methodNotAllowed");
    for (const method of ["OPTIONS", "PUT", "DELETE"]) {
      expect(methodDecision({ ...base, pathname: "/", method }).kind).toBe("methodNotAllowed");
    }
  });

  it("refuses bodies over the limit for the path", () => {
    const post = (pathname: string, len: number) =>
      methodDecision({
        ...base,
        pathname,
        method: "POST",
        isServerAction: true,
        contentLength: String(len),
      }).kind;
    expect(post("/api/coverage-check", API_BODY_LIMIT + 1)).toBe("tooLarge");
    expect(post("/contact", FORM_BODY_LIMIT)).toBe("allow");
    expect(post("/contact", FORM_BODY_LIMIT + 1)).toBe("tooLarge");
    expect(post("/admin/practitioners/x", UPLOAD_BODY_LIMIT)).toBe("allow");
    expect(post("/admin/practitioners/x", UPLOAD_BODY_LIMIT + 1)).toBe("tooLarge");
    expect(post("/contact", -1)).toBe("tooLarge");
  });
});
