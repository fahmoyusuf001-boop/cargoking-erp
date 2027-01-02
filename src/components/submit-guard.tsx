"use client";

import { useEffect } from "react";
import { FORM_SAVING_LABEL, FORM_TOKEN_FIELD } from "@/lib/form-submit";

function formMethod(form: HTMLFormElement): string {
  return (form.getAttribute("method") || form.method || "get").trim().toLowerCase();
}

function shouldGuard(form: HTMLFormElement): boolean {
  if (form.dataset.noGuard === "1") return false;
  if (formMethod(form) === "post") return true;
  const action = form.getAttribute("action") || "";
  return action.startsWith("/api/");
}

function submitButtons(form: HTMLFormElement): HTMLButtonElement[] {
  return [...form.querySelectorAll("button, input")].filter((node): node is HTMLButtonElement => {
    if (!(node instanceof HTMLButtonElement) && !(node instanceof HTMLInputElement)) return false;
    const type = (node.getAttribute("type") || (node instanceof HTMLButtonElement ? "submit" : "")).toLowerCase();
    return type === "submit";
  }) as HTMLButtonElement[];
}

function ensureToken(form: HTMLFormElement) {
  let input = form.querySelector(`input[name="${FORM_TOKEN_FIELD}"]`) as HTMLInputElement | null;
  if (!input) {
    input = document.createElement("input");
    input.type = "hidden";
    input.name = FORM_TOKEN_FIELD;
    form.appendChild(input);
  }
  if (!input.value) input.value = crypto.randomUUID();
}

function preserveSubmitter(form: HTMLFormElement, submitter: HTMLElement | null) {
  if (!submitter) return;
  const name = submitter.getAttribute("name");
  if (!name) return;
  const value = submitter.getAttribute("value") || "";
  let hidden = form.querySelector(`input[data-submitter-proxy="${name}"]`) as HTMLInputElement | null;
  if (!hidden) {
    hidden = document.createElement("input");
    hidden.type = "hidden";
    hidden.dataset.submitterProxy = name;
    hidden.name = name;
    form.appendChild(hidden);
  }
  hidden.value = value;
}

function lockForm(form: HTMLFormElement) {
  form.dataset.submitting = "1";
  for (const button of submitButtons(form)) {
    if (!button.dataset.originalLabel) button.dataset.originalLabel = button instanceof HTMLInputElement ? button.value : button.textContent || "";
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    if (button instanceof HTMLInputElement) button.value = FORM_SAVING_LABEL;
    else button.textContent = FORM_SAVING_LABEL;
  }
}

function unlockForm(form: HTMLFormElement) {
  delete form.dataset.submitting;
  for (const button of submitButtons(form)) {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    const original = button.dataset.originalLabel;
    if (!original) continue;
    if (button instanceof HTMLInputElement) button.value = original;
    else button.textContent = original;
  }
  form.querySelector(`input[name="${FORM_TOKEN_FIELD}"]`)?.remove();
}

export function SubmitGuard() {
  useEffect(() => {
    function onSubmit(event: Event) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !shouldGuard(form)) return;
      if (form.dataset.submitting === "1") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const submitter = "submitter" in event ? (event as SubmitEvent).submitter as HTMLElement | null : null;
      preserveSubmitter(form, submitter);
      ensureToken(form);
      form.dataset.submitting = "1";
      window.setTimeout(() => lockForm(form), 0);
    }

    function onPageShow() {
      document.querySelectorAll("form[data-submitting='1']").forEach((node) => {
        if (node instanceof HTMLFormElement) unlockForm(node);
      });
    }

    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);
  return null;
}
