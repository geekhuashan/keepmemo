import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { observer } from 'mobx-react-lite';
import { ShowEditBlinkoModel } from '../BlinkoRightClickMenu';
import { FocusEditorFixMobile } from "@/components/Common/Editor/editorUtils";
import { eventBus } from '@/lib/event';

export const BlinkoAddButton = observer(() => {
  const BUTTON_SIZE = 48;
  const [isLongPressing, setIsLongPressing] = useState(false);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);

  const handleWriteAction = () => {
    ShowEditBlinkoModel('2xl', 'create')
    FocusEditorFixMobile()
  };

  const handleAudioRecording = () => {
    ShowEditBlinkoModel('2xl', 'create');
    setTimeout(() => {
      eventBus.emit('editor:startAudioRecording');
    }, 300);
  };

  const handleMouseDown = () => {
    longPressTimer.current = setTimeout(() => {
      setIsLongPressing(true);
      handleAudioRecording();
      // Reset immediately after triggering recording
      setTimeout(() => setIsLongPressing(false), 100);
    }, 800);
  };

  const handleMouseUp = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }

    if (!isLongPressing) {
      handleWriteAction();
    }

    // Always reset immediately on release
    setIsLongPressing(false);
  };

  const handleMouseLeave = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    // Always reset immediately when leaving
    setIsLongPressing(false);
  };

  return (<div style={{
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    position: 'fixed',
    right: 20,
    bottom: 84,
    zIndex: 50
  }}>
    <motion.div
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
      onTouchStart={handleMouseDown}
      onTouchEnd={handleMouseUp}
      animate={{
        scale: isLongPressing ? 1.06 : 1,
      }}
      whileTap={{
        scale: 0.92,
      }}
      whileHover={{
        scale: 1.03,
      }}
      transition={{
        duration: 0.3,
        scale: {
          type: "spring",
          stiffness: 400,
          damping: 15
        },
      }}
      className="absolute inset-0 flex items-center justify-center rounded-full bg-primary text-primary-foreground cursor-pointer border border-primary/20"
      style={{
        boxShadow: '0 6px 18px rgba(228, 119, 85, 0.24)'
      }}
    >
      <motion.div
        animate={{
          scale: isLongPressing ? 1.2 : 1
        }}
        transition={{
          type: "spring",
          stiffness: 300,
          damping: 20
        }}
      >
        <Icon
          icon={isLongPressing ? "hugeicons:voice-id" : "mdi:plus"}
          width={26}
          height={26}
        />
      </motion.div>
    </motion.div>
  </div>
  );
});
