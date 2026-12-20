import { useLayoutEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { AppDialog } from './AppDialog';

const native = registerPlugin<{ share(data: { png: string }): Promise<void> }>('DiaryShare');
type Cover = { day: string; title: string; content: string };

function paint(canvas: HTMLCanvasElement, { day, title, content }: Cover) {
  const c = canvas.getContext('2d')!;
  const text = title + content;
  const night = /疲|休息|睡|很累|晚安|夜/.test(text);
  const run = /健身|运动|跑步|骑行/.test(text);
  const book = /学习|阅读|书|复习/.test(text);
  const ink = night ? '#fff3d4' : '#233f46';
  const seed = Number(day.replaceAll('-', '')) || 1;
  const sky = c.createLinearGradient(0, 0, 0, 1060);
  sky.addColorStop(0, night ? '#172650' : run ? '#ffb18e' : '#96cfc9');
  sky.addColorStop(1, night ? '#a390b8' : '#fff1c9');
  c.fillStyle = sky;
  c.fillRect(0, 0, 1080, 1350);
  function disk(x: number, y: number, r: number, color: string) {
    c.fillStyle = color;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }
  function shape(path: string, color: string) {
    c.fillStyle = color; c.fill(new Path2D(path));
  }
  disk(670 + seed % 180, 550, night ? 89 : 155, '#fff3cd');
  for (let i = 1; i < 68; i++) {
    disk((i * 397 + seed) % 1080, 335 + (i * 271 % 412), i % 4 + 1, '#fff9dcaa');
  }
  shape('M0 720 Q200 510 465 730 T1080 625 V1350 H0Z', night ? '#535789' : '#79a799');
  shape('M0 865 Q280 825 510 745 T1080 830 V1350 H0Z', night ? '#353d69' : '#397574');
  shape('M0 890 Q530 840 1080 925 V1350 H0Z', '#173f49');
  if (run) {
    shape('M710 808 C70 887 1010 986 42 1350 H618 C1190 935 207 898 744 808Z', '#efb78b');
  } else if (book) {
    shape('M110 945 Q320 880 540 1020 Q760 880 970 945 L930 1180 Q720 1130 540 1240 Q360 1130 150 1180Z', '#f9e5bb');
    shape('M540 1020 Q760 880 970 945 L930 1180 Q720 1130 540 1240Z', '#fff6db');
    shape('M680 972 L680 1130 L709 1106 L735 1120 L735 952Z', '#dc7258');
  } else {
    for (let i = 0; i < 30; i++) {
      c.fillStyle = '#aadfd955'; c.fillRect(i * 179 % 1040, 952 + i * 47 % 380, 36 + i % 6 * 20, 4);
    }
    shape('M380 1120 H710 L625 1190 H467Z M540 910 L540 1100 H397Z', '#fff0cc');
    shape('M555 953 L555 1100 H684Z', '#f59168');
  }
  c.fillStyle = ink;
  c.font = '32px sans-serif'; c.fillText(day.replaceAll('-', '  /  '), 82, 112);
  c.font = 'bold 74px serif';
  c.fillText(title.trim() || '今日手记', 78, 248, 920);
}

export function DiaryCover({ day, title, content }: Cover) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    if (ref.current) paint(ref.current, { day, title, content });
  }, [day, title, content, open]);
  async function save() {
    try {
      const url = ref.current!.toDataURL('image/png');
      if (Capacitor.getPlatform() === 'android') {
        await native.share({ png: url.split(',')[1] });
      } else {
        const link = document.createElement('a');
        link.href = url; link.download = '小记忆-' + day + '.png'; link.click();
      }
    } catch { setError('未能导出封面，请重试。'); }
  }
  const art = <canvas ref={ref} width={1080} height={1350} aria-label="今日插画"
    style={{ display: 'block', width: open ? 'min(100%, 42dvh)' : 32, height: 'auto', borderRadius: 6, margin: 'auto' }} />;
  return open ? <AppDialog title="今日封面" onClose={() => setOpen(false)}>
    {art}
    <p>仅导出图中内容。分享前请检查标题，可返回修改。</p>
    <button type="button" className="button primary" onClick={() => void save()}>
      {Capacitor.getPlatform() === 'android' ? '分享插画' : '保存插画'}
    </button>
    {error && <p role="alert">{error}</p>}
  </AppDialog> : <button type="button" className="button secondary" style={{ height: 'auto', padding: 8 }}
    onClick={() => { setError(''); setOpen(true); }}>{art}查看今日封面</button>;
}
