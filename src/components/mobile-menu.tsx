"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export function MobileMenu() {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  useEffect(() => {
    const shell = document.querySelector(".shell");
    shell?.classList.toggle("nav-open", open);
    return () => shell?.classList.remove("nav-open");
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="menu-toggle"
        aria-expanded={open}
        aria-controls="app-nav"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="menu-bars" aria-hidden="true" />
        <span className="menu-label">Menu</span>
      </button>
      <button type="button" className="nav-backdrop" aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
    </>
  );
}
