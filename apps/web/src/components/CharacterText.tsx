import { splitStickers, stickerResources } from '../domain/stickers';
import { Fragment } from 'react';

export function CharacterText({ content }: { content: string }) {
  return <div className="character-text">{splitStickers(content).map((part, index) =>
    'text' in part ? <Fragment key={index}>{part.text}</Fragment> :
      <img key={index} className="character-sticker" src={stickerResources[part.sticker]} alt={`表情包：${part.sticker}`} loading="lazy" />,
  )}</div>;
}
