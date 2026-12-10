"use client";

import { useActionState } from "react";
import { forgotAction, type ForgotState } from "@/app/forgot-password/actions";

const INITIAL: ForgotState = { message: "", email: "" };

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(forgotAction, INITIAL);
  return (
    <form action={action} className="grid">
      <label className="field">
        Email
        <input name="email" type="email" autoComplete="username" required defaultValue={state.email} key={state.email} />
      </label>
      {state.message ? <p className="flash good" role="status">{state.message}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? "Sending" : "Send reset link"}</button>
    </form>
  );
}
