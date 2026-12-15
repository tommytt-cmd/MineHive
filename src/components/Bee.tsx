import { useEffect, useId } from "react";
import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import type { LiveGame as Game } from "../hooks/useLiveGame";
export function Bee({ game }: { game: Game }) {
  const artworkId = useId().replaceAll(":", "");
  const wingShape = `${artworkId}-wing-shape`;
  const wingClip = `${artworkId}-wing-clip`;
  const bodyMask = `${artworkId}-body-mask`;
  const reduce = useReducedMotion(),
    flight = useAnimationControls();
  const hasWinner = game.winner !== null;
  const cell = hasWinner ? game.winner! - 1 : 0,
    col = cell % 5,
    row = Math.floor(cell / 5);
  const target = {
    left: `${col * 18.75 + 12.5}%`,
    top: `${Math.max(2, ((row + (col % 2) * 0.5) * 100) / 5.5 + 2)}%`,
  };
  const landed = game.phase === "winner" && hasWinner;
  const revealing = game.phase === "reveal" && hasWinner;
  const searching =
    (game.phase === "resolving" || revealing) &&
    game.started &&
    !game.emptyRound;
  const flying = searching;
  const flightMode = landed ? "landed" : searching ? "searching" : "hovering";
  const landingLeft = landed ? target.left : "50%";
  const landingTop = landed ? target.top : "1%";
  const urgent = game.phase === "betting" && game.seconds <= 10;
  const duration = urgent ? 1.2 : flying ? 4 : 3.5;
  useEffect(() => {
    if (game.paused) {
      flight.stop();
      return;
    }
    if (reduce) {
      void flight.start({
        left: landingLeft,
        top: landingTop,
        transition: { duration: 0 },
      });
      return;
    }
    if (searching) {
      void flight.start({
        left: [null, "79%", "48%", "20%", "50%"],
        top: [null, "26%", "66%", "30%", "1%"],
        transition: { duration: 4, ease: "easeInOut", repeat: Infinity },
      });
    } else {
      void flight.start({
        ...(landed ? target : { left: "50%", top: "1%" }),
        transition: {
          duration: landed ? 0.8 : 0.7,
          ease: "easeInOut",
          repeat: 0,
        },
      });
    }
    return () => flight.stop();
  }, [flightMode, game.round, game.paused, landingLeft, landingTop, reduce]);
  return (
    <motion.div
      className={`bee-guide ${landed ? "bee-landed" : flying ? "bee-flying" : "bee-hovering"} ${urgent ? "bee-urgent" : ""}`}
      data-bee-state={landed ? "landed" : searching ? "searching" : "hovering"}
      data-wings={
        reduce || game.paused || landed
          ? "resting"
          : flying
            ? "flying"
            : "hovering"
      }
      aria-hidden="true"
      initial={{ left: "50%", top: "1%" }}
      animate={flight}
    >
      <motion.div
        className="bee-illustration"
        animate={
          reduce || game.paused
            ? { y: 0, rotate: 0 }
            : landed
              ? { y: [0, -1, 0], rotate: [-3, -1, -3] }
              : {
                  y: [0, urgent ? -5 : -3, 0],
                  rotate: flying ? [-8, 5, -8] : [-3, 2, -3],
                }
        }
        transition={{
          duration,
          repeat: reduce || game.paused ? 0 : Infinity,
          ease: "easeInOut",
        }}
      >
        <svg
          className="bee-artwork"
          viewBox="0 0 1402 1122"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            {/* Split the existing pixels at the wing root; no replacement artwork. */}
            <path
              id={wingShape}
              d="M626 407 Q635 350 625 310 L940 10 L1160 10 L1150 100 L1330 100 L1340 340 L1160 480 Q945 495 650 438 Z"
            />
            <clipPath id={wingClip}>
              <use href={`#${wingShape}`} />
            </clipPath>
            <mask
              id={bodyMask}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width="1402"
              height="1122"
            >
              <rect width="1402" height="1122" fill="white" />
              <use href={`#${wingShape}`} fill="black" />
            </mask>
          </defs>
          <g className="bee-wing-motion">
            <image
              href="/assets/bee-cutout.png"
              width="1402"
              height="1122"
              clipPath={`url(#${wingClip})`}
            />
          </g>
          <image
            href="/assets/bee-cutout.png"
            width="1402"
            height="1122"
            mask={`url(#${bodyMask})`}
          />
        </svg>
      </motion.div>
      <span className="bee-shadow" />
    </motion.div>
  );
}
