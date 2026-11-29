import React, { useEffect, useRef } from 'react';

/**
 * Antigravity Particle Field Engine - Ultra-Light GPU-Friendly Edition
 * - ZERO ctx.shadowBlur (replaces costly per-particle Gaussian blurs with cheap alpha circles)
 * - Auto-pauses during scrolling (desktop & mobile) and whenever tab is hidden
 * - Respects prefers-reduced-motion (draws a single calm static frame)
 * - Capped at ~24 FPS desktop / ~18 FPS mobile with squared-distance constellation checks
 */
export default function AntigravityBackground({ isDarkMode = true }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId = null;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const isMobile =
      width < 768 ||
      (typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(pointer: coarse)').matches) ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

    const particleCount = isMobile ? 12 : 34;
    const depth = isMobile ? 600 : 850;
    const fov = isMobile ? 320 : 380;

    const colors = isDarkMode
      ? [
          { r: 56, g: 189, b: 248 },
          { r: 96, g: 165, b: 250 },
          { r: 245, g: 158, b: 11 },
          { r: 129, g: 140, b: 248 },
          { r: 14, g: 165, b: 233 }
        ]
      : [
          { r: 30, g: 64, b: 175 },
          { r: 37, g: 99, b: 235 },
          { r: 2, g: 132, b: 199 },
          { r: 67, g: 56, b: 202 },
          { r: 217, g: 119, b: 6 }
        ];

    const createParticle = (initialY = null) => {
      const sideRoll = Math.random();
      let normX;
      if (sideRoll < 0.44) {
        normX = -0.02 + Math.random() * 0.28;
      } else if (sideRoll < 0.88) {
        normX = 0.74 + Math.random() * 0.28;
      } else {
        normX = 0.26 + Math.random() * 0.48;
      }

      const pZ = 60 + Math.random() * (depth - 60);
      const scale = fov / (pZ + 250);
      const screenX = normX * width;
      const screenY = initialY !== null ? initialY : Math.random() * height;

      const cx = width / 2;
      const cy = height / 2;

      return {
        x: (screenX - cx) / scale,
        y: (screenY - cy) / scale,
        z: pZ,
        vx: (Math.random() - 0.5) * (isMobile ? 0.14 : 0.26),
        vy: isMobile ? (-0.25 - Math.random() * 0.35) : (-0.38 - Math.random() * 0.55),
        vz: (Math.random() - 0.5) * 0.2,
        baseSize: isMobile ? (1.8 + Math.random() * 1.8) : (2.0 + Math.random() * 2.6),
        color: colors[Math.floor(Math.random() * colors.length)],
        pulse: Math.random() * Math.PI * 2,
        pulseSpeed: 0.025
      };
    };

    const particles = Array.from({ length: particleCount }, () => createParticle());

    let isScrolling = false;
    let scrollTimeout = null;

    const handleScroll = () => {
      isScrolling = true;
      if (scrollTimeout) clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => {
        isScrolling = false;
      }, 140);
    };

    const handleResize = () => {
      const newW = window.innerWidth;
      const newH = window.innerHeight;
      if (Math.abs(canvas.width - newW) > 16 || Math.abs(canvas.height - newH) > 120) {
        width = canvas.width = newW;
        height = canvas.height = newH;
        if (prefersReducedMotion) drawFrame();
      }
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });

    const frameInterval = isMobile ? 55 : 42; // ~18 FPS mobile, ~24 FPS desktop
    const maxConnectDist = 95;
    const maxConnectDistSq = maxConnectDist * maxConnectDist;
    let lastFrameTime = performance.now();

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2;
      const projected = [];

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!prefersReducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          p.z += p.vz;
          p.pulse += p.pulseSpeed;
          if (p.z < 40) p.z = depth;
          if (p.z > depth) p.z = 40;
        }

        const pZ = p.z + 250;
        const scale = fov / pZ;
        const x2d = cx + p.x * scale;
        const y2d = cy + p.y * scale;

        if (!prefersReducedMotion && y2d < -30) {
          particles[i] = createParticle(height + 24);
          continue;
        }
        if (x2d < -60) p.x = ((width + 40) - cx) / scale;
        else if (x2d > width + 60) p.x = (-40 - cx) / scale;

        const alphaPulse = 0.82 + 0.18 * Math.sin(p.pulse);
        const depthAlpha = Math.max(0.32, Math.min(0.9, 1.1 - (pZ - 40) / depth));
        const alpha = depthAlpha * alphaPulse;
        const size = Math.max(1.4, p.baseSize * scale * 1.45);

        projected.push({ x: x2d, y: y2d, color: p.color, size, alpha });
      }

      // Lightweight constellation lines on desktop (squared distance, max 2 links per node)
      if (!isMobile && projected.length > 1) {
        ctx.lineWidth = 0.9;
        for (let i = 0; i < projected.length; i++) {
          const p1 = projected[i];
          let links = 0;
          for (let j = i + 1; j < projected.length; j++) {
            const p2 = projected[j];
            const dx = p1.x - p2.x;
            const dy = p1.y - p2.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < maxConnectDistSq) {
              const dist = Math.sqrt(distSq);
              const lineAlpha = (1 - dist / maxConnectDist) * (isDarkMode ? 0.24 : 0.18) * Math.min(p1.alpha, p2.alpha);
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.strokeStyle = `rgba(${p1.color.r},${p1.color.g},${p1.color.b},${lineAlpha.toFixed(3)})`;
              ctx.stroke();
              if (++links >= 2) break;
            }
          }
        }
      }

      // Fast, ZERO shadowBlur particle draw (outer soft disc + crisp core)
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        const { r, g, b } = p.color;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.1, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r},${g},${b},${(p.alpha * (isDarkMode ? 0.2 : 0.14)).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r},${g},${b},${p.alpha.toFixed(3)})`;
        ctx.fill();
      }
    };

    if (prefersReducedMotion) {
      drawFrame();
      return () => {
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('scroll', handleScroll);
        if (scrollTimeout) clearTimeout(scrollTimeout);
      };
    }

    const render = (timestamp) => {
      if (document.hidden) {
        animId = null;
        return;
      }
      animId = requestAnimationFrame(render);

      const delta = timestamp - lastFrameTime;
      if (delta < frameInterval) return;
      lastFrameTime = timestamp - (delta % frameInterval);

      // Pause canvas painting while user scrolls so scrolling stays locked at 60/120 FPS
      if (isScrolling) return;

      drawFrame();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animId) {
          cancelAnimationFrame(animId);
          animId = null;
        }
      } else if (!animId) {
        lastFrameTime = performance.now();
        animId = requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    animId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (scrollTimeout) clearTimeout(scrollTimeout);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isDarkMode]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0"
      style={{ opacity: isDarkMode ? 0.85 : 0.75 }}
    />
  );
}
