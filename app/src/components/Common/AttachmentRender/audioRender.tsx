import React, { useEffect, useState, useRef } from 'react';
import { api } from '@/lib/trpc';
import { FileType } from '../Editor/type';
import { DeleteIcon, DownloadIcon } from './icons';
import { Icon } from '@/components/Common/Iconify/icons';
import { RootStore } from '@/store';
import { MusicManagerStore } from '@/store/musicManagerStore';
import { UserStore } from '@/store/user';
import { observer } from 'mobx-react-lite';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { downloadFromLink } from '@/lib/tauriHelper';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { getBlinkoFileUrl } from '@/lib/blinkoEndpoint';

interface AudioMetadata {
  coverUrl?: string;
  trackName?: string;
  albumName?: string;
  artists?: string[];
  previewUrl?: string;
}

interface Props {
  files: FileType[];
  preview?: boolean;
}

const INITIAL_DISPLAY_COUNT = 3;

const formatTime = (seconds: number): string => {
  // Handle invalid input
  if (!isFinite(seconds) || isNaN(seconds)) {
    return "0:00";
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
};


// Keep the player mounted when attachment metadata changes in the parent.
const VoiceMessageRender = observer(({ file, files, preview, label }: Props & { file: FileType; label: string }) => {
  const { t } = useTranslation();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [length, setLength] = useState(0);
  const duration = length || Number(file.metadata?.audioDurationSeconds) || 0;
  const url = file.preview ? getBlinkoFileUrl(file.preview, { token: RootStore.Get(UserStore).token }) : undefined;
  const toggle = async () => {
    const player = audio.current;
    if (!player) return;
    if (!player.paused) return player.pause();
    try {
      await player.play();
    } catch {
      RootStore.Get(ToastPlugin).error(t('operation-failed'));
    }
  };

  return (
    <div className="keepmemo-audio-bubble group" onClick={event => event.stopPropagation()}>
      <audio ref={audio} src={url} preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={event => setElapsed(event.currentTarget.currentTime)}
        onDurationChange={event => {
          const seconds = event.currentTarget.duration;
          setLength(Number.isFinite(seconds) ? seconds : 0);
        }}
        onEnded={() => setElapsed(0)}
      />
      <button type="button" disabled={!url} onClick={toggle} aria-label={t(playing ? 'memo-pause-playback' : 'memo-play')}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
          {playing ? <path d="M3 2h4v14H3zm8 0h4v14h-4z" /> : <path d="M3 2a1 1 0 0 1 1.5-.9L16 8.2a1 1 0 0 1 0 1.6L4.5 16.9A1 1 0 0 1 3 16Z" />}
        </svg>
      </button>
      <input type="range" min="0" max={duration} step="0.1" value={elapsed} disabled={!duration}
        style={{ '--progress': (duration ? Math.min(elapsed / duration, 1) * 100 : 0) + '%' } as React.CSSProperties}
        aria-label={t('memo-playhead')} aria-valuetext={formatTime(elapsed)}
        onChange={event => {
          if (audio.current) audio.current.currentTime = event.target.valueAsNumber;
          setElapsed(event.target.valueAsNumber);
        }} />
      <time>{elapsed ? formatTime(elapsed) : label || formatTime(duration)}</time>
      {preview ? (
        <button type="button" aria-label={t('download')} onClick={() => downloadFromLink(file.uploadPromise?.value || file.preview)}>
          <Icon icon="tabler:download" width={17} height={17} />
        </button>
      ) : <DeleteIcon files={files} className="!static !block" file={file} />}
    </div>
  );
});

export const AudioRender = observer(({ files, preview = false }: Props) => {
  const [audioMetadata, setAudioMetadata] = useState<Record<string, AudioMetadata>>({});
  const musicManager = RootStore.Get(MusicManagerStore);
  const [isPlaying, setIsPlaying] = useState<Record<string, boolean>>({});
  const progressRefs = useRef<Record<string, HTMLDivElement>>({});
  const [currentTime, setCurrentTime] = useState<Record<string, string>>({});
  const [duration, setDuration] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const { t } = useTranslation()

  const getMetadata = async (file: FileType) => {
    try {
      const metadata = await api.public.musicMetadata.query({
        filePath: file.preview.includes('s3file') ? new URL(file.preview, window.location.href).href : file.preview
      });
      setAudioMetadata(prev => ({
        ...prev,
        [file.name]: metadata
      }));
    } catch (error) {
      console.error('Failed to fetch audio metadata:', error);
    }
  };

  useEffect(() => {
    files?.filter(i => i.previewType === 'audio').forEach(file => {
      // Voice notes already carry recording metadata.
      if (!isUserVoiceRecording(file)) getMetadata(file);

      // Set initial duration from metadata or file properties
      const fileDuration = getDuration(file);
      if (fileDuration) {
        setDuration(prev => ({
          ...prev,
          [file.name]: fileDuration
        }));
      }
    });
  }, [files]);

  const isCurrentPlaying = (fileName: string) => {
    return musicManager.isPlaying && musicManager.currentTrack?.file.name === fileName;
  };

  const togglePlay = async (fileName: string) => {
    const audioFiles = files.filter(i => i.previewType === 'audio');
    const file = audioFiles.find(f => f.name === fileName);
    if (!file) {
      return;
    }

    if (musicManager.currentTrack?.file.name === fileName) {
      await musicManager.togglePlay();
      return;
    }

    musicManager.addToPlaylist(file, audioMetadata[fileName], true);

    const otherFiles = audioFiles.filter(f => f.name !== fileName);
    otherFiles.forEach(f => {
      musicManager.addToPlaylist(f, audioMetadata[f.name], false);
    });
  };

  // Get duration from metadata first, then fallback to other sources
  const getDuration = (file: FileType): string => {
    // Priority 1: Check attachment metadata with duration (from database)
    const attachmentMetadata = file.metadata;
    if (attachmentMetadata?.audioDuration) {
      return attachmentMetadata.audioDuration;
    }

    // Priority 2: Check file properties (for user recordings)
    if ((file as any).audioDuration) {
      return (file as any).audioDuration;
    }

    // Priority 3: Check state duration (calculated from audio element)
    if (duration[file.name]) {
      return duration[file.name];
    }

    // Priority 4: Try to get duration from audio element if available
    if (musicManager.audioElement && musicManager.currentTrack?.file.name === file.name) {
      const rawDuration = musicManager.audioElement.duration;
      if (rawDuration && isFinite(rawDuration) && !isNaN(rawDuration)) {
        return formatTime(rawDuration);
      }
    }

    return "";
  };

  // Check if this is a user voice recording
  const isUserVoiceRecording = (file: FileType): boolean => {
    // Check file properties for user voice recording flag
    const fileProperty = (file as any).isUserVoiceRecording;
    // Check attachment metadata for user voice recording flag
    const attachmentMetadata = file.metadata;
    // Check file name pattern for user recordings
    const isRecordingFile = file.name.startsWith('my_recording_');

    return fileProperty === true || attachmentMetadata?.isUserVoiceRecording === true || isRecordingFile;
  };

  useEffect(() => {
    const updateProgress = () => {
      if (!musicManager.audioElement) return;

      const fileName = musicManager.currentTrack?.file.name;
      if (!fileName) return;

      const progress = progressRefs.current[fileName];
      if (!progress) return;

      const rawDuration = musicManager.audioElement?.duration;
      const dur = (rawDuration && isFinite(rawDuration) && !isNaN(rawDuration)) ? rawDuration : musicManager.duration;
      const percentage = dur > 0
        ? (musicManager.currentTime / dur) * 100
        : 0;
      progress.style.width = `${percentage}%`;

      setCurrentTime(prev => ({
        ...prev,
        [fileName]: formatTime(musicManager.currentTime)
      }));

      if (dur && isFinite(dur) && !isNaN(dur)) {
        setDuration(prev => ({
          ...prev,
          [fileName]: formatTime(dur)
        }));
      }
    };

    const interval = setInterval(updateProgress, 100);
    return () => clearInterval(interval);
  }, [musicManager.currentTrack]);


  const handleProgressBarClick = (e: React.MouseEvent<HTMLDivElement>, fileName: string) => {
    if (!musicManager.audioElement || musicManager.currentTrack?.file.name !== fileName) return;

    const progressBar = e.currentTarget;
    const rect = progressBar.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentage = x / rect.width;

    const rawDuration = musicManager.audioElement?.duration;
    const dur = (rawDuration && isFinite(rawDuration) && !isNaN(rawDuration)) ? rawDuration : musicManager.duration;
    if (!dur || !isFinite(dur) || isNaN(dur) || dur <= 0) return;
    musicManager.seek(dur * percentage);
  };


  const handleProgressBarDrag = (e: React.MouseEvent<HTMLDivElement>, fileName: string) => {
    if (!musicManager.audioElement || musicManager.currentTrack?.file.name !== fileName) return;

    const progressBar = e.currentTarget;
    const updateTimeFromMousePosition = (e: MouseEvent) => {
      const rect = progressBar.getBoundingClientRect();
      const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
      const percentage = x / rect.width;
      const rawDuration = musicManager.audioElement?.duration;
      const dur = (rawDuration && isFinite(rawDuration) && !isNaN(rawDuration)) ? rawDuration : musicManager.duration;
      if (!dur || !isFinite(dur) || isNaN(dur) || dur <= 0) return;
      musicManager.seek(dur * percentage);
    };

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      updateTimeFromMousePosition(e);
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const getBackgroundStyle = (coverUrl?: string) => {
    if (!coverUrl) {
      return 'bg-blue-500/10 hover:bg-blue-500/20 border border-blue-200/20 dark:border-blue-700/20';
    }
    return 'bg-cover bg-center relative overflow-hidden hover:bg-opacity-90';
  };

  const audioFiles = files?.filter(i => i.previewType === 'audio') || [];

  return (
    <div className="flex flex-col gap-2">
      {audioFiles.map((file, index) => {
        const metadata = audioMetadata[file.name];
        const isVoiceMessage = isUserVoiceRecording(file);

        return (
          <AnimatePresence mode="wait" key={`${file.name}-${index}`}>
            {(!showAll && index >= INITIAL_DISPLAY_COUNT) ? null : (
              <motion.div
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: "auto", marginBottom: 8 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                transition={{
                  duration: 0.2,
                  ease: "easeInOut"
                }}
              >
                {isVoiceMessage ? (
                  <VoiceMessageRender file={file} files={files} preview={preview} label={getDuration(file)} />
                ) : (
                <div className={`keepmemo-audio-track group relative flex items-center gap-3 p-2 md:p-3 cursor-pointer !transition-all rounded-xl ${getBackgroundStyle(metadata?.coverUrl)}`}>
                  {metadata?.coverUrl && (
                    <>
                      <div
                        className="absolute inset-0 bg-cover bg-center blur-2xl opacity-40"
                        style={{ backgroundImage: `url(${metadata.coverUrl})` }}
                      />
                      <div className="absolute inset-0 bg-black bg-opacity-20" />
                    </>
                  )}

                  <div className="relative flex items-center gap-3 w-full z-10">
                    <div
                      className="relative min-w-[40px] md:min-w-[50px] h-[40px] md:h-[50px] cursor-pointer"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        togglePlay(file.name);
                      }}>
                      {metadata?.coverUrl ? (
                        <>
                          <img
                            src={metadata.coverUrl}
                            alt="Album Cover"
                            className="w-full h-full rounded-md object-cover pointer-events-none"
                          />
                          <div className="absolute inset-0 flex items-center justify-center hover:bg-black/20 rounded-md !transition-all pointer-events-none">
                            <Icon
                              icon={isCurrentPlaying(file.name) ? "ph:pause-fill" : "ph:play-fill"}
                              className="w-6 h-6 text-white drop-shadow-lg"
                            />
                          </div>
                        </>
                      ) : (
                        <div className="w-full h-full rounded-full bg-blue-500 flex items-center justify-center pointer-events-none shadow-lg hover:bg-blue-600 transition-colors">
                          {!isCurrentPlaying(file.name) && (
                            <Icon icon="ph:music-notes-fill" className="w-5 h-5 text-white" />
                          )}
                          {isCurrentPlaying(file.name) && (
                            <Icon
                              icon="ph:pause-fill"
                              className="w-4 h-4 text-white"
                            />
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <div className={`font-medium truncate max-w-[90%] ${metadata?.coverUrl ? 'text-white' : 'text-gray-900 dark:text-gray-100'}`}>
                          {metadata?.trackName || file.name}
                        </div>
                        <AnimatePresence>
                          {isCurrentPlaying(file.name) && (
                            <motion.div
                              className={`text-xs ${metadata?.coverUrl ? 'text-white/80' : 'text-gray-600 dark:text-gray-400'}`}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: -10 }}
                              transition={{ type: "spring", stiffness: 300, damping: 25 }}
                            >
                              {currentTime[file.name]} / {getDuration(file) || formatTime((() => {
                                 const rawDuration = musicManager.audioElement?.duration;
                                 const dur = (rawDuration && isFinite(rawDuration) && !isNaN(rawDuration)) ? rawDuration : musicManager.duration;
                                 return dur || 0;
                               })())}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                      {metadata?.artists && metadata.artists.length > 0 && (
                        <div className={`text-sm truncate ${metadata?.coverUrl ? 'text-white/80' : 'text-gray-600 dark:text-gray-400'}`}>
                          {metadata.artists.join(', ')}
                        </div>
                      )}

                      {!isCurrentPlaying(file.name) && !metadata?.artists && getDuration(file) && (
                        <div className={`text-sm ${metadata?.coverUrl ? 'text-white/80' : 'text-gray-600 dark:text-gray-400'}`}>
                          {getDuration(file)}
                        </div>
                      )}

                      <AnimatePresence>
                        {isCurrentPlaying(file.name) && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ type: "spring", stiffness: 300, damping: 25 }}
                          >
                            <div
                              className="relative h-1 bg-black/20 rounded-full mt-2 cursor-pointer"
                              onClick={(e) => handleProgressBarClick(e, file.name)}
                              onMouseDown={(e) => handleProgressBarDrag(e, file.name)}
                            >
                              <div
                                ref={el => {
                                  if (el) {
                                    progressRefs.current[file.name] = el;
                                  }
                                }}
                                className={`absolute h-full rounded-full !transition-all duration-100 ${metadata?.coverUrl ? 'bg-white' : 'bg-primary'
                                  }`}
                              />
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    {!file.uploadPromise?.loading?.value && !preview && (
                      <DeleteIcon
                        files={files}
                        className={`ml-2 group-hover:opacity-100 opacity-0 ${metadata?.coverUrl ? 'text-white' : 'text-gray-400 hover:text-red-500'
                          }`}
                        file={file}
                      />
                    )}
                    {preview && (
                      <DownloadIcon
                        className={`ml-2 ${metadata?.coverUrl ? 'text-white' : 'text-gray-400 hover:text-blue-500'}`}
                        file={file}
                      />
                    )}
                  </div>
                </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        );
      })}

      {audioFiles.length > INITIAL_DISPLAY_COUNT && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2 }}
          className='w-full flex justify-center'
        >
          <Button
            variant="light"
            className="mt-2 w-fit mx-auto"
            onPress={() => setShowAll(!showAll)}
          >
            <Icon
              icon={showAll ? "ph:caret-up" : "ph:caret-down"}
              className="mr-2"
            />
            {showAll ? t('collapse') : `${t('show-all')} (${audioFiles.length})`}
          </Button>
        </motion.div>
      )}
    </div>
  );
})
