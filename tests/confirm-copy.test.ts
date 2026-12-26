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

  it("asks to request deletion and to permanently delete", () => {
    expect(confirmCopy("Request deletion", "BL 142650592941").prompt).toBe("Are you sure you want to request deletion of BL 142650592941?");
    expect(confirmCopy("approve Permanently delete", "BL 142650592941")).toMatchObject({
      prompt: "Are you sure you want to permanently delete BL 142650592941?",
      reasonLabel: null,
      confirmLabel: "Permanently delete",
      danger: true,
    });
    expect(confirmCopy("refuse Refuse", "BL 142650592941").prompt).toBe("Are you sure you want to refuse deletion of BL 142650592941?");
  });

  it("asks before adding a role, removing a role, or reassigning clients", () => {
    expect(confirmCopy("Add role", "HALIMA.IBRAHIM")).toMatchObject({
      prompt: "Are you sure you want to add a role for HALIMA.IBRAHIM?",
      confirmLabel: "Add role",
      reasonLabel: null,
    });
    expect(confirmCopy("Remove role", "Accounts Team for HALIMA.IBRAHIM").prompt).toBe("Are you sure you want to remove the role Accounts Team for HALIMA.IBRAHIM?");
    expect(confirmCopy("Reassign clients", "HALIMA.IBRAHIM").confirmLabel).toBe("Reassign clients");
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
