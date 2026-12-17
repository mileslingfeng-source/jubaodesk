import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';

/** 6. Interactive Pointer-Responsive Dot-Matrix Canvas Background (Bright Blue-White Theme) */
export function InteractiveDotCanvas({ dark = false }: { dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const mouse = { x: -9999, y: -9999 };
    const spacing = 34;
    let dots: { bx: number; by: number; x: number; y: number; vx: number; vy: number }[] = [];

    const resize = () => {
      canvas.width = canvas.parentElement?.clientWidth || window.innerWidth;
      canvas.height = canvas.parentElement?.clientHeight || Math.min(window.innerHeight * 1.1, 920);
      dots = [];
      for (let y = spacing; y < canvas.height; y += spacing) {
        for (let x = spacing; x < canvas.width; x += spacing) {
          dots.push({ bx: x, by: y, x, y, vx: 0, vy: 0 });
        }
      }
    };
    resize();

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    };
    const onLeave = () => {
      mouse.x = -9999;
      mouse.y = -9999;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mouseleave', onLeave);

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const d of dots) {
        const dx = d.x - mouse.x;
        const dy = d.y - mouse.y;
        const dist = Math.hypot(dx, dy);
        let glow = 0;

        if (!reduced && dist < 145 && dist > 0.1) {
          const force = (145 - dist) / 145;
          d.vx += (dx / dist) * force * 2.2;
          d.vy += (dy / dist) * force * 2.2;
          glow = force;
        }
        d.vx += (d.bx - d.x) * 0.08;
        d.vy += (d.by - d.y) * 0.08;
        d.vx *= 0.82;
        d.vy *= 0.82;
        d.x += d.vx;
        d.y += d.vy;

        ctx.beginPath();
        ctx.arc(d.x, d.y, 1.4 + glow * 1.6, 0, Math.PI * 2);
        if (dark) {
          ctx.fillStyle = glow > 0.05 ? `rgba(186, 230, 253, ${0.35 + glow * 0.6})` : 'rgba(255, 255, 255, 0.2)';
        } else {
          ctx.fillStyle = glow > 0.05 ? `rgba(37, 99, 235, ${0.28 + glow * 0.65})` : 'rgba(148, 163, 184, 0.34)';
        }
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseleave', onLeave);
    };
  }, [dark]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-0 h-full w-full" />;
}

/** 3. Magnetic Button + 16. Click Ripple */
export function MagneticRippleButton({
  children,
  onClick,
  type = 'button',
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 320, damping: 18 });
  const sy = useSpring(my, { stiffness: 320, damping: 18 });
  const tx = useTransform(sx, (v) => v * 1.3);
  const ty = useTransform(sy, (v) => v * 1.3);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);

  const handleMove = (e: React.MouseEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    mx.set((e.clientX - (r.left + r.width / 2)) * 0.22);
    my.set((e.clientY - (r.top + r.height / 2)) * 0.22);
  };

  const handleLeave = () => {
    mx.set(0);
    my.set(0);
  };

  const handleClick = (e: React.MouseEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const id = Date.now();
      setRipples((prev) => [...prev, { id, x: e.clientX - r.left, y: e.clientY - r.top }]);
      setTimeout(() => setRipples((prev) => prev.filter((p) => p.id !== id)), 600);
    }
    onClick?.();
  };

  return (
    <motion.button
      ref={ref}
      type={type}
      style={{ x: sx, y: sy }}
      whileTap={{ scale: 0.96 }}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      onClick={handleClick}
      className={`relative overflow-hidden ${className}`}
    >
      {ripples.map((rp) => (
        <span
          key={rp.id}
          style={{ left: rp.x, top: rp.y }}
          className="animate-jb-ripple pointer-events-none absolute h-12 w-12 rounded-full bg-white/45"
        />
      ))}
      <motion.span style={{ x: tx, y: ty }} className="relative z-10 inline-flex items-center justify-center gap-2">
        {children}
      </motion.span>
    </motion.button>
  );
}

/** 8. 3D Tilt Card + 11. Cursor Spotlight & Blue Border Highlight (Bright Mode) */
export function TiltSpotlightCard({
  children,
  className = '',
  onClick,
  layoutId,
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  layoutId?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  const handleMove = (e: React.MouseEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    setTilt({
      rx: (0.5 - py) * 9,
      ry: (px - 0.5) * 9,
      gx: px * 100,
      gy: py * 100,
      active: true,
    });
  };

  return (
    <motion.div
      ref={ref}
      layoutId={layoutId}
      onClick={onClick}
      onMouseMove={handleMove}
      onMouseLeave={() => setTilt((t) => ({ ...t, rx: 0, ry: 0, active: false }))}
      style={{
        transform: `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        transition: tilt.active ? 'transform 80ms ease-out' : 'transform 420ms cubic-bezier(0.22,1,0.36,1)',
      }}
      className={`group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.05)] transition-shadow hover:border-blue-300 hover:shadow-[0_18px_45px_rgba(37,99,235,0.12)] ${className}`}
    >
      {/* 11. Soft Blue Cursor Spotlight */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: tilt.active ? 1 : 0,
          background: `radial-gradient(320px circle at ${tilt.gx}% ${tilt.gy}%, rgba(37,99,235,0.11), transparent 65%)`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

/** 10. Tooltip with Arrow (Bright Mode) */
export function TooltipBadge({ label, tip }: { label: string; tip: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className="relative inline-flex cursor-help items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {label}
      {open && (
        <span className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2.5 w-60 -translate-x-1/2 rounded-xl border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-center text-xs leading-relaxed text-white shadow-xl">
          {tip}
          <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900" />
        </span>
      )}
    </span>
  );
}

/** 18. Rolling Counter Number */
export function RollingCounter({ target, suffix = '' }: { target: number; suffix?: string }) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    const duration = 900;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(eased * target));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return (
    <span className="font-mono tabular-nums">
      {val.toLocaleString()}
      {suffix}
    </span>
  );
}
