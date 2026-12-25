"use client";

import { DESTINATION_NOT_LISTED, destinationChoices, destinationKey, listedDestination } from "@/lib/office";

export function DestinationCombo({
  name,
  towns,
  value,
  previous,
  onChange,
}: {
  name: string;
  towns: string[];
  value: string;
  previous?: string;
  onChange: (value: string) => void;
}) {
  const choices = destinationChoices(value, towns);
  const typed = value.trim();
  const listed = listedDestination(value, towns);
  const legacy = Boolean(previous && destinationKey(previous) === destinationKey(value));
  const unknown = Boolean(typed) && !listed && !legacy && choices.length === 0;
  return (
    <div className="destination-combo">
      <input
        name={name}
        required
        autoComplete="off"
        placeholder="Type a Transport destination"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-autocomplete="list"
        aria-expanded={choices.length > 0}
      />
      {typed && choices.length ? (
        <ul>
          {choices.map((town) => (
            <li key={town}>
              <button type="button" onClick={() => onChange(town)}>{town}</button>
            </li>
          ))}
        </ul>
      ) : null}
      {unknown ? <p className="flash bad">{DESTINATION_NOT_LISTED}</p> : null}
      {legacy && !listed ? <p className="muted">Saved destination: {previous}. Choose a Transport destination to change it.</p> : null}
    </div>
  );
}
