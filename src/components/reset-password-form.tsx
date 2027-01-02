"use client";

import { useActionState } from "react";
import { resetAction, type ResetState } from "@/app/reset-password/actions";

const INITIAL: ResetState = { error: "", done: false };

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetAction, INITIAL);
  if (state.done) {
    return (
      <div className="grid">
        <p className="flash good" role="status">Password updated. Sign in with the new password.</p>
        <a className="btn" href="/login">Back to sign in</a>
      </div>
    );
  }
  return (
    <form action={action} className="grid">
      <input type="hidden" name="token" value={token} />
      <label className="field">
        New password
        <input name="password" type="password" minLength={8} autoComplete="new-password" required />
      </label>
      {state.error ? <p className="flash bad" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? "Saving" : "Set password"}</button>
    </form>
  );
}
