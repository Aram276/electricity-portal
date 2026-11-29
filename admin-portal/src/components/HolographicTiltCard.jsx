import React, { useRef, useCallback, useEffect } from 'react';

/**
 * Zero-Re-render 3D Holographic Tilt Card
 * - Manipulates DOM transform & specular gradient directly inside requestAnimationFrame
 * - Triggers ZERO React state updates / child re-renders on mousemove!
 */
export default function HolographicTiltCard({ children, className = '', style = {}, ...props }) {
  const cardRef = useRef(null);
  const sheenRef = useRef(null);
  const rafRef = useRef(null);
  const pointerDisabledRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    pointerDisabledRef.current =
      window.innerWidth < 1024 ||
      'ontouchstart' in window ||
      (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
      (window.matchMedia &&
        (window.matchMedia('(pointer: coarse)').matches ||
          window.matchMedia('(prefers-reduced-motion: reduce)').matches));
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleMouseMove = useCallback((e) => {
    if (pointerDisabledRef.current || !cardRef.current) return;
    const clientX = e.clientX;
    const clientY = e.clientY;

    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const el = cardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const xPct = Math.max(0, Math.min(100, (x / rect.width) * 100));
      const yPct = Math.max(0, Math.min(100, (y / rect.height) * 100));

      const rotateY = ((x - rect.width / 2) / (rect.width / 2)) * 4.0;
      const rotateX = -((y - rect.height / 2) / (rect.height / 2)) * 4.0;

      el.style.transition = 'transform 0.08s ease-out';
      el.style.transform = `perspective(1200px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale3d(1.01, 1.01, 1)`;

      if (sheenRef.current) {
        sheenRef.current.style.opacity = '1';
        sheenRef.current.style.background = `radial-gradient(circle 300px at ${xPct.toFixed(1)}% ${yPct.toFixed(1)}%, rgba(251, 191, 36, 0.16) 0%, rgba(56, 189, 248, 0.09) 45%, transparent 78%)`;
      }
    });
  }, []);

  const handleMouseLeave = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (cardRef.current) {
      cardRef.current.style.transition = 'transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1)';
      cardRef.current.style.transform = 'none';
    }
    if (sheenRef.current) {
      sheenRef.current.style.opacity = '0';
    }
  }, []);

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={style}
      className={`relative overflow-hidden ${className}`}
      {...props}
    >
      <div
        ref={sheenRef}
        className="pointer-events-none absolute inset-0 z-30 transition-opacity duration-200"
        style={{ opacity: 0 }}
      />
      {children}
    </div>
  );
}
