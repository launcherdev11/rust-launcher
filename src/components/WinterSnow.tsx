import { useEffect, useRef } from "react";

const SURFACES = ".dock, .glass-panel, .home-card, [data-profile-card]";
const SNOW_CELL = 5;

export function WinterSnow({ accumulating }: { accumulating: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    let lastFrame = 0;
    let nextSurfaceScan = 0;
    let surfaces: { element: Element; rect: DOMRect; snow: Map<number, number> }[] = [];

    const flakes = Array.from({ length: 64 }, () => ({
      x: 0,
      y: 0,
      radius: 0.8 + Math.random() * 1.5,
      speed: 28 + Math.random() * 48,
      phase: Math.random() * Math.PI * 2,
    }));

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      nextSurfaceScan = 0;
    };

    const draw = (now: number) => {
      const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.05) : 0;
      lastFrame = now;
      if (accumulating && now >= nextSurfaceScan) {
        const previous = new Map(surfaces.map(({ element, snow }) => [element, snow]));
        surfaces = Array.from(canvas.parentElement?.querySelectorAll(SURFACES) ?? [])
          .map((element) => ({
            element,
            rect: element.getBoundingClientRect(),
            snow: previous.get(element) ?? new Map<number, number>(),
          }))
          .filter(({ rect }) => rect.width > 24 && rect.height > 0 && rect.top >= 1 && rect.top < height)
          .sort((a, b) => a.rect.top - b.rect.top);
        nextSurfaceScan = now + 150;
      }

      context.clearRect(0, 0, width, height);
      context.fillStyle = "rgba(240, 248, 255, 0.78)";
      context.beginPath();
      for (const flake of flakes) {
        const fromY = flake.y;
        flake.y += flake.speed * dt;
        flake.x += Math.sin(now / 900 + flake.phase) * 19 * dt;

        const surface = surfaces.find(({ element, rect }) => {
          if (fromY > rect.top || flake.y < rect.top) return false;
          if (flake.x < rect.left + 9 || flake.x > rect.right - 9) return false;
          return element.contains(document.elementFromPoint(flake.x, rect.top + 2));
        });
        if (surface) {
          const cell = Math.floor((flake.x - surface.rect.left) / SNOW_CELL);
          surface.snow.set(cell, Math.min(7, (surface.snow.get(cell) ?? 0) + 1));
        }

        if (surface || flake.y > height + 4 || flake.x < -4 || flake.x > width + 4) {
          flake.x = Math.random() * width;
          flake.y = -4 - Math.random() * 36;
        }
        context.moveTo(flake.x + flake.radius, flake.y);
        context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      }
      context.fill();

      context.fillStyle = "rgba(233, 245, 255, 0.9)";
      context.beginPath();
      for (const { rect, snow } of surfaces) {
        for (const [cell, depth] of snow) {
          const x = rect.left + (cell + 0.5) * SNOW_CELL;
          if (x > rect.right - 8) continue;
          const radius = 1.5 + depth * 0.35;
          const y = rect.top + 1 - radius * 0.65;
          context.moveTo(x + radius, y);
          context.arc(x, y, radius, 0, Math.PI * 2);
        }
      }
      context.fill();
      frame = requestAnimationFrame(draw);
    };

    resize();
    for (const flake of flakes) {
      flake.x = Math.random() * width;
      flake.y = Math.random() * height;
    }
    window.addEventListener("resize", resize);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [accumulating]);

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-20 h-full w-full" aria-hidden />;
}
