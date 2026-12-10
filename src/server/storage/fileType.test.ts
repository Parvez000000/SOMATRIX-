import { describe, expect, it } from "vitest";

import { checkUpload, detectFileKind, MAX_UPLOAD_BYTES } from "./fileType";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...Buffer.from(p)] : p)));

const PDF = bytes("%PDF-1.7\n%âã\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const PNG = bytes(
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13],
  "IHDR",
  [0, 0, 0, 1],
);
const JPG = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10], "JFIF", [0]);
const HTML = bytes("<!doctype html><script>alert(1)</script>");
const SVG = bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const EXE = bytes("MZ\u0090\u0000\u0003");
const GIF = bytes("GIF89a");

describe("upload checks by file content", () => {
  it("detects PDF, PNG and JPG by magic bytes", () => {
    expect(detectFileKind(PDF)).toBe("pdf");
    expect(detectFileKind(PNG)).toBe("png");
    expect(detectFileKind(JPG)).toBe("jpg");
    expect(detectFileKind(HTML)).toBeNull();
    expect(detectFileKind(GIF)).toBeNull();
  });

  it("accepts real files", () => {
    expect(
      checkUpload({ bytes: PDF, name: "Degree.PDF", claimedType: "application/pdf" }, ["pdf"]),
    ).toEqual({
      ok: true,
      kind: "pdf",
      contentType: "application/pdf",
    });
    expect(
      checkUpload({ bytes: JPG, name: "photo.jpeg", claimedType: "image/jpeg" }, ["jpg", "png"]).ok,
    ).toBe(true);
  });

  it.each([
    ["HTML named .pdf", HTML, "certificate.pdf", "application/pdf"],
    ["SVG named .png", SVG, "photo.png", "image/png"],
    ["Windows program named .jpg", EXE, "photo.jpg", "image/jpeg"],
    ["GIF named .png", GIF, "photo.png", "image/png"],
    ["PNG claimed as PDF", PNG, "doc.pdf", "application/pdf"],
    ["PDF named .png", PDF, "photo.png", "image/png"],
    ["PDF with a double extension", PDF, "doc.pdf.exe", "application/pdf"],
    [
      "PNG header without IHDR",
      bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "<html>"),
      "a.png",
      "image/png",
    ],
  ])("rejects a disguised file: %s", (_label, content, name, claimedType) => {
    expect(checkUpload({ bytes: content, name, claimedType }, ["pdf", "jpg", "png"]).ok).toBe(
      false,
    );
  });

  it("rejects a PDF where only images are allowed (photos)", () => {
    expect(checkUpload({ bytes: PDF, name: "me.pdf" }, ["jpg", "png"]).ok).toBe(false);
  });

  it("rejects empty and oversized files", () => {
    expect(checkUpload({ bytes: new Uint8Array() }, ["pdf"]).ok).toBe(false);
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(PDF);
    expect(checkUpload({ bytes: big, name: "big.pdf" }, ["pdf"])).toEqual({
      ok: false,
      message: "The file is larger than 5 MB.",
    });
  });
});
