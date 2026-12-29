"use client";

// Based on the Magic UI warp background (MIT), as used on the original login page.
import { motion, MotionConfig } from "motion/react";

const BEAM_SIZE = 5; // percent of a side
const BEAMS_PER_SIDE = 3;
const SIDES = [
  "top-0 left-0 z-20 h-[100cqmax] w-[100cqi] origin-top [transform:rotateX(-90deg)]",
  "top-full left-0 h-[100cqmax] w-[100cqi] origin-top [transform:rotateX(-90deg)]",
  "top-0 left-0 h-[100cqmax] w-[100cqh] origin-top-left [transform:rotate(90deg)_rotateX(-90deg)]",
  "top-0 right-0 h-[100cqmax] w-[100cqh] origin-top-right [transform:rotate(-90deg)_rotateX(-90deg)]",
];
const GRID =
  "linear-gradient(var(--color-border) 0 1px, transparent 1px) 50% -0.5px / 5% 5%, linear-gradient(90deg, var(--color-border) 0 1px, transparent 1px) 50% 50% / 5% 5%";

// Spreads values evenly but irregularly. Unlike Math.random, the server and browser agree on them.
const spread = (n: number) => (n * 0.618034) % 1;

export function WarpBackground({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen">
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 overflow-hidden [container-type:size] [perspective:100px] [transform-style:preserve-3d]"
        >
          {SIDES.map((side, s) => (
            <div key={s} className={`absolute [container-type:inline-size] [transform-style:preserve-3d] ${side}`} style={{ background: GRID }}>
              {Array.from({ length: BEAMS_PER_SIDE }, (_, b) => {
                const n = s * BEAMS_PER_SIDE + b + 1;
                return (
                  <motion.div
                    key={b}
                    className="absolute top-0"
                    style={{
                      left: `${Math.floor((b * 100) / BEAM_SIZE / BEAMS_PER_SIDE) * BEAM_SIZE}%`,
                      width: `${BEAM_SIZE}%`,
                      aspectRatio: `1 / ${1 + Math.floor(spread(n) * 10)}`,
                      background: `linear-gradient(${n % 2 ? "var(--color-brand)" : "var(--color-pink)"}, transparent)`,
                    }}
                    initial={{ y: "100cqmax" }}
                    animate={{ y: "-100%" }}
                    transition={{ duration: 3, delay: spread(n * 7) * 3, repeat: Infinity, ease: "linear" }}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <div className="relative z-30">{children}</div>
      </div>
    </MotionConfig>
  );
}
