import { describe, expect, it } from "vitest";
import { oneReminderMail } from "../src/lib/reminder-mail";

describe("reminder mail", () => {
  it("copies the owner once, not once per staff member", () => {
    const mail = oneReminderMail(
      ["abdullahi.mohamed@cargokingexp.co.ke", "mascud.idris@cargokingexp.co.ke", "amal.hassan@cargokingexp.co.ke"],
      ["fahmoyusuf001@gmail.com", "yusuf.hajj@cargokingexp.co.ke"],
    );
    expect(mail.to).toBe("abdullahi.mohamed@cargokingexp.co.ke, mascud.idris@cargokingexp.co.ke, amal.hassan@cargokingexp.co.ke");
    expect(mail.cc).toEqual(["fahmoyusuf001@gmail.com", "yusuf.hajj@cargokingexp.co.ke"]);
  });

  it("does not copy an owner who is already a recipient", () => {
    const mail = oneReminderMail(
      ["yusuf.hajj@cargokingexp.co.ke", "amal.hassan@cargokingexp.co.ke"],
      ["fahmoyusuf001@gmail.com", "Yusuf.Hajj@cargokingexp.co.ke"],
    );
    expect(mail.cc).toEqual(["fahmoyusuf001@gmail.com"]);
  });
});
