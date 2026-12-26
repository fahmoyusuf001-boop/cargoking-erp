"use client";

import { useEffect, useState } from "react";

const SLIDES = [
  { src: "/brand/slides/cranes-dusk.webp", alt: "Port cranes at dusk" },
  { src: "/brand/slides/ship-at-sea.webp", alt: "Container ship at sea" },
  { src: "/brand/slides/highway-trucks.webp", alt: "Trucks on a highway" },
  { src: "/brand/slides/aerial-port.webp", alt: "Aerial view of a container port" },
  { src: "/brand/slides/ship-at-berth.webp", alt: "Container ship at berth" },
  { src: "/brand/slides/ship-alongside.webp", alt: "Ship alongside port cranes" },
];

export function AuthPhotos() {
  const [index, setIndex] = useState(0);
  const [slideshow, setSlideshow] = useState(false);

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 900px)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (mobile || reduce) return;
    setIndex(Math.floor(Math.random() * SLIDES.length));
    setSlideshow(true);
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % SLIDES.length);
    }, 12000);
    return () => window.clearInterval(timer);
  }, []);

  const slides = slideshow ? SLIDES : SLIDES.slice(0, 1);

  return (
    <div className="auth-photos" aria-hidden="true">
      {slides.map((slide, i) => (
        <img key={slide.src} src={slide.src} alt="" className={slideshow ? (i === index ? "on" : "") : "on"} />
      ))}
      <div className="auth-veil" />
    </div>
  );
}
