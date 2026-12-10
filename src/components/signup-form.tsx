"use client";

import { useActionState } from "react";
import { SIGNUP_ROLES } from "@/lib/office";
import { signupAction, type SignupState } from "@/app/signup/actions";

const INITIAL: SignupState = { error: "", notice: "", name: "", email: "", role: "UPDATES", specify: "" };

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, INITIAL);
  return (
    <form action={action} className="grid">
      <label className="field">Name<input name="name" required defaultValue={state.name} key={`name-${state.name}`} /></label>
      <label className="field">Email<input name="email" type="email" required defaultValue={state.email} key={`email-${state.email}`} /></label>
      <label className="field">Password<input name="password" type="password" minLength={8} required autoComplete="new-password" /></label>
      {state.error ? <p className="flash bad" role="alert">{state.error}</p> : null}
      {state.notice ? <p className="flash good" role="status">{state.notice}</p> : null}
      <label className="field">Role
        <select name="role" required defaultValue={state.role} key={`role-${state.role}`}>
          {SIGNUP_ROLES.map((role) => <option key={role.key} value={role.key}>{role.label}</option>)}
        </select>
      </label>
      <label className="field">Specify if Other<input name="specify" defaultValue={state.specify} key={`specify-${state.specify}`} /></label>
      <button className="btn" type="submit" disabled={pending}>{pending ? "Sending" : "Request access"}</button>
    </form>
  );
}
