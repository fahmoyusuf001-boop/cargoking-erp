"use server";

import { companyEmailIssue, normalizeEmail } from "@/lib/email-policy";
import { STATEMENT_CLIENTS } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { signupAccount } from "@/server/flow-store";

export type SignupState = {
  error: string;
  emailError: string;
  notice: string;
  name: string;
  email: string;
  role: string;
  specify: string;
};

export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const name = String(formData.get("name") || "");
  const email = normalizeEmail(String(formData.get("email") || ""));
  const role = String(formData.get("role") || "");
  const specify = String(formData.get("specify") || "");
  const kept = { error: "", emailError: "", notice: "", name, email, role, specify };
  if (await getCurrentUser()) {
    return { ...kept, error: "Sign out before creating another account" };
  }
  const domainIssue = companyEmailIssue(email);
  if (domainIssue) return { ...kept, emailError: domainIssue };
  try {
    await signupAccount({
      name,
      email,
      password: String(formData.get("password") || ""),
      role,
      specify,
      clients: [
        ...STATEMENT_CLIENTS.filter((client) => formData.get(`client_${client}`) === "yes"),
        String(formData.get("clientOther") || "").trim() ? `OTHER: ${String(formData.get("clientOther") || "").trim()}` : "",
      ].filter(Boolean),
    });
  } catch (error) {
    if (error instanceof OfficeError) {
      const emailError = error.message.startsWith("Please use your @") ? error.message : "";
      return { ...kept, error: emailError ? "" : error.message, emailError };
    }
    throw error;
  }
  return { ...kept, notice: "Account created. An admin must approve it before you can sign in." };
}
