import { bigFishImages } from '../theme';

export const stickerResources = bigFishImages;
export type StickerPart = { text: string } | { sticker: keyof typeof stickerResources };

export function splitStickers(content: string): StickerPart[] {
  const result: StickerPart[] = [];
  let offset = 0;
  let count = 0;
  for (const match of content.matchAll(/\[\[sticker:([a-z]+)\]\]/g)) {
    result.push({ text: content.slice(offset, match.index) });
    if (Object.hasOwn(stickerResources, match[1]) && count < 2) {
      result.push({ sticker: match[1] as keyof typeof stickerResources });
      count++;
    }
    offset = match.index + match[0].length;
  }
  result.push({ text: content.slice(offset) });
  return result;
}
