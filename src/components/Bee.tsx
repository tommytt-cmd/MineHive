import { useEffect } from 'react';
import { motion, useAnimationControls, useReducedMotion } from 'framer-motion';
import type { Game } from '../hooks/useSimulation';

/** The derived illustration remains one image, so flight never distorts its wings. */
export function Bee({ game }: { game: Game }) {
  const reduce = useReducedMotion();
  const flight = useAnimationControls();
  const col = (game.winner - 1) % 5;
  const row = Math.floor((game.winner - 1) / 5);
  const winner = { left: `${col * 18.75 + 12.5}%`, top: `${(row + (col % 2) * .5) * 100 / 5.5 - 2}%` };
  const landed = game.phase === 'winner';
  const flying = game.phase === 'resolving' || game.phase === 'reveal';
  const urgent = game.phase === 'betting' && game.seconds <= 10;
  const duration = Math.max(.35, (urgent ? 1.2 : flying ? 4 : 3.5) / game.speed);
  const path = game.phase === 'reveal'
    ? { left: ['20%', '78%', '35%', winner.left], top: ['22%', '47%', '72%', winner.top] }
    : { left: ['50%', '79%', '48%', '20%', '50%'], top: ['1%', '26%', '66%', '30%', '1%'] };
  const position = reduce
    ? landed ? winner : { left: '50%', top: '1%' }
    : landed ? winner : flying ? path : { left: '50%', top: '1%' };
  useEffect(() => {
    if (game.paused) { flight.stop(); return; }
    void flight.start({ ...position, transition: { duration: reduce ? 0 : flying ? duration : .75, ease: 'easeInOut', repeat: flying && !reduce ? Infinity : 0 } });
    return () => flight.stop();
  }, [game.phase, game.paused, game.speed, game.winner, urgent, reduce]);
  return <motion.div
    className={`bee-guide ${landed ? 'bee-landed' : flying ? 'bee-flying' : 'bee-hovering'} ${urgent ? 'bee-urgent' : ''}`}
    data-bee-state={landed ? 'landed' : flying ? 'flying' : 'hovering'}
    aria-hidden="true" initial={{left:'50%',top:'1%'}} animate={flight}
    transition={{ duration: reduce ? 0 : flying ? duration : .75, ease: 'easeInOut', repeat: flying && !reduce ? Infinity : 0 }}>
    <motion.div className="bee-illustration" animate={reduce || game.paused ? { y: 0, rotate: 0 } : landed ? { y: [0, -1, 0], rotate: [-3, -1, -3] } : { y: [0, urgent ? -5 : -3, 0], rotate: flying ? [-8, 5, -8] : [-3, 2, -3] }} transition={{duration, repeat: reduce || game.paused ? 0 : Infinity, ease:'easeInOut'}}>
      <img src="/assets/bee-cutout.png" alt="" draggable="false" width="1402" height="1122" />
    </motion.div>
    <span className="bee-shadow" />
  </motion.div>;
}
