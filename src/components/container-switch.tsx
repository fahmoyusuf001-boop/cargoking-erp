"use client";

import { Children, useState } from "react";

export function ContainerSwitch({
  items,
  children,
}: {
  items: { id: string; label: string }[];
  children: React.ReactNode;
}) {
  const [id, setId] = useState(items[0]?.id ?? "");
  const panels = Children.toArray(children);
  return (
    <div>
      <label className="field">
        Container
        <select value={id} onChange={(event) => setId(event.target.value)}>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      {panels.map((panel, index) => (
        <div key={items[index]?.id ?? index} hidden={items[index]?.id !== id} id={`container-${items[index]?.id}`}>
          {panel}
        </div>
      ))}
    </div>
  );
}
