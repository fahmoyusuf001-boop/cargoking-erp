"use client";

import { useActionState } from "react";
import { SIGNUP_ROLES, STATEMENT_CLIENTS } from "@/lib/office";
import { signupAction, type SignupState } from "@/app/signup/actions";

const INITIAL: SignupState = { error: "", emailError: "", notice: "", name: "", email: "", role: "UPDATES", specify: "" };

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, INITIAL);
  return (
    <form action={action} className="grid">
      <label className="field">Name<input name="name" required defaultValue={state.name} key={`name-${state.name}`} /></label>
      <label className="field">
        Email
        <input
          name="email"
          type="email"
          required
          autoComplete="username"
          defaultValue={state.email}
          key={`email-${state.email}-${state.emailError}`}
          aria-invalid={state.emailError ? true : undefined}
          aria-describedby={state.emailError ? "signup-email-error" : undefined}
        />
        {state.emailError ? <span id="signup-email-error" className="field-error" role="alert">{state.emailError}</span> : null}
      </label>
      <label className="field">Password<input name="password" type="password" minLength={8} required autoComplete="new-password" /></label>
      {state.error ? <p className="flash bad" role="alert">{state.error}</p> : null}
      {state.notice ? (
        <>
          <p className="flash good" role="status">{state.notice}</p>
          <a className="btn" href="/login">Back to sign in</a>
        </>
      ) : null}
      <label className="field">Role
        <select name="role" required defaultValue={state.role} key={`role-${state.role}`}>
          {SIGNUP_ROLES.map((role) => <option key={role.key} value={role.key}>{role.label}</option>)}
        </select>
      </label>
      <label className="field">Specify if Other<input name="specify" defaultValue={state.specify} key={`specify-${state.specify}`} /></label>
      <fieldset className="field">
        <legend>Clients you handle</legend>
        <p className="muted">This is a request. An admin confirms it when they approve the account.</p>
        {STATEMENT_CLIENTS.map((client) => (
          <label key={client}><input type="checkbox" name={`client_${client}`} value="yes" /> {client}</label>
        ))}
        <label>Other client<input name="clientOther" /></label>
      </fieldset>
      <button className="btn" type="submit" disabled={pending}>{pending ? "Sending" : "Request access"}</button>
    </form>
  );
}
