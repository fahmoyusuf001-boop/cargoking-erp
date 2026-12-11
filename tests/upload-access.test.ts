import { describe, expect, it } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { canUploadSlot, confirmedUpload, slotMeta, uploadMime } from "../src/lib/slots";

describe("proof of payment uploads", () => {
  it("treats the D.O proof slot as a delivery document, not a general document", () => {
    expect(slotMeta("do:pop")).toMatchObject({ module: "DELIVERY", financial: true, label: "Proof of payment" });
    expect(slotMeta("do:pop:extra-1").module).toBe("DELIVERY");
  });

  it("lets the delivery team and accounts attach proof, and refuses everyone else", () => {
    expect(canUploadSlot(makePrincipal(["DELIVERY"]), "do:pop")).toBe(true);
    expect(canUploadSlot(makePrincipal(["ACCOUNTANT"]), "do:pop")).toBe(true);
    expect(canUploadSlot(makePrincipal(["OWNER"]), "do:pop")).toBe(true);
    expect(canUploadSlot(makePrincipal(["SUPER_ADMIN"]), "do:pop")).toBe(true);
    expect(canUploadSlot(makePrincipal(["UPDATES"], { updatesEditor: true }), "do:pop")).toBe(false);
    expect(canUploadSlot(makePrincipal(["READ_ONLY"]), "do:pop")).toBe(false);
    expect(canUploadSlot(makePrincipal(["EMPTY"]), "do:pop")).toBe(false);
  });

  it("keeps the other upload slots on the team that owns them", () => {
    expect(canUploadSlot(makePrincipal(["DELIVERY"]), "doinvoice:shipping")).toBe(true);
    expect(canUploadSlot(makePrincipal(["DELIVERY"]), "doguarantee")).toBe(true);
    expect(canUploadSlot(makePrincipal(["EMPTY"]), "returneir:box")).toBe(true);
    expect(canUploadSlot(makePrincipal(["ACCOUNTANT"]), "invoice:portCfs")).toBe(true);
    expect(canUploadSlot(makePrincipal(["ACCOUNTANT"]), "payment:charge")).toBe(true);
    expect(canUploadSlot(makePrincipal(["DELIVERY"]), "invoice:portCfs")).toBe(false);
    expect(canUploadSlot(makePrincipal(["UPDATES"]), "bl_copy")).toBe(false);
    expect(canUploadSlot(makePrincipal(["READ_ONLY"]), "bl_copy")).toBe(false);
  });
});

describe("upload confirmation", () => {
  it("treats a response as saved only when the server returns the stored file id", () => {
    expect(confirmedUpload({ ok: true, message: "Document attached" })).toBeNull();
    expect(confirmedUpload({ id: "", fileName: "pop.pdf" })).toBeNull();
    expect(confirmedUpload(null)).toBeNull();
    expect(confirmedUpload({ id: "file-1", fileName: "pop.pdf" })).toEqual({ id: "file-1", fileName: "pop.pdf" });
  });
});

describe("upload types", () => {
  it("accepts a PDF, a JPG, a PNG and a phone HEIC photo", () => {
    expect(uploadMime("application/pdf", "pop.pdf")).toBe("application/pdf");
    expect(uploadMime("image/jpeg", "pop.jpg")).toBe("image/jpeg");
    expect(uploadMime("image/jpg", "pop.jpg")).toBe("image/jpeg");
    expect(uploadMime("image/png", "pop.png")).toBe("image/png");
    expect(uploadMime("image/heic", "IMG_2043.HEIC")).toBe("image/heic");
    expect(uploadMime("image/heif", "photo.heif")).toBe("image/heif");
    expect(uploadMime("", "receipt.heic")).toBe("image/heic");
    expect(uploadMime("application/octet-stream", "scan.PDF")).toBe("application/pdf");
  });

  it("refuses a file that is not a document or a photo", () => {
    expect(uploadMime("text/html", "page.html")).toBeNull();
    expect(uploadMime("application/zip", "files.zip")).toBeNull();
    expect(uploadMime("", "notes.txt")).toBeNull();
  });
});
