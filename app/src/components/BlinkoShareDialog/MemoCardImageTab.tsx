import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Switch } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { QRCodeCanvas } from 'qrcode.react';
import { Icon } from '@/components/Common/Iconify/icons';
import { RootStore } from '@/store';
import { UserStore } from '@/store/user';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import dayjs from '@/lib/dayjs';
import type { Note } from '@shared/lib/types';

type CardThemeKey = 'paper' | 'mint' | 'warm' | 'night';

interface ThemePalette {
  label: string;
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
    label: 'share-theme-paper',
    outerBg: '#F4F6F8',
    cardBg: '#FFFFFF',
    cardBorder: '#ECEFEF',
    ink: '#2E3130',
    muted: '#949B98',
    accent: '#30CF79',
    tagBg: '#EFF4FF',
    tagInk: '#4D75CF',
  },
  mint: {
    label: 'share-theme-sage',
    outerBg: '#E6F9EE',
    cardBg: '#FFFFFF',
    cardBorder: '#CFF0DD',
    ink: '#23322A',
    muted: '#738C7F',
    accent: '#30CF79',
    tagBg: '#EAFBF1',
    tagInk: '#189F59',
  },
  warm: {
    label: 'share-theme-warm',
    outerBg: '#F6F1E9',
    cardBg: '#FFFDF9',
    cardBorder: '#EAE1D3',
    ink: '#362F28',
    muted: '#9B8E80',
    accent: '#C98B45',
    tagBg: '#F7EFE4',
    tagInk: '#A36B2C',
  },
  night: {
    label: 'share-theme-pine',
    outerBg: '#121514',
    cardBg: '#1C201E',
    cardBorder: '#2C3330',
    ink: '#EAF0ED',
    muted: '#828D87',
    accent: '#30CF79',
    tagBg: '#203329',
    tagInk: '#48DB8C',
  },
};

function cleanMarkdownLines(raw: string, hideTags: boolean): { lines: string[]; tags: string[]; charCount: number } {
  const extractedTags: string[] = [];
  const tagRegex = /(?:^|\s)(#[^\s#]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(raw)) !== null) {
    if (match[1] && !extractedTags.includes(match[1])) {
      extractedTags.push(match[1]);
    }
  }

  let processed = raw.replace(/\r\n/g, '\n');
  // Always strip inline tags from body text; when !hideTags we draw clean tag pills below
  processed = processed.replace(/(^|\s)#[^\s#]+/g, '$1');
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

  const lines: string[] = [];
  for (const line of rawLines) {
    if (!line && (lines.length === 0 || lines[lines.length - 1] === '')) continue;
    lines.push(line);
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  const plainText = lines.join('').replace(/\s+/g, '');
  return { lines, tags: hideTags ? [] : extractedTags, charCount: plainText.length };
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
  const user = RootStore.Get(UserStore);
  const [themeKey, setThemeKey] = useState<CardThemeKey>('paper');
  const [hideTags, setHideTags] = useState(false);
  const [showQr, setShowQr] = useState(true);
  const [dataUrl, setDataUrl] = useState<string>('');
  const [blobData, setBlobData] = useState<Blob | null>(null);
  const [mark, setMark] = useState<HTMLImageElement | null>();
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  const rawContent = note?.content || '';
  const authorName = user.nickname || user.name || 'KeepMemo';
  const qrUrl = useMemo(() => {
    if (note?.isShare && note?.shareEncryptedUrl) {
      return `${window.location.origin}/share/${note.shareEncryptedUrl}`;
    }
    const base = getBlinkoEndpoint('/') || window.location.origin;
    return base.replace(/\/+$/, '');
  }, [note?.isShare, note?.shareEncryptedUrl]);

  const createdLabel = useMemo(() => {
    const dt = note?.createdAt ? dayjs(note.createdAt) : dayjs();
    return dt.format('YYYY/MM/DD HH:mm');
  }, [note?.createdAt]);

  const canNativeShare = useMemo(() => {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  }, []);

  useEffect(() => {
    // Render with the local mark, or fall back to text if the asset is unavailable.
    if (mark === undefined) return;
    const palette = THEMES[themeKey];
    const scale = 2.6;
    const width = 540;
    const outerPad = 30;
    const cardPadX = 36;
    const cardPadTop = 34;
    const cardPadBottom = 28;
    const contentWidth = width - outerPad * 2 - cardPadX * 2;
    const fontStack = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');
    if (!mctx) return;

    mctx.font = `400 17px ${fontStack}`;
    const { lines: rawLines, tags, charCount } = cleanMarkdownLines(rawContent, hideTags);
    const displayLines: string[] = [];
    for (const paragraph of rawLines.length ? rawLines : [t('no-content')]) {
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

    const tagsRowHeight = tags.length > 0 ? 36 : 0;
    const headerHeight = 36;
    const footerHeight = showQr ? 68 : 44;
    const cardHeight = Math.max(210, cardPadTop + headerHeight + textHeight + tagsRowHeight + footerHeight + cardPadBottom);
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
    ctx.shadowColor = themeKey === 'night' ? 'rgba(0, 0, 0, 0.34)' : 'rgba(16, 36, 26, 0.06)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardHeight, 16);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.restore();

    drawRoundedRect(ctx, cardX, cardY, cardW, cardHeight, 16);
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Accent bar and timestamp
    const innerX = cardX + cardPadX;
    let cursorY = cardY + cardPadTop;
    drawRoundedRect(ctx, innerX, cursorY, 22, 4, 2);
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

    // Optional tag pills
    if (tags.length > 0) {
      cursorY += 8;
      ctx.font = `500 12.5px ${fontStack}`;
      let pillX = innerX;
      for (const tag of tags.slice(0, 4)) {
        const textW = ctx.measureText(tag).width;
        const pillW = textW + 16;
        if (pillX + pillW > cardX + cardW - cardPadX) break;
        drawRoundedRect(ctx, pillX, cursorY, pillW, 24, 6);
        ctx.fillStyle = palette.tagBg;
        ctx.fill();
        ctx.fillStyle = palette.tagInk;
        ctx.fillText(tag, pillX + 8, cursorY + 5.5);
        pillX += pillW + 8;
      }
    }

    // Footer divider, author/brand signature & optional QR code
    const dividerY = cardY + cardHeight - cardPadBottom - (showQr ? 54 : 26);
    ctx.beginPath();
    ctx.moveTo(innerX, dividerY);
    ctx.lineTo(cardX + cardW - cardPadX, dividerY);
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 0.8;
    ctx.stroke();

    const markSize = showQr ? 34 : 19;
    const labelX = mark ? innerX + markSize + 9 : innerX;
    const labelWidth = innerX + contentWidth - labelX - (showQr ? 58 : 0);
    if (mark) ctx.drawImage(mark, innerX, dividerY + (showQr ? 14 : 9), markSize, markSize);
    if (showQr) {
      ctx.font = `600 13px ${fontStack}`;
      ctx.fillStyle = palette.ink;
      ctx.fillText(`@${authorName}`, labelX, dividerY + 14, labelWidth);

      ctx.font = `400 11.5px ${fontStack}`;
      ctx.fillStyle = palette.muted;
      ctx.fillText(t('share-card-credit', { charCount, defaultValue: 'KeepMemo' }), labelX, dividerY + 34, labelWidth);

      const qrCanvas = qrWrapRef.current?.querySelector('canvas');
      if (qrCanvas) {
        const qrSize = 44;
        const qrX = cardX + cardW - cardPadX - qrSize;
        const qrY = dividerY + 10;
        drawRoundedRect(ctx, qrX - 3, qrY - 3, qrSize + 6, qrSize + 6, 6);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
      }
    } else {
      ctx.font = `500 12px ${fontStack}`;
      ctx.fillStyle = palette.muted;
      ctx.fillText(`@${authorName} · KeepMemo`, labelX, dividerY + 12, labelWidth);
    }

    setDataUrl(canvas.toDataURL('image/png'));
    let active = true;
    canvas.toBlob(blob => { if (active) setBlobData(blob); }, 'image/png');
    return () => { active = false; };
  }, [rawContent, createdLabel, themeKey, hideTags, showQr, authorName, qrUrl, mark, t]);

  const handleCopyImage = async () => {
    const toast = RootStore.Get(ToastPlugin);
    try {
      if (!blobData || !navigator.clipboard?.write) {
        throw new Error('Clipboard image API unavailable');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobData })]);
      toast.success(t('share-card-copied', '卡片图片已复制'));
    } catch {
      toast.error(t('share-card-copy-fallback', '当前环境不支持直接复制，请点击保存或系统分享'));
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

  const handleNativeShare = async () => {
    if (!blobData) return;
    try {
      const stamp = note?.createdAt ? dayjs(note.createdAt).format('YYYYMMDD-HHmm') : dayjs().format('YYYYMMDD-HHmm');
      const file = new File([blobData], `keepmemo-${stamp}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: '先记着 · KeepMemo' });
        return;
      }
      handleDownloadImage();
    } catch {
      // user cancelled share sheet
    }
  };

  return (
    <div className="flex flex-col gap-3 mt-1">
      <div ref={qrWrapRef} className="hidden" aria-hidden="true">
        <img src="/logo.svg" alt="" onLoad={event => setMark(event.currentTarget)} onError={() => setMark(null)} />
        <QRCodeCanvas value={qrUrl} size={160} marginSize={1} level="M" bgColor="#FFFFFF" fgColor="#222222" />
      </div>

      <div className="keepmemo-share-preview">
        {dataUrl && (
          <img
            src={dataUrl}
            alt={t('share-card', '分享卡片')}
            className="mx-auto w-full max-w-[380px] h-auto"
          />
        )}
      </div>

      <div className="flex flex-col gap-3">
        <div className="keepmemo-share-themes">
          {(Object.keys(THEMES) as CardThemeKey[]).map(key => {
            const item = THEMES[key];
            const active = themeKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setThemeKey(key)}
                aria-pressed={active}
                title={t(item.label)}
                aria-label={t(item.label)}
                style={{ background: item.outerBg }}
              >
                <span style={{ background: item.cardBg, color: item.muted }}>
                  <i style={{ background: item.accent }} /><i /><i /><i />
                </span>
                {active && <Icon icon="tabler:check" width={16} height={16} />}
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-center gap-5">
          <label className="flex items-center gap-1.5 text-xs text-desc cursor-pointer select-none">
            <span>{t('memo-qr')}</span>
            <Switch size="sm" isSelected={showQr} onValueChange={setShowQr} />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-desc cursor-pointer select-none">
            <span>{t('hide-tags', '隐藏标签')}</span>
            <Switch size="sm" isSelected={hideTags} onValueChange={setHideTags} />
          </label>
        </div>
      </div>

      <div className="keepmemo-share-actions">
        <button type="button" onClick={handleDownloadImage}>
          <Icon icon="tabler:download" width={24} height={24} />
          {t('download-image', '保存图片')}
        </button>
        {canNativeShare && (
          <button type="button" onClick={handleNativeShare}>
            <Icon icon="tabler:share-2" width={24} height={24} />
            {t('memo-system-share')}
          </button>
        )}
        <button type="button" onClick={handleCopyImage}>
          <Icon icon="tabler:copy" width={24} height={24} />
          {t('copy-image', '复制图片')}
        </button>
      </div>
    </div>
  );
};
