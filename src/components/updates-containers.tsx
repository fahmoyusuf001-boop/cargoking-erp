"use client";

import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { BlMark } from "@/components/bl-mark";

type ContainerLine = { number: string; sizeType: string; discharge: string; gateIn: string; tag?: string | null };

const Accordion = createContext<{ openId: string | null; toggle: (id: string) => void }>({
  openId: null,
  toggle: () => {},
});

export function UpdatesAccordion({ children }: { children: React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const toggle = (id: string) => setOpenId((current) => (current === id ? null : id));
  return <Accordion.Provider value={{ openId, toggle }}>{children}</Accordion.Provider>;
}

export function BlToggle({ id, blNumber, containers }: { id: string; blNumber: string; containers?: { size?: string | null; kind?: string | null }[] }) {
  const { openId, toggle } = useContext(Accordion);
  const open = openId === id;
  return (
    <button type="button" className="linkish" aria-expanded={open} onClick={() => toggle(id)}>
      <BlMark blNumber={blNumber} containers={containers} />
    </button>
  );
}

export function ContainerPanel({
  id,
  colSpan,
  containers,
}: {
  id: string;
  colSpan: number;
  containers: ContainerLine[];
}) {
  const { openId } = useContext(Accordion);
  if (openId !== id) return null;
  return (
    <tr className="container-panel">
      <td colSpan={colSpan}>
        <div className="container-panel-body">
          <div className="container-lines">
            {containers.length ? containers.map((container) => (
              <span key={container.number}>
                {container.number} {container.sizeType}{container.tag ? ` · ${container.tag}` : ""} disch {container.discharge}
                {container.gateIn ? ` · gate in ${container.gateIn}` : ""}
              </span>
            )) : <span>No containers</span>}
          </div>
          <Link href={`/updates/${id}`}>Open file</Link>
        </div>
      </td>
    </tr>
  );
}
