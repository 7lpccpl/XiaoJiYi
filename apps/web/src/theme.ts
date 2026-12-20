import { createContext } from 'react';

// Dialogs use a portal outside AppShell; React context keeps their appearance in sync.
export const BigFishThemeContext = createContext(false);

export const bigFishImages = {
  hello: '/personas/big-fish/hello.png',
  meal: '/personas/big-fish/meal.png',
  working: '/personas/big-fish/working.png',
  sleep: '/personas/big-fish/sleep.png',
  planning: '/personas/big-fish/planning.png',
  start: '/personas/big-fish/start.png',
  happy: '/personas/big-fish/happy.png',
} as const;

export type BigFishMood = keyof typeof bigFishImages;
