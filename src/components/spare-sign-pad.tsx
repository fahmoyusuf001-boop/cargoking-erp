"use client";

import { useEffect, useRef } from "react";

export function SpareSignPad({ name = "signatureData" }: { name?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const width = canvas.clientWidth || 320;
      canvas.width = width;
      canvas.height = 160;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "#12315c";
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
    };
    resize();
  }, []);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function save() {
    const canvas = canvasRef.current;
    if (canvas && inputRef.current) inputRef.current.value = canvas.toDataURL("image/png");
  }

  return (
    <div className="spare-sign-pad">
      <canvas
        ref={canvasRef}
        onPointerDown={(event) => {
          drawing.current = true;
          const ctx = canvasRef.current?.getContext("2d");
          const at = point(event);
          ctx?.beginPath();
          ctx?.moveTo(at.x, at.y);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const ctx = canvasRef.current?.getContext("2d");
          const at = point(event);
          ctx?.lineTo(at.x, at.y);
          ctx?.stroke();
        }}
        onPointerUp={() => {
          drawing.current = false;
          save();
        }}
      />
      <input ref={inputRef} type="hidden" name={name} />
      <button
        className="btn secondary spares-big"
        type="button"
        onClick={() => {
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext("2d");
          if (!canvas || !ctx) return;
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          if (inputRef.current) inputRef.current.value = "";
        }}
      >
        Clear signature
      </button>
    </div>
  );
}
