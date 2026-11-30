import type { Color } from 'chess.js';
import type { UnifiedPieceCode } from '../types/boardGame';

interface ChessPieceIconProps {
  type: UnifiedPieceCode;
  color: Color;
  className?: string;
}

export function ChessPieceIcon({ type, color, className = 'w-5 h-5' }: ChessPieceIconProps) {
  const fill = color === 'w' ? '#f5efe0' : '#262426';
  const stroke = color === 'w' ? '#8c7244' : '#c7a454';

  return (
    <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
      <g
        fill={fill}
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {type === 'p' && (
          <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" />
        )}
        {(type === 'r' || type === 'mr') && (
          <g>
            <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" />
            <path d="M34 14l-3 3H14l-3-3" />
            <path d="M31 17v12.5H14V17" />
            <path d="M31 29.5l1.5 2.5h-20l1.5-2.5" />
            <path d="M11 14h23" fill="none" />
          </g>
        )}
        {(type === 'n' || type === 'mn') && (
          <g>
            <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
            <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" />
          </g>
        )}
        {type === 'b' && (
          <g>
            <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z" />
            <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
            <circle cx="22.5" cy="8" r="2.5" />
            <path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" fill="none" />
          </g>
        )}
        {type === 'q' && (
          <g>
            <circle cx="6" cy="12" r="2.2" />
            <circle cx="14" cy="9" r="2.2" />
            <circle cx="22.5" cy="8" r="2.2" />
            <circle cx="31" cy="9" r="2.2" />
            <circle cx="39" cy="12" r="2.2" />
            <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" />
            <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />
          </g>
        )}
        {type === 'k' && (
          <g>
            <path d="M22.5 11.63V6M20 8h5" fill="none" />
            <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" />
            <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" />
            <path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" fill="none" />
          </g>
        )}
        {/* Makruk Khun (ขุน) */}
        {type === 'mk' && (
          <g>
            <path d="M22.5 5l2.2 6.5h-4.4L22.5 5z" />
            <path d="M17 16l5.5-5 5.5 5-2 6H19l-2-6z" />
            <path d="M13 38h19l-2-10c1.5-1.8 2-4 1-6H14c-1 2-.5 4.2 1 6l-2 10z" />
            <path d="M11 38h23v3H11z" />
          </g>
        )}
        {/* Makruk Khon (โคน) */}
        {type === 'mc' && (
          <g>
            <path d="M22.5 8l5.5 13H17L22.5 8z" />
            <path d="M14 36h17l-2.5-11h-12L14 36z" />
            <path d="M12 36h21v3H12z" />
          </g>
        )}
        {/* Makruk Met (เม็ด) */}
        {type === 'mm' && (
          <g>
            <circle cx="22.5" cy="13" r="4.5" />
            <path d="M15 36h15l-3-14h-9l-3 14z" />
            <path d="M12 36h21v3H12z" />
          </g>
        )}
        {/* Makruk Bia (เบี้ยคว่ำ) */}
        {type === 'mp' && (
          <g>
            <path d="M12 34c0-9 4.5-16 10.5-16S33 25 33 34H12z" />
            <path d="M10 34h25v3H10z" />
          </g>
        )}
        {/* Makruk Bia Ngai (เบี้ยหงาย) */}
        {type === 'mP' && (
          <g>
            <path d="M11 24l3 10h17l3-10H11z" />
            <circle cx="22.5" cy="19" r="3.5" fill={stroke} />
            <path d="M10 34h25v3H10z" />
          </g>
        )}
        {/* Checkers Man */}
        {type === 'cp' && (
          <g>
            <circle cx="22.5" cy="22.5" r="14" />
            <circle cx="22.5" cy="22.5" r="9.5" fill="none" />
          </g>
        )}
        {/* Checkers King */}
        {type === 'ck' && (
          <g>
            <circle cx="22.5" cy="24" r="14" />
            <circle cx="22.5" cy="20" r="12" />
            <path d="M16 21l2.5-6 4 3 4-3 2.5 6H16z" fill={stroke} />
          </g>
        )}
        {/* Othello Disc */}
        {type === 'od' && (
          <g>
            <circle cx="22.5" cy="22.5" r="14.5" />
            <circle cx="22.5" cy="22.5" r="11" fill="none" strokeWidth="1.2" />
          </g>
        )}
        {/* Carved Royal Stone (Mak Neep / LOA) */}
        {type === 'st' && (
          <g>
            <circle cx="22.5" cy="22.5" r="14" />
            <circle cx="22.5" cy="22.5" r="8.5" fill="none" strokeWidth="1.5" />
            <circle cx="22.5" cy="22.5" r="3" fill={stroke} />
          </g>
        )}
      </g>
    </svg>
  );
}
