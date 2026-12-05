import React from 'react';
import { SEAL_MONOGRAM_PATH, SEAL_RING_PATH } from './sealPaths';

/**
 * Sceau du Département des Finances — the "DF" seal printed on the official
 * declaration forms, redrawn as vector outlines from the paper form so it
 * prints sharp at any size and never depends on an installed font.
 */
export const DepartementFinancesSeal: React.FC<{
  className?: string;
  /** Colour of the DF monogram alone (e.g. red); the rings and the words keep the text colour. */
  monogramColor?: string;
}> = ({ className, monogramColor }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 200 200"
    className={className}
    role="img"
    aria-label="Département des Finances"
  >
    <g fill="none" stroke="currentColor" strokeWidth={3}>
      <circle cx="100" cy="100" r="96" />
      <circle cx="100" cy="100" r="64.86" />
    </g>
    <path fill="currentColor" d={SEAL_RING_PATH} />
    <path fill={monogramColor || 'currentColor'} d={SEAL_MONOGRAM_PATH} />
  </svg>
);
