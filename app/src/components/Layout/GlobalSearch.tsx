import React, { useRef, useEffect, useState } from 'react';
import { Modal, ModalContent, ModalBody, Input, Button, Divider } from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { useTranslation } from 'react-i18next';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { AiStore } from '@/store/aiStore';
import { observer } from 'mobx-react-lite';
import { api } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { Note, ResourceType } from '@shared/lib/types';
import { ScrollArea } from '../Common/ScrollArea';
import { ResourceItemPreview } from '@/components/BlinkoResource/ResourceItem';
import { allSettings } from '@/pages/settings';
import { BlinkoCard } from '../BlinkoCard';
import { ConvertTypeButton } from '../BlinkoCard/cardFooter';
import { LoadingAndEmpty } from '../Common/LoadingAndEmpty';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import { downloadFromLink } from '@/lib/tauriHelper';


interface GlobalSearchProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

// Text highlighting component
const HighlightText = ({ text, searchTerm }: { text: string; searchTerm: string }) => {
  if (!searchTerm || !text) return <span>{text}</span>;

  // Clean search term (remove @ and # prefixes)
  const cleanSearchTerm = searchTerm.replace(/^[@#]/, '').trim();
  if (!cleanSearchTerm) return <span>{text}</span>;

  // Escape special regex characters
  const escapedSearchTerm = cleanSearchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Create regex for case-insensitive matching
  const regex = new RegExp(`(${escapedSearchTerm})`, 'gi');

  // Split text into parts
  const parts = text.split(regex);

  return (
    <span>
      {parts.map((part, index) => {
        // Check if this part matches the search term (case insensitive)
        const isMatch = regex.test(part);
        regex.lastIndex = 0; // Reset regex for next test

        return isMatch ? (
          <mark
            key={index}
            className="bg-yellow-200 dark:bg-yellow-800 text-black dark:text-white px-1 rounded-sm"
          >
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        );
      })}
    </span>
  );
};

export const GlobalSearch = observer(({ isOpen, onOpenChange }: GlobalSearchProps) => {
  const { t } = useTranslation();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const blinkoStore = RootStore.Get(BlinkoStore);
  const aiStore = RootStore.Get(AiStore);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState(searchParams.get('searchText') || '');
  const [searchResults, setResults] = useState<{
    notes: Note[]; resources: ResourceType[]; settings: typeof allSettings;
  }>({ notes: [], resources: [], settings: [] });
  const [isSearching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const hasModel = !!blinkoStore.config.value?.mainModelId;
  const isAiQuestion = hasModel && searchQuery.startsWith('@');
  const query = searchQuery.trim();
  const hasResults = !!(searchResults.notes.length || searchResults.resources.length || searchResults.settings.length);

  useEffect(() => {
    setFailed(false);
    setResults({ notes: [], resources: [], settings: [] });
    if (!query || isAiQuestion) {
      setSearching(false);
      return;
    }
    setSearching(true);
    let current = true;
    const timer = window.setTimeout(async () => {
      const [notes, resources] = await Promise.allSettled([
        api.notes.list.mutate({ page: 1, size: 20, type: -1, searchText: query, isArchived: null }),
        api.attachments.list.query({ page: 1, size: 20, searchText: query.replace(/^#/, '') }),
      ]);
      if (!current) return;
      const term = query.toLowerCase();
      const settings = allSettings.filter(item => item.key !== 'all' &&
        [item.title, t(item.title), ...item.keywords || []].some(text => text.toLowerCase().includes(term))).slice(0, 5);
      setResults({
        notes: notes.status === 'fulfilled' ? notes.value : [],
        resources: resources.status === 'fulfilled' ? resources.value.filter(item => item.name !== '.folder') : [],
        settings,
      });
      setFailed(notes.status === 'rejected');
      setSearching(false);
    }, 240);
    return () => { current = false; window.clearTimeout(timer); };
  }, [query, isAiQuestion, t]);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onOpenChange(false);
      return;
    }
    if (event.key !== 'Enter' || !query) return;
    event.preventDefault();
    if (isAiQuestion) {
      const question = query.slice(1).trim();
      if (!question) return;
      aiStore.newChatWithSuggestion(question);
      navigate('/ai');
    } else {
      navigate('/?path=all&searchText=' + encodeURIComponent(query));
    }
    onOpenChange(false);
  };

  const navigateToNote = (note: Note) => {
    navigate(`/detail?id=${note.id}`);
    onOpenChange(false);
  };

  const navigateToResource = (resource: ResourceType) => {
    //download
    downloadFromLink(getBlinkoEndpoint(resource.path));
    onOpenChange(false);
  };

  const navigateToSetting = (settingKey: string) => {
    navigate(`/settings?section=${settingKey}`);
    onOpenChange(false);
  };

  const renderNoteItem = (note: Note) => (
    <div key={note.id} className="flex gap-2 items-center p-2 hover:bg-default-100 rounded-md transition-colors">
      <button type="button"
        className="text-sm truncate w-full text-left cursor-pointer"
        onClick={() => navigateToNote(note)}
      >
        <HighlightText text={note?.content?.substring(0, 60) || t('no-content')} searchTerm={searchQuery} />
      </button>
      <div className="ml-auto hidden md:block" onClick={(e) => e.stopPropagation()}>
        <ConvertTypeButton
          blinkoItem={note}
          tooltipPlacement="right"
          toolTipClassNames={{
            base: 'bg-content1 border border-default-200 shadow-lg',
            content: 'p-0',
          }}
          tooltip={
            <div className="max-w-[400px] p-0 rounded-2xl bg-transparent">
              <BlinkoCard blinkoItem={note} withoutHoverAnimation withoutBoxShadow className='!border-none' />
            </div>
          }
        />
      </div>
    </div>
  );

  const renderResourceItem = (resource: ResourceType) => (
    <div key={resource.id} className="hover:bg-default-100 rounded-md cursor-pointer transition-colors" onClick={() => navigateToResource(resource)}>
      <ResourceItemPreview item={resource} onClick={() => navigateToResource(resource)} showExtraInfo={true} showAssociationIcon={true} className="hover:bg-transparent" />
    </div>
  );

  const renderSettingItem = (setting: any) => (
    <div key={setting.key} className="flex gap-2 items-center p-2 hover:bg-default-100 rounded-md cursor-pointer transition-colors" onClick={() => navigateToSetting(setting.key)}>
      <div className="p-2 rounded-md bg-warning-50">
        <Icon icon={setting.icon} className="text-warning" />
      </div>
      <div className="flex-1 overflow-hidden">
        <div className="font-medium text-sm truncate">{t(setting.title)}</div>
        <div className="text-xs text-default-500 truncate">{t('settings')}</div>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      placement="top"
      motionProps={{
        variants: {
          enter: {
            y: 0,
            opacity: 1,
            transition: { type: 'spring', bounce: 0.5, duration: 0.6, },
          },
          exit: {
            y: -20,
            opacity: 0,
            transition: { type: 'spring', bounce: 0.5, duration: 0.3, },
          },
        }
      }}
      classNames={{
        base: 'max-w-2xl mx-auto mt-10',
      }}
    >
      <ModalContent>
        <ModalBody className="py-4">
          <div className="flex flex-col gap-3">
            {/* Search Input */}
            <Input
              ref={searchInputRef}
              aria-label="global-search"
              className={cn("mt-4", {
                'input-highlight': isAiQuestion,
              })}
              placeholder={hasModel ? t('search-or-ask-ai') : t('search-notes')}
              value={searchQuery}
              onChange={(e) => {
                const value = e.target.value;
                setSearchQuery(value);
              }}
              autoFocus
              onKeyDown={handleKeyDown}
              startContent={
                <Icon
                  className=""
                  icon={
                    isAiQuestion
                      ? 'hugeicons:ai-beautify'
                      : 'lets-icons:search'
                  }
                  width="24"
                  height="24"
                />
              }
              endContent={
                <div className="flex items-center gap-1">
                  {searchQuery && (
                    <Button
                      isIconOnly
                      variant="light"
                      size="sm"
                      onPress={() => setSearchQuery('')}
                      className="hover:text-danger transition-colors"
                    >
                      <Icon icon="ph:x-bold" width="16" height="16" />
                    </Button>
                  )}
                  {hasModel && <Button
                    isIconOnly variant="light" size="sm" aria-label={t('to-ask-ai')}
                    onPress={() => {
                      setSearchQuery(isAiQuestion ? searchQuery.slice(1) : '@' + searchQuery);
                      searchInputRef.current?.focus();
                    }}
                    className={cn('hover:text-primary transition-colors', isAiQuestion && 'text-primary')}
                  >
                    <Icon icon={isAiQuestion ? 'lets-icons:search' : 'hugeicons:ai-beautify'} width="20" height="20" />
                  </Button>}
                </div>
              }
            />

            {/* Search Results */}
            {query && !isAiQuestion && (
              <div className="mt-2">
                <LoadingAndEmpty isLoading={isSearching} isEmpty={!isSearching && !hasResults} isAbsolute={false}
                  emptyMessage={failed ? t('operation-failed') : t('no-matching-notes')} />
                <ScrollArea className="max-h-[min(48dvh,400px)]" onBottom={() => { }}>
                  <div className="flex flex-col gap-3 px-1">
                    {/* Notes section - only show if not in tag search mode */}
                    {searchResults.notes.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center">
                            <Icon icon="hugeicons:sticky-note-02" className="h-4 w-4 mr-2 text-primary" />
                            <h3 className="text-sm font-medium text-default-700">{t('note')}</h3>
                          </div>
                        </div>
                        <div className="flex flex-col">{searchResults.notes.map(renderNoteItem)}</div>
                      </div>
                    )}

                    {/* Resources section - only show if not in tag search mode */}
                    {searchResults.resources.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <Divider className="my-2" />
                        <div className="flex items-center justify-between">
                          <div className="flex items-center">
                            <Icon icon="mingcute:folder-line" className="h-4 w-4 mr-2 text-success" />
                            <h3 className="text-sm font-medium text-default-700">{t('resources')}</h3>
                          </div>
                        </div>
                        <div className="flex flex-col">{searchResults.resources.map(renderResourceItem)}</div>
                      </div>
                    )}

                    {/* Settings section - only show if not in tag search mode */}
                    {searchResults.settings.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <Divider className="my-2" />
                        <div className="flex items-center justify-between">
                          <div className="flex items-center">
                            <Icon icon="tabler:settings" className="mr-2 text-warning" />
                            <h3 className="text-sm font-medium text-default-700">{t('settings')}</h3>
                          </div>
                        </div>
                        <div className="flex flex-col">{searchResults.settings.map(renderSettingItem)}</div>
                      </div>
                    )}
                  </div>
                </ScrollArea>
              </div>
            )}

            <div className="text-xs text-default-500">
              {isAiQuestion ? t('to-ask-ai') : t('search-enter')}
            </div>
          </div>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
});
