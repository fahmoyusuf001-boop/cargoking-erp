"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/app/login/actions";

const INITIAL: LoginState = { error: "", email: "" };

export function LoginForm({ notice = "" }: { notice?: string }) {
  const [state, action, pending] = useActionState(loginAction, INITIAL);
  return (
    <form action={action} className="auth-form">
      {notice && !state.error ? <p className="flash bad" role="status">{notice}</p> : null}
      <label className="auth-input">
        <span>Email</span>
        <span className="auth-input-box">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z" /><path d="m4 7 8 6 8-6" /></svg>
          <input name="email" type="email" autoComplete="username" required defaultValue={state.email} key={state.email} placeholder="name@cargokingexp.co.ke" />
        </span>
      </label>
      <label className="auth-input">
        <span>Password</span>
        <span className="auth-input-box">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="1.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
          <input name="password" type="password" autoComplete="current-password" required placeholder="Password" />
        </span>
      </label>
      {state.error ? <p className="flash bad" role="alert">{state.error}</p> : null}
      <button className="btn auth-submit" type="submit" disabled={pending}>
        {pending ? "Checking" : "Enter the office"}
      </button>
    </form>
  );
}
