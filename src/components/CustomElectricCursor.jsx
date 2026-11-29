import React, { useEffect, useState, useRef } from 'react';

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="button"], .cursor-pointer, [data-interactive]';

/**
 * Zero-React-Re-render Custom Electric Cursor
 * - Updates transform & hover classes directly on DOM refs (0 setState calls on mousemove/click)
 * - Runs requestAnimationFrame ONLY while pointer is moving and auto-stops at rest (0% idle CPU)
 * - No backdrop-filter on moving cursor elements (eliminates Chromium compositor stalls)
 */
export default function CustomElectricCursor() {
  const overlayRef = useRef(null);
  const dotRef = useRef(null);
  const ringRef = useRef(null);
  const [isPointerFine, setIsPointerFine] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setIsPointerFine(false);
      return;
    }

    const media = window.matchMedia('(pointer: fine)');
    const updateFine = () => {
      const isTouchOrSmall =
        'ontouchstart' in window ||
        (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
        window.innerWidth < 1024;
      setIsPointerFine(!isTouchOrSmall && media.matches);
    };

    updateFine();
    media.addEventListener('change', updateFine);
    window.addEventListener('resize', updateFine, { passive: true });
    return () => {
      media.removeEventListener('change', updateFine);
      window.removeEventListener('resize', updateFine);
    };
  }, []);

  useEffect(() => {
    if (!isPointerFine) return;

    let mouseX = -100;
    let mouseY = -100;
    let ringX = -100;
    let ringY = -100;
    let animId = null;
    let lastTarget = null;
    let hovering = false;

    const applyDotStyle = (down) => {
      const dot = dotRef.current;
      if (!dot) return;
      dot.style.width = hovering ? '10px' : '8px';
      dot.style.height = hovering ? '10px' : '8px';
      dot.style.backgroundColor = down ? '#fcd34d' : (hovering ? '#fbbf24' : '#f59e0b');
    };

    const applyRingStyle = (down) => {
      const ring = ringRef.current;
      if (!ring) return;
      const size = down ? 28 : (hovering ? 40 : 30);
      ring.style.width = `${size}px`;
      ring.style.height = `${size}px`;
      ring.style.borderWidth = hovering ? '2px' : '1px';
      ring.style.borderColor = hovering ? '#fbbf24' : 'rgba(245, 158, 11, 0.55)';
      ring.style.backgroundColor = down
        ? 'rgba(245, 158, 11, 0.22)'
        : (hovering ? 'rgba(245, 158, 11, 0.12)' : 'rgba(245, 158, 11, 0.04)');
    };

    const stepRing = () => {
      const dx = mouseX - ringX;
      const dy = mouseY - ringY;
      ringX += dx * 0.24;
      ringY += dy * 0.24;

      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%)`;
      }

      // Stop animation loop automatically once settled (0% CPU when idle!)
      if (Math.abs(dx) < 0.35 && Math.abs(dy) < 0.35) {
        ringX = mouseX;
        ringY = mouseY;
        if (ringRef.current) {
          ringRef.current.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%)`;
        }
        animId = null;
        return;
      }

      animId = requestAnimationFrame(stepRing);
    };

    const scheduleRing = () => {
      if (!animId) {
        animId = requestAnimationFrame(stepRing);
      }
    };

    const handleMouseMove = (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;

      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) translate(-50%, -50%)`;
      }

      if (e.target !== lastTarget) {
        lastTarget = e.target;
        const nextHover = Boolean(e.target && e.target.closest && e.target.closest(INTERACTIVE_SELECTOR));
        if (nextHover !== hovering) {
          hovering = nextHover;
          applyDotStyle(false);
          applyRingStyle(false);
        }
      }

      scheduleRing();
    };

    const handleMouseDown = (e) => {
      applyDotStyle(true);
      applyRingStyle(true);

      // Lightweight single imperative click ripple (zero React state updates)
      const overlay = overlayRef.current;
      if (overlay && overlay.childElementCount < 6) {
        const ripple = document.createElement('div');
        ripple.className = 'click-shockwave-ring fixed top-0 left-0 w-10 h-10 rounded-full border-2 border-amber-400';
        ripple.style.left = `${e.clientX}px`;
        ripple.style.top = `${e.clientY}px`;
        ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
        overlay.appendChild(ripple);
        setTimeout(() => {
          if (ripple.parentNode) ripple.remove();
        }, 560);
      }
    };

    const handleMouseUp = () => {
      applyDotStyle(false);
      applyRingStyle(false);
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mousedown', handleMouseDown, { passive: true });
    window.addEventListener('mouseup', handleMouseUp, { passive: true });

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isPointerFine]);

  if (!isPointerFine) return null;

  return (
    <div ref={overlayRef} className="fixed inset-0 pointer-events-none z-[999999] overflow-hidden select-none">
      <div
        ref={dotRef}
        className="fixed top-0 left-0 w-2 h-2 rounded-full bg-amber-500 pointer-events-none"
        style={{
          transform: 'translate3d(-100px, -100px, 0) translate(-50%, -50%)',
          boxShadow: '0 0 8px rgba(245, 158, 11, 0.7)'
        }}
      />
      <div
        ref={ringRef}
        className="fixed top-0 left-0 w-8 h-8 rounded-full border border-amber-500/60 bg-amber-500/5 pointer-events-none transition-[width,height,border-color,background-color] duration-150"
        style={{
          transform: 'translate3d(-100px, -100px, 0) translate(-50%, -50%)'
        }}
      />
    </div>
  );
}
