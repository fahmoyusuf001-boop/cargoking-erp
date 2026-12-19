import { afterEach, describe, expect, it } from "vitest";
import { mailAttemptLine, maskEmail, scrubMailDetail } from "../src/lib/mail";

describe("mail attempt log", () => {
  const previous = process.env.SMTP_PASS;

  afterEach(() => {
    if (previous == null) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = previous;
  });

  it("masks the local part and never prints the password", () => {
    expect(maskEmail("yusuf@cargokingexp.co.ke")).toBe("y***@cargokingexp.co.ke");
    expect(maskEmail("Yusuf.Hajj@cargokingexp.co.ke")).toBe("y***@cargokingexp.co.ke");
    process.env.SMTP_PASS = "secret-pass";
    expect(scrubMailDetail("535 secret-pass rejected")).toBe("535 [redacted] rejected");
    expect(mailAttemptLine({ kind: "password_reset", recipient: "yusuf@cargokingexp.co.ke", result: "sent" })).toBe(
      "password_reset y***@cargokingexp.co.ke sent",
    );
    expect(mailAttemptLine({ kind: "reminder", recipient: "amina@cargokingexp.co.ke", result: "failed", detail: "535 secret-pass" })).toBe(
      "reminder a***@cargokingexp.co.ke failed 535 [redacted]",
    );
    expect(mailAttemptLine({ kind: "password_reset", recipient: "missing@cargokingexp.co.ke", result: "unknown" })).toBe(
      "password_reset m***@cargokingexp.co.ke reset requested for unknown email",
    );
    expect(mailAttemptLine({ kind: "password_reset", recipient: "missing@cargokingexp.co.ke", result: "unknown" })).not.toContain("missing@");
  });
});
