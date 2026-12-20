import type { ReactNode } from 'react';
import { bigFishImages, type BigFishMood } from '../theme';

export function BigFishAvatar({ className = '' }: { className?: string }) {
  return <span className={`big-fish-avatar ${className}`} aria-hidden="true"><img src={bigFishImages.hello} alt="" /></span>;
}

export function BigFishCompanion({ mood = 'hello', children }: { mood?: BigFishMood; children: ReactNode }) {
  return <aside className="big-fish-companion" aria-label="大肥鱼陪伴" data-mood={mood}>
    <div><span>大肥鱼</span><p>{children}</p></div>
    <img src={bigFishImages[mood]} alt="" decoding="async" />
  </aside>;
}
