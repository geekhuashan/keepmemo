import { Input, Popover, PopoverContent, PopoverTrigger } from '@heroui/react';
import { observer } from 'mobx-react-lite';
import { BlinkoStore } from '@/store/blinkoStore';
import { RootStore } from '@/store';
import { ScrollArea } from '../ScrollArea';
import { IconButton } from '../Editor/Toolbar/IconButton';
import { useState, useEffect } from 'react';
import { getDisplayTime } from '@/lib/helper';
import { notePreview } from '@/lib/notePreview';
import { useTranslation } from 'react-i18next';

interface Props {
  iconButton?: React.ReactNode;
  onSelect: (item: any) => void;
  blackList?: number[];
  tooltip?: string;
  autoClose?: boolean;
}

export const BlinkoSelectNote = observer(({ iconButton, onSelect, blackList = [], tooltip = 'reference', autoClose = true }: Props) => {
  const blinko = RootStore.Get(BlinkoStore);
  const [isOpen, setIsOpen] = useState(false);
  const { t } = useTranslation();

  const defaultIconButton = <IconButton tooltip={t(tooltip)} icon="ph:link" />;

  const [query, setQuery] = useState('');
  const list = blinko.referenceSearchList;
  useEffect(() => {
    if (!isOpen) return;
    list.reset();
    const timer = window.setTimeout(() => {
      list.resetAndCall({ searchText: query.trim() });
    }, query ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, query, list]);

  return (
    <Popover
      placement="bottom"
      disableAnimation
      isOpen={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        if (open) setQuery('');
      }}
    >
      <PopoverTrigger>
        <div>{iconButton || defaultIconButton}</div>
      </PopoverTrigger>
      <PopoverContent className="flex flex-col w-[min(320px,90vw)] p-2">
        <Input value={query} onValueChange={setQuery} type="search" autoFocus size="sm"
          aria-label={t('search-notes')} placeholder={t('search-notes')} className="w-full mb-1" />
        <ScrollArea
          className="max-h-[min(400px,40dvh)] w-full flex flex-col gap-1"
          onBottom={() => {
            list.callNextPage({ searchText: query.trim() });
          }}
        >
          {list.isEmpty && list.isLoadAll && <p className="text-sm text-desc p-2">{t('no-matching-notes')}</p>}
          {list.value?.map((item) => (
            <button type="button" key={item.id} disabled={blackList.includes(item.id)}
              className={`flex flex-col text-left w-full bg-background hover:bg-hover rounded-md cursor-pointer p-1
                ${blackList.includes(item.id) ? 'opacity-50 pointer-events-none' : ''}`}
              onClick={() => {
                if (!blackList.includes(item.id)) {
                  if (autoClose) {
                    setIsOpen(false);
                  }
                  onSelect(item);
                }
              }}
            >
              <div className="flex flex-col w-full p-1">
                <div className="text-xs text-desc">{getDisplayTime(item.createdAt, item.updatedAt)}</div>
                <div className="text-sm line-clamp-2 break-words">{notePreview(item.content) || t('no-content')}</div>
              </div>
            </button>
          ))}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
});
