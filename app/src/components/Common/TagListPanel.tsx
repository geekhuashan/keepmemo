import { useState } from "react";
import TreeView, { flattenTree } from "react-accessible-treeview";
import { observer } from "mobx-react-lite";
import { RootStore } from "@/store";
import { BlinkoStore } from "@/store/blinkoStore";
import { Icon } from '@/components/Common/Iconify/icons';
import { SideBarItem } from "../Layout";
import { Dropdown, DropdownTrigger, DropdownMenu, DropdownItem, Input, Button } from "@heroui/react";
import EmojiPicker, { EmojiStyle, Theme } from 'emoji-picker-react';
import { useTheme } from "next-themes";
import { ShowUpdateTagDialog } from "./UpdateTagPop";
import { api } from "@/lib/trpc";
import { PromiseCall } from "@/store/standard/PromiseState";
import { BaseStore } from "@/store/baseStore";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "usehooks-ts";
import { eventBus } from "@/lib/event";
import { DialogStore } from "@/store/module/Dialog";
import { AiStore } from "@/store/aiStore";
import { UserStore } from "@/store/user";
import { useNavigate, useSearchParams } from "react-router-dom";

const Emoji = ({ icon }: { icon: string }) => {
  return <span className="inline-flex w-[20px] h-[20px] items-center justify-center shrink-0 text-[15px] leading-none">
    {
      icon ? <>
        {
          // @ts-ignore
          icon?.includes(':') ?
            // @ts-ignore
            <Icon icon={icon} width="18" height="18" /> :
            icon
        }
      </> : <Icon icon="mingcute:hashtag-line" width="18" height="18" />
    }
  </span>
}

const ShowEmojiPicker = (element, theme) => {
  RootStore.Get(DialogStore).setData({
    isOpen: true,
    title: 'Emoji Picker',
    content: <div className='w-full'>
      <EmojiPicker width='100%' className='border-none' emojiStyle={EmojiStyle.NATIVE} theme={theme == 'dark' ? Theme.DARK : Theme.LIGHT} onEmojiClick={async e => {
        await PromiseCall(api.tags.updateTagIcon.mutate({ id: element.id, icon: e.emoji }))
        RootStore.Get(DialogStore).close()
      }} />
    </div>
  })
}

const CustomIcon = observer(({ onSubmit }: { onSubmit: (icon: string) => void }) => {
  const [icon, setIcon] = useState('')
  return <div className='w-full flex flex-col gap-2'>
    <Input
      label='Custom Icon'
      placeholder='Enter custom icon like "ri:star-smile-line"'
      value={icon}
      onValueChange={setIcon}
      description={<>
        Blinko use <a className="text-blue-500" href="https://icon-sets.iconify.design/" target="_blank">Iconify</a> for custom icon
      </>}
    />
    <div className="flex justify-end">
      <Button color="primary" onPress={() => { onSubmit(icon) }}>Submit</Button>
    </div>
  </div>
})

const ShowCustomIconPicker = (element, theme) => {
  RootStore.Get(DialogStore).setData({
    isOpen: true,
    title: 'Custom Icon',
    content: <CustomIcon onSubmit={async (icon) => {
      await PromiseCall(api.tags.updateTagIcon.mutate({ id: element.id, icon }))
      RootStore.Get(DialogStore).close()
    }} />
  })
}

export const TagListPanel = observer(() => {
  const blinko = RootStore.Get(BlinkoStore);
  const base = RootStore.Get(BaseStore);
  const user = RootStore.Get(UserStore);
  const { theme } = useTheme();
  const isPc = useMediaQuery('(min-width: 768px)')
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const pinStorageKey = `keepmemo:pinned-tags:${user.id || 'default'}`;
  const [pinnedIds, setPinnedIds] = useState<number[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(pinStorageKey) || '[]');
      return Array.isArray(parsed) ? parsed.filter((v): v is number => typeof v === 'number') : [];
    } catch {
      return [];
    }
  });
  const togglePinTag = (tagId: number) => {
    setPinnedIds(prev => {
      const next = prev.includes(tagId) ? prev.filter(id => id !== tagId) : [tagId, ...prev];
      try { localStorage.setItem(pinStorageKey, JSON.stringify(next)); } catch {}
      return next;
    });
  };
  const isSelected = (id) => {
    return blinko.noteListFilterConfig.tagId == id && (searchParams.get('path') == 'all' || !searchParams.get('path'))
  }
  const sortedRootTags = [...(blinko.tagList.value?.listTags || [])].sort((a: any, b: any) => {
    const aPin = pinnedIds.indexOf(Number(a.id));
    const bPin = pinnedIds.indexOf(Number(b.id));
    if (aPin !== -1 && bPin !== -1) return aPin - bPin;
    if (aPin !== -1) return -1;
    if (bPin !== -1) return 1;
    return 0;
  });
  return (
    <>
      <div className="keepmemo-tags-heading">{t('tags', 'Tags')}</div>
      <TreeView
        className="mb-4"
        data={flattenTree({
          name: "",
          children: sortedRootTags,
        })}
        aria-label="directory tree"
        togglableSelect
        clickAction="EXCLUSIVE_SELECT"
        onNodeSelect={(e) => {
        }}
        multiSelect={false}
        nodeRenderer={({
          element,
          isBranch,
          isExpanded,
          getNodeProps,
          level,
          handleSelect,
        }) => (
          <div {...getNodeProps()} style={{ paddingLeft: 20 * (level - 1) + 6 }} >
            <div aria-current={isSelected(element.id) ? 'page' : undefined}
              className={`${SideBarItem} relative group keepmemo-tag-row`}
              onClick={e => {
                if ((e.target as HTMLElement).closest('[data-tag-menu]')) return;
                //@ts-ignore
                base.currentRouter = blinko.allTagRouter
                if (!isPc) eventBus.emit('close-sidebar')
                navigate('/?path=all&tagId=' + element.id)
              }}
            >
              {isBranch ? (
                <div className="flex items-center justify-center w-[20px] h-[20px] shrink-0 tag-branch">
                  <div className="flex items-center justify-center group-hover:opacity-100 opacity-0 w-0 h-0 group-hover:w-[20px] group-hover:h-[20px] !transition-all" >
                    {isExpanded ?
                      <Icon icon="gravity-ui:caret-down" className="!transition-all" width="16" height="16" />
                      : <Icon icon="gravity-ui:caret-right" className="!transition-all" width="16" height="16" />
                    }
                  </div>
                  <div className="group-hover:opacity-0 opacity-100 w-[20px] flex items-center justify-center group-hover:w-0 !transition-all">
                    <Emoji icon={element.metadata?.icon as string} />
                  </div>
                </div>
              ) : (
                <Emoji icon={element.metadata?.icon as string} />
              )}

              <div className="truncate overflow-hidden whitespace-nowrap flex items-center gap-1.5" title={element.name}>
                <span>{element.name}</span>
                {pinnedIds.includes(Number(element.id)) && (
                  <Icon icon="tabler:pin-filled" width="12" height="12" className="text-primary/70 shrink-0" />
                )}
              </div>
              <Dropdown>
                <DropdownTrigger>
                  <div data-tag-menu className="ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100 keepmemo-tag-more">
                    <Icon icon="ri:more-fill" width="18" height="18" />
                  </div>
                </DropdownTrigger>
                <DropdownMenu aria-label="Static Actions">
                  <DropdownItem key="pinTag" onPress={() => togglePinTag(Number(element.id))}>
                    <div className="flex items-center gap-2">
                      <Icon icon="lets-icons:pin" width="18" height="18" />
                      {pinnedIds.includes(Number(element.id)) ? t('cancel-top') : t('top')}
                    </div>
                  </DropdownItem>
                  {
                    blinko.showAi ? <DropdownItem key="aiEmoji" onPress={async () => {
                      if (!isPc) {
                        eventBus.emit('close-sidebar')
                      }
                      await RootStore.Get(AiStore).autoEmoji.call(Number(element.id!), element.name)
                    }}>
                      <div className="flex items-center gap-2">
                        <Icon icon="ri:robot-line" width="20" height="20" />
                        {t('ai-emoji')}
                      </div>
                    </DropdownItem> : <></>
                  }
                  <DropdownItem key="customIcon" onPress={async () => {
                    if (!isPc) {
                      eventBus.emit('close-sidebar')
                    }
                    ShowCustomIconPicker(element, theme)
                  }}>
                    <div className="flex items-center gap-2">
                      <Icon icon="ri:star-smile-line" width="20" height="20" />
                      {t('custom-icon')}
                    </div>
                  </DropdownItem>
                  <DropdownItem key="updateIcon" onPress={async () => {
                    if (!isPc) {
                      eventBus.emit('close-sidebar')
                    }
                    ShowEmojiPicker(element, theme)
                  }}>
                    <div className="flex items-center gap-2">
                      <Icon icon="gg:smile" width="20" height="20" />
                      {t('update-tag-icon')}
                    </div>
                  </DropdownItem>
                  <DropdownItem key="Update" onPress={async () => {
                    if (!isPc) {
                      eventBus.emit('close-sidebar')
                    }
                    ShowUpdateTagDialog({
                      defaultValue: (element.metadata?.path! as string),
                      onSave: async (tagName) => {
                        await PromiseCall(api.tags.updateTagName.mutate({
                          id: element.id as number,
                          oldName: element.metadata?.path as string,
                          newName: tagName
                        }))
                        navigate('/?path=all')
                      }
                    })
                  }}  >
                    <div className="flex items-center gap-2">
                      <Icon icon="ic:outline-drive-file-rename-outline" width="20" height="20" />
                      {t('update-name')}
                    </div>
                  </DropdownItem>
                  <DropdownItem key="moveUp" onPress={async () => {
                    if (!isPc) {
                      eventBus.emit('close-sidebar')
                    }
                    const findSiblings = (tags: any[], targetId: number) => {
                      for (const tag of tags) {
                        if (tag.id === targetId) {
                          return tags;
                        }
                        if (tag.children) {
                          const result = findSiblings(tag.children, targetId);
                          if (result) return result;
                        }
                      }
                      return null;
                    };

                    const siblings = findSiblings(blinko.tagList.value?.listTags || [], element.id as number);
                    if (siblings) {
                      const currentIndex = siblings.findIndex(t => t.id === element.id);
                      if (currentIndex > 0 && siblings[currentIndex - 1]) {
                        const prevTag = siblings[currentIndex - 1];
                        await PromiseCall(api.tags.updateTagOrder.mutate({
                          id: element.id as number,
                          sortOrder: prevTag.sortOrder - 1
                        }));
                        await blinko.tagList.call();
                      }
                    }
                  }}>
                    <div className="flex items-center gap-2">
                      <Icon icon="icon-park-outline:up-one" width="20" height="20" />
                      {t('move-up')}
                    </div>
                  </DropdownItem>
                  <DropdownItem key="moveDown" onPress={async () => {
                    if (!isPc) {
                      eventBus.emit('close-sidebar')
                    }
                    const findSiblings = (tags: any[], targetId: number) => {
                      for (const tag of tags) {
                        if (tag.id === targetId) {
                          return tags;
                        }
                        if (tag.children) {
                          const result = findSiblings(tag.children, targetId);
                          if (result) return result;
                        }
                      }
                      return null;
                    };

                    const siblings = findSiblings(blinko.tagList.value?.listTags || [], element.id as number);
                    if (siblings) {
                      const currentIndex = siblings.findIndex(t => t.id === element.id);
                      if (currentIndex >= 0 && currentIndex < siblings.length - 1 && siblings[currentIndex + 1]) {
                        const nextTag = siblings[currentIndex + 1];
                        await PromiseCall(api.tags.updateTagOrder.mutate({
                          id: element.id as number,
                          sortOrder: nextTag.sortOrder + 1
                        }));
                        await blinko.tagList.call();
                      }
                    }
                  }}>
                    <div className="flex items-center gap-2">
                      <Icon className="rotate-180" icon="icon-park-outline:up-one" width="20" height="20" />
                      {t('move-down')}
                    </div>
                  </DropdownItem>
                  <DropdownItem key="deletetag" className="text-danger" color="danger" onPress={async () => {
                    PromiseCall(api.tags.deleteOnlyTag.mutate(({ id: element.id as number })))
                  }}>
                    <div className="flex items-center gap-2">
                      <Icon icon="hugeicons:delete-02" width="20" height="20" />
                      {t('delete-only-tag')}
                    </div>
                  </DropdownItem>
                  <DropdownItem key="delete" className="text-danger" color="danger" onPress={async () => {
                    PromiseCall(api.tags.deleteTagWithAllNote.mutate(({ id: element.id as number })))
                  }}>
                    <div className="flex items-center gap-2">
                      <Icon icon="hugeicons:delete-02" width="20" height="20" />
                      {t('delete-tag-with-note')}
                    </div>
                  </DropdownItem>
                </DropdownMenu>
              </Dropdown>
            </div>
          </div >
        )}
      />
    </>
  );
});
