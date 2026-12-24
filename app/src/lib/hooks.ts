import { useEffect, useState, useRef } from "react";
import { helper } from "./helper";
import { BlinkoStore } from "@/store/blinkoStore";
import { RootStore } from "@/store";
import { isAndroid, isInTauri } from '@/lib/tauriHelper';
import { ShowEditBlinkoModel } from '@/components/BlinkoRightClickMenu';
import { eventBus } from '@/lib/event';

import { readFile } from "@tauri-apps/plugin-fs";
import { FocusEditorFixMobile } from "@/components/Common/Editor/editorUtils";
import { ToastPlugin } from "@/store/module/Toast/Toast";

export const useConfigSetting = (configKey: keyof BlinkoStore['config']['value']) => {
  const blinko = RootStore.Get(BlinkoStore);

  const store = RootStore.Local(() => ({
    value: '',
    isVisible: false,
    setValue(newValue: string) {
      this.value = newValue;
    },
    toggleVisibility() {
      this.isVisible = !this.isVisible;
    }
  }));

  useEffect(() => {
    if (blinko.config.value && blinko.config.value[configKey]) {
      store.setValue(blinko.config.value[configKey] as string);
    }
  }, [blinko.config.value, configKey]);

  return {
    value: store.value,
    isVisible: store.isVisible,
    setValue: store.setValue,
    toggleVisibility: store.toggleVisibility
  };
};


export const useSwiper = (threshold = 50) => {
  const [isVisible, setIsVisible] = useState(true);
  const touchStartY = useRef(0);
  const lastDirection = useRef<'up' | 'down'>();

  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      touchStartY.current = e.touches[0]?.clientY || 0;
    };

    const handleTouchMove = (e: TouchEvent) => {
      const touchY = e.touches[0]?.clientY || 0;
      const deltaY = touchY - touchStartY.current;

      if (Math.abs(deltaY) > threshold) {
        if (deltaY > 0) {
          lastDirection.current = 'down';
          setIsVisible(true);
        } else {
          lastDirection.current = 'up';
          setIsVisible(false);
        }
        touchStartY.current = touchY;
      }
    };

    window.addEventListener('touchstart', handleTouchStart);
    window.addEventListener('touchmove', handleTouchMove);

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, [threshold]);

  return isVisible;
};


export const handlePaste = (event) => {
  //@ts-ignore
  const clipboardData = event.clipboardData || window.clipboardData;
  const items = clipboardData.items;
  let files = [];

  for (let i = 0; i < items.length; i++) {
    if (items[i].kind === "file") {
      const file = items[i].getAsFile();
      //@ts-ignore
      files.push(file);
    }
  }

  if (files.length > 0) {
    return files
  }
};


export const usePasteFile = (targetRef) => {
  const [pastedFiles, setPastedFiles] = useState([]);

  useEffect(() => {


    const targetElement = targetRef.current;

    if (targetElement) {
      targetElement.addEventListener("paste", handlePaste);
    }

    return () => {
      if (targetElement) {
        targetElement.removeEventListener("paste", handlePaste);
      }
    };
  }, [targetRef]);

  return pastedFiles;
};


interface HistoryBackProps {
  state: boolean;
  onStateChange: () => boolean | void;
  historyState: string;
}

let nextOverlayId = 0;

export const useHistoryBack = ({ state, onStateChange, historyState }: HistoryBackProps) => {
  const onBack = useRef(onStateChange);
  onBack.current = onStateChange;

  useEffect(() => {
    if (!state) return;
    const id = ++nextOverlayId;
    const push = () => {
      // Preserve the router state and any underlying overlay when stacking a preview.
      history.pushState({ ...history.state, [historyState]: id }, '', location.href);
    };
    let active = true;
    queueMicrotask(() => { if (active) push(); });
    const handlePopState = (event: PopStateEvent) => {
      if (event.state?.[historyState] === id) return;
      if (onBack.current() === false) push();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      active = false;
      window.removeEventListener('popstate', handlePopState);
      if (history.state?.[historyState] === id) history.back();
    };
  }, [state, historyState]);
};

export const useIsIOS = () => {
  const [isIOS, setIsIOS] = useState(false);
  useEffect(() => {
    setIsIOS(helper.env.isIOS());
  }, []);
  return isIOS;
};

// Global state for Android shortcuts handling
let androidShortcutsIntervalId: NodeJS.Timeout | null = null;
let isProcessingSharedData = false;
let isInitialized = false;

// Singleton function to initialize Android shortcuts listener
const initializeAndroidShortcuts = () => {
  if (isInitialized || !isAndroid() || !isInTauri()) {
    return;
  }

  isInitialized = true;

  const checkAndroidData = () => {
      // Handle shortcuts
      const action = window.localStorage.getItem('android_shortcut_action');
      if (action) {
        window.localStorage.removeItem('android_shortcut_action');
        switch (action) {
          case 'quick_note':
            ShowEditBlinkoModel('2xl', 'create');
            FocusEditorFixMobile()
            break;

          case 'voice_recording':
            ShowEditBlinkoModel('2xl', 'create');
            // Use eventBus to trigger audio recording after editor is ready
            setTimeout(() => {
              eventBus.emit('editor:startAudioRecording');
            }, 300);
            break;
        }
      }

      // Handle shared data
      const shareDataStr = window.localStorage.getItem('android_share_data');
      if (shareDataStr && !isProcessingSharedData) {
        isProcessingSharedData = true;
        // alert(shareDataStr)
        window.localStorage.removeItem('android_share_data');
        try {
          const shareData = JSON.parse(shareDataStr);
          if (shareData.text) {
            // Remove surrounding quotes (single, double, backticks) and trim whitespace
            let cleanText = shareData.text.trim();
            if ((cleanText.startsWith('"') && cleanText.endsWith('"')) ||
                (cleanText.startsWith("'") && cleanText.endsWith("'")) ||
                (cleanText.startsWith('`') && cleanText.endsWith('`'))) {
              cleanText = cleanText.slice(1, -1);
            }
            ShowEditBlinkoModel('2xl', 'create', { text: cleanText });
            isProcessingSharedData = false;
          }
          else if (shareData.stream && shareData.content_type) {
            readFile(shareData.stream).then(contents => {
              const file = new File([contents], shareData.name || 'shared_file', {
                type: shareData.content_type
              });
              console.log('xxx!!!')
              ShowEditBlinkoModel('2xl', 'create', { file });
              isProcessingSharedData = false;
            }).catch((error: Error) => {
              console.warn('fetching shared content failed:', error);
              RootStore.Get(ToastPlugin).error(error?.message)
              isProcessingSharedData = false;
            });
          }
          else {
            ShowEditBlinkoModel('2xl', 'create');
            isProcessingSharedData = false;
          }
        } catch (e) {
          console.error('Failed to parse share data:', e);
          // Fallback: just open create modal
          RootStore.Get(ToastPlugin).error(e?.message)
          setTimeout(() => { isProcessingSharedData = false; }, 100);
        }
      }
    };

  // Start checking immediately
  checkAndroidData();

  // Register global interval (slower polling since Android injects with 1.5s delay)
  androidShortcutsIntervalId = setInterval(checkAndroidData, 800);
};

// Cleanup function
const cleanupAndroidShortcuts = () => {
  if (androidShortcutsIntervalId) {
    clearInterval(androidShortcutsIntervalId);
    androidShortcutsIntervalId = null;
  }
  isProcessingSharedData = false;
  isInitialized = false;
};

export const useAndroidShortcuts = () => {
  useEffect(() => {
    // Initialize only once globally
    initializeAndroidShortcuts();

    // Return cleanup function (cleanup when app unmounts)
    return () => {
      cleanupAndroidShortcuts();
    };
  }, []);
};



