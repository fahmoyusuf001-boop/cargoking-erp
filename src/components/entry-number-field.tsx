"use client";

import { useEffect, useRef, useState } from "react";
import { entryNumberIssue } from "@/lib/office";

export function EntryNumberField({
  name = "entryNumber",
  label = "Entry number",
  defaultValue = "",
  previous = "",
  required = false,
}: {
  name?: string;
  label?: string;
  defaultValue?: string;
  previous?: string;
  required?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [show, setShow] = useState(false);
  const issue = entryNumberIssue(value, previous);

  useEffect(() => {
    const input = ref.current;
    const form = input?.form;
    if (!form) return;
    const block = (event: Event) => {
      const problem = entryNumberIssue(input?.value, previous);
      if (!problem) return;
      event.preventDefault();
      event.stopPropagation();
      setShow(true);
    };
    form.addEventListener("submit", block);
    return () => form.removeEventListener("submit", block);
  }, [previous]);

  return (
    <label className="field">
      {label}
      <input
        ref={ref}
        name={name}
        value={value}
        required={required}
        aria-invalid={show && issue ? true : undefined}
        onChange={(event) => {
          setValue(event.target.value);
          setShow(true);
        }}
        onBlur={() => setShow(true)}
      />
      {show && issue ? <span className="field-error">{issue}</span> : null}
    </label>
  );
}
