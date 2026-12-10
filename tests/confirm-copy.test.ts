import { describe, expect, it } from "vitest";
import { confirmCopy } from "../src/lib/confirm-copy";

describe("confirm wording", () => {
  it("asks to delete a BL, not reject it, and requires a reason", () => {
    const copy = confirmCopy("Delete file", "BL 142650592941");
    expect(copy.prompt).toBe("Are you sure you want to delete BL 142650592941?");
    expect(copy.reasonLabel).toBe("Reason for deleting");
    expect(copy.confirmLabel).toBe("Delete");
    expect(copy.danger).toBe(true);
    expect(copy.prompt).not.toMatch(/reject/i);
  });

  it("asks to restore a BL", () => {
    expect(confirmCopy("Restore", "BL 142650592941")).toMatchObject({
      prompt: "Are you sure you want to restore BL 142650592941?",
      reasonLabel: null,
      confirmLabel: "Restore",
    });
  });

  it("uses separate wording for reject and approve", () => {
    expect(confirmCopy("reject Reject", "payment for BL 142650592941").prompt).toBe("Are you sure you want to reject payment for BL 142650592941?");
    expect(confirmCopy("approve Approve", "payment for BL 142650592941")).toMatchObject({
      prompt: "Are you sure you want to approve payment for BL 142650592941?",
      reasonLabel: null,
      confirmLabel: "Approve",
      danger: false,
    });
  });
});
