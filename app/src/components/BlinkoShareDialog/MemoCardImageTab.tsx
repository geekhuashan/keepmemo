import React, { useEffect, useMemo, useState } from 'react';
import { Button, Switch } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Common/Iconify/icons';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import dayjs from '@/lib/dayjs';
import type { Note } from '@shared/lib/types';

type CardThemeKey = 'paper' | 'sage' | 'pine';

interface ThemePalette {
  labelKey: string;
  fallbackLabel: string;
  outerBg: string;
  cardBg: string;
  cardBorder: string;
  ink: string;
  muted: string;
  accent: string;
  tagBg: string;
  tagInk: string;
}

const THEMES: Record<CardThemeKey, ThemePalette> = {
  paper: {
    labelKey: 'share-theme-paper',
    fallbackLabel: '素白',
    outerBg: '#F4F5F4',
    cardBg: '#FFFFFF',
    cardBorder: '#E5E9E7',
    ink: '#222826',
    muted: '#7A8480',
    accent: '#16875F',
    tagBg: '#EDF6F2',
    tagInk: '#16875F',
  },
  sage: {
    labelKey: 'share-theme-sage',
    fallbackLabel: '浮墨绿',
    outerBg: '#E7F1EC',
    cardBg: '#FAFDFB',
    cardBorder: '#CFE3D9',
    ink: '#1C2B25',
    muted: '#61756C',
    accent: '#16875F',
    tagBg: '#E3F2EB',
    tagInk: '#147A55',
  },
  pine: {
    labelKey: 'share-theme-pine',
    fallbackLabel: '夜读',
    outerBg: '#141918',
    cardBg: '#1E2422',
    cardBorder: '#2F3835',
    ink: '#ECF1EF',
    muted: '#8D9994',
    accent: '#57CB9B',
    tagBg: '#25352E',
    tagInk: '#6AD4A8',
  },
};

function cleanMarkdownLines(raw: string, hideTags: boolean): { lines: string[]; tags: string[] } {
  const extractedTags: string[] = [];
  const tagRegex = /(?:^|\s)(#[^\s#]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(raw)) !== null) {
    if (match[1] && !extractedTags.includes(match[1])) {
      extractedTags.push(match[1]);
    }
  }

  let processed = raw.replace(/\r\n/g, '\n');
  if (hideTags) {
    processed = processed.replace(/(^|\s)#[^\s#]+/g, '$1');
  }
  processed = processed
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');

  const rawLines = processed.split('\n').map(line => {
    const trimmed = line.trim();
    if (/^[*-]\s+\[[xX]\]\s+/.test(trimmed)) {
      return '☑ ' + trimmed.replace(/^[*-]\s+\[[xX]\]\s+/, '');
    }
    if (/^[*-]\s+\[\s\]\s+/.test(trimmed)) {
      return '☐ ' + trimmed.replace(/^[*-]\s+\[\s\]\s+/, '');
    }
    if (/^[*-]\s+/.test(trimmed)) {
      return '• ' + trimmed.replace(/^[*-]\s+/, '');
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      return trimmed.replace(/^#{1,6}\s+/, '');
    }
    return line.replace(/^\s+|\s+$/g, '');
  });

  // Collapse consecutive blank lines to at most 1
  const lines: string[] = [];
  for (const line of rawLines) {
    if (!line && (lines.length === 0 || lines[lines.length - 1] === '')) continue;
    lines.push(line);
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  return { lines, tags: hideTags ? [] : extractedTags };
}

function wrapParagraph(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  if (!text) return [''];
  const wrapped: string[] = [];
  let current = '';
  for (const ch of Array.from(text)) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      wrapped.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) wrapped.push(current);
  return wrapped;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const MemoCardImageTab: React.FC<{ note: Note | null }> = ({ note }) => {
  const { t } = useTranslation();
  const [themeKey, setThemeKey] = useState<CardThemeKey>('paper');
  const [hideTags, setHideTags] = useState(true);
  const [dataUrl, setDataUrl] = useState<string>('');
  const [blobData, setBlobData] = useState<Blob | null>(null);

  const rawContent = note?.content || '';
  const createdLabel = useMemo(() => {
    const dt = note?.createdAt ? dayjs(note.createdAt) : dayjs();
    return dt.format('YYYY · MM · DD  HH:mm');
  }, [note?.createdAt]);

  useEffect(() => {
    const palette = THEMES[themeKey];
    const scale = 2.5;
    const width = 540;
    const outerPad = 32;
    const cardPadX = 34;
    const cardPadTop = 32;
    const cardPadBottom = 26;
    const contentWidth = width - outerPad * 2 - cardPadX * 2;
    const fontStack = '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif';

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');
    if (!mctx) return;

    mctx.font = `400 17px ${fontStack}`;
    const { lines: rawLines } = cleanMarkdownLines(rawContent, hideTags);
    const displayLines: string[] = [];
    for (const paragraph of (rawLines.length ? rawLines : [t('no-content')])) {
      if (paragraph === '') {
        displayLines.push('');
      } else {
        displayLines.push(...wrapParagraph(mctx, paragraph, contentWidth));
      }
    }

    const lineHeight = 30;
    const blankGap = 14;
    let textHeight = 0;
    for (const line of displayLines) {
      textHeight += line === '' ? blankGap : lineHeight;
    }

    const headerHeight = 34;
    const footerHeight = 44;
    const cardHeight = Math.max(190, cardPadTop + headerHeight + textHeight + footerHeight + cardPadBottom);
    const height = cardHeight + outerPad * 2;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);

    // Outer canvas background
    ctx.fillStyle = palette.outerBg;
    ctx.fillRect(0, 0, width, height);

    // Card surface
    const cardX = outerPad;
    const cardY = outerPad;
    const cardW = width - outerPad * 2;
    ctx.save();
    ctx.shadowColor = themeKey === 'pine' ? 'rgba(0, 0, 0, 0.28)' : 'rgba(22, 46, 35, 0.06)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardHeight, 18);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.restore();

    drawRoundedRect(ctx, cardX, cardY, cardW, cardHeight, 18);
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Accent bar + timestamp
    const innerX = cardX + cardPadX;
    let cursorY = cardY + cardPadTop;
    drawRoundedRect(ctx, innerX, cursorY + 2, 18, 3.5, 2);
    ctx.fillStyle = palette.accent;
    ctx.fill();

    ctx.font = `500 12.5px ${fontStack}`;
    ctx.fillStyle = palette.muted;
    ctx.textBaseline = 'top';
    ctx.fillText(createdLabel, innerX, cursorY + 14);
    cursorY += headerHeight + 10;

    // Body text
    ctx.font = `400 17px ${fontStack}`;
    ctx.fillStyle = palette.ink;
    for (const line of displayLines) {
      if (line === '') {
        cursorY += blankGap;
        continue;
      }
      ctx.fillText(line, innerX, cursorY);
      cursorY += lineHeight;
    }

    // Subtle divider & brand mark
    const footerY = cardY + cardHeight - cardPadBottom - 16;
    ctx.beginPath();
    ctx.moveTo(innerX, footerY - 12);
    ctx.lineTo(cardX + cardW - cardPadX, footerY - 12);
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 0.75;
    ctx.stroke();

    ctx.font = `500 12px ${fontStack}`;
    ctx.fillStyle = palette.muted;
    ctx.fillText('先记着 · KeepMemo', innerX, footerY);

    setDataUrl(canvas.toDataURL('image/png'));
    canvas.toBlob(blob => setBlobData(blob), 'image/png');
  }, [rawContent, createdLabel, themeKey, hideTags, t]);

  const handleCopyImage = async () => {
    const toast = RootStore.Get(ToastPlugin);
    try {
      if (!blobData || !navigator.clipboard?.write) {
        throw new Error('Clipboard image API unavailable');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobData })]);
      toast.success(t('share-card-copied', '卡片图片已复制'));
    } catch {
      toast.error(t('share-card-copy-fallback', '当前环境不支持直接复制图片，请点击下载保存'));
    }
  };

  const handleDownloadImage = () => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    const stamp = note?.createdAt ? dayjs(note.createdAt).format('YYYYMMDD-HHmm') : dayjs().format('YYYYMMDD-HHmm');
    link.download = `keepmemo-${stamp}.png`;
    link.href = dataUrl;
    link.click();
  };

  return (
    <div className="flex flex-col gap-3 mt-1">
      <div className="rounded-xl overflow-hidden border border-border/80 bg-secondbackground flex items-center justify-center p-2 max-h-[52dvh] overflow-y-auto">
        {dataUrl && (
          <img
            src={dataUrl}
            alt={t('share-card', '分享卡片')}
            className="w-full max-w-[380px] h-auto rounded-lg"
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-1.5">
          {(Object.keys(THEMES) as CardThemeKey[]).map(key => {
            const item = THEMES[key];
            const active = themeKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setThemeKey(key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                  active ? 'border-primary text-primary bg-primary/10' : 'border-border text-desc hover:bg-hover'
                }`}
              >
                {t(item.labelKey, item.fallbackLabel)}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-2 text-xs text-desc cursor-pointer select-none">
          <span>{t('hide-tags', '隐藏标签')}</span>
          <Switch size="sm" isSelected={hideTags} onValueChange={setHideTags} />
        </label>
      </div>

      <div className="flex items-center gap-2 mt-1">
        <Button variant="flat" className="flex-1" startContent={<Icon icon="tabler:download" width={18} height={18} />} onPress={handleDownloadImage}>
          {t('download-image', '保存图片')}
        </Button>
        <Button color="primary" className="flex-1" startContent={<Icon icon="tabler:copy" width={18} height={18} />} onPress={handleCopyImage}>
          {t('copy-image', '复制图片')}
        </Button>
      </div>
    </div>
  );
};
