"use server";

import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { signupAccount } from "@/server/flow-store";

export type SignupState = {
  error: string;
  notice: string;
  name: string;
  email: string;
  role: string;
  specify: string;
};

export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const name = String(formData.get("name") || "");
  const email = String(formData.get("email") || "").trim();
  const role = String(formData.get("role") || "");
  const specify = String(formData.get("specify") || "");
  const kept = { error: "", notice: "", name, email, role, specify };
  if (await getCurrentUser()) {
    return { ...kept, error: "Sign out before creating another account" };
  }
  try {
    await signupAccount({
      name,
      email,
      password: String(formData.get("password") || ""),
      role,
      specify,
    });
  } catch (error) {
    if (error instanceof OfficeError) return { ...kept, error: error.message };
    throw error;
  }
  return { ...kept, notice: "Account created. An admin must approve it before you can sign in." };
}
