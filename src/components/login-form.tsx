"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/app/login/actions";

const INITIAL: LoginState = { error: "", email: "" };

export function LoginForm({ notice = "" }: { notice?: string }) {
  const [state, action, pending] = useActionState(loginAction, INITIAL);
  return (
    <form action={action} className="grid">
      {notice && !state.error ? <p className="flash bad" role="status">{notice}</p> : null}
      <label className="field">
        Email
        <input name="email" type="email" autoComplete="username" required defaultValue={state.email} key={state.email} />
      </label>
      <label className="field">
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {state.error ? <p className="flash bad" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>
        {pending ? "Checking" : "Enter the office"}
      </button>
    </form>
  );
}
