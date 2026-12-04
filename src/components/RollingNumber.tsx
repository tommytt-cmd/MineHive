import { memo } from 'react';
export const RollingNumber = memo(function RollingNumber({ value }: { value: string }) {
  return <span className="rolling-number" aria-label={value} role="img">{[...value].map((char, i) => /\d/.test(char) ? <span className="digit-window" aria-hidden="true" key={`${value.length}-${i}`}><span className="digit-strip" style={{transform:`translateY(${-Number(char)*10}%)`}}>{'0123456789'.split('').map(n => <span key={n}>{n}</span>)}</span></span> : <span aria-hidden="true" key={i}>{char}</span>)}</span>;
});
