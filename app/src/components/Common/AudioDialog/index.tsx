import { RootStore } from "@/store";
import { useCallback, useState, useEffect } from "react";
import useAudioRecorder from "../AudioRecorder/hook";
import { Icon } from '@/components/Common/Iconify/icons';
import { DialogStandaloneStore } from "@/store/module/DialogStandalone";
import { requestMicrophonePermission, checkMicrophonePermission } from "@/lib/tauriHelper";
import dayjs from '@/lib/dayjs';
import { useTranslation } from "react-i18next";

interface MyAudioRecorderProps {
  onCancel?: () => void;
  onComplete?: (file: File) => void;
}

export const MyAudioRecorder = ({ onComplete, onCancel }: MyAudioRecorderProps) => {
  const { t } = useTranslation();
  const { startRecording, stopRecording, togglePauseResume, recordingTime, isPaused, isRecording, recordingBlob, mediaRecorder } = useAudioRecorder();
  const [permissionError, setPermissionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [levels, setLevels] = useState(() => Array<number>(34).fill(0));
  const [date] = useState(() => dayjs().format('YYYY-MM-DD'));

  useEffect(() => {
    let active = true;
    const start = async () => {
      try {
        const allowed = await checkMicrophonePermission() || (active && await requestMicrophonePermission());
        if (!active) return;
        if (allowed) await startRecording();
        else setPermissionError(true);
      } catch {
        if (active) setPermissionError(true);
      }
    };
    void start();
    return () => { active = false; };
  }, [attempt, startRecording]);

  useEffect(() => {
    if (!mediaRecorder || !isRecording || isPaused || !window.AudioContext) return;
    // The waveform is optional. Recording still works without Web Audio.
    let context: AudioContext | undefined;
    let timer: number | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(mediaRecorder.stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample - 128)), 0);
        setLevels(previous => [...previous.slice(1), Math.min(100, peak * 2)]);
      }, 75);
    } catch (error) {
      console.warn('Audio visualisation unavailable', error);
    }
    return () => {
      window.clearInterval(timer);
      void context?.close();
    };
  }, [mediaRecorder, isRecording, isPaused]);

  const handleComplete = useCallback(() => {
    if (recordingBlob) {
      const isMP4 = recordingBlob.type.toLowerCase().startsWith('audio/mp4');
      const extension = isMP4 ? 'm4a' : 'webm';
      const mimeType = isMP4 ? 'audio/m4a' : 'audio/webm';
      const file = new File([recordingBlob], `my_recording_${Date.now()}.${extension}`, {
        type: mimeType
      });

      // Add duration as a custom property to the file
      const minutes = Math.floor(recordingTime / 60).toString().padStart(2, '0');
      const seconds = Math.floor(recordingTime % 60).toString().padStart(2, '0');
      const durationStr = `${minutes}:${seconds}`;
      Object.defineProperty(file, 'audioDuration', {
        value: durationStr,
        writable: false
      });

      // Add metadata to mark this as user voice recording with duration
      Object.defineProperty(file, 'isUserVoiceRecording', {
        value: true,
        writable: false
      });

      Object.defineProperty(file, 'audioDurationSeconds', {
        value: recordingTime,
        writable: false
      });

      onComplete?.(file);
    }
  }, [recordingBlob, onComplete, recordingTime]);

  const close = onCancel ?? (() => RootStore.Get(DialogStandaloneStore).close());
  const time = [Math.floor(recordingTime / 60), recordingTime % 60].map(n => String(n).padStart(2, '0')).join(':');

  return (
    <div className="keepmemo-recorder">
      <div className="keepmemo-recorder-header">
        <div>
          <strong data-recording={isRecording && !isPaused}>{recordingBlob ? t('stopped') : 'REC'}</strong>
          <span>{date}</span>
        </div>
        <button type="button" aria-label={t('cancel')} onClick={close}>
          <Icon icon="tabler:x" width={22} />
        </button>
      </div>
      {permissionError ? (
        <div className="keepmemo-mic-permission">
          <strong>{t('microphone-access-required')}</strong>
          <p>{t('to-record-audio-notes-we-need-permission-to-access-your-microphone')}</p>
          <button type="button" onClick={() => { setPermissionError(false); setAttempt(n => n + 1); }}>
            {t('grant-microphone-permission')}
          </button>
        </div>
      ) : (
        <>
          <div className="keepmemo-waveform" aria-hidden="true">
            {levels.map((level, index) => <i key={index} style={{ height: Math.max(5, level) + '%' }} />)}
            <b />
            {levels.map((_, index) => <i key={index} />)}
          </div>
          <div className="keepmemo-recorder-controls">
            <time>{time}</time>
            {recordingBlob ? (
              <>
                <button type="button" aria-label={t('delete')} onClick={close}><Icon icon="tabler:trash" width={22} /></button>
                <button type="button" aria-label={t('memo-use-recording')} disabled={!recordingBlob.size} onClick={handleComplete}>
                  <Icon icon="tabler:check" width={26} />
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={!isRecording} aria-label={t(isPaused ? 'memo-resume' : 'memo-pause')} onClick={togglePauseResume}>
                  <svg width="22" height="22" viewBox="0 0 22 22" fill="currentColor" aria-hidden="true">
                    {isPaused ? <path d="M5 2 20 11 5 20Z" /> : <><rect x="4" y="2" width="5" height="18" rx="2" /><rect x="13" y="2" width="5" height="18" rx="2" /></>}
                  </svg>
                </button>
                <button type="button" disabled={!isRecording} aria-label={t('stop')} onClick={stopRecording}>
                  <svg width="18" height="18" aria-hidden="true"><rect width="18" height="18" rx="4" fill="currentColor" /></svg>
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export const ShowAudioDialog = ((onComplete: (file: File) => void) => {
  return RootStore.Get(DialogStandaloneStore).setData({
    size: 'sm',
    onlyContent: true,
    isOpen: true,
    content: <MyAudioRecorder onComplete={(file) => {
      onComplete(file)
      RootStore.Get(DialogStandaloneStore).close();
    }} />
  })
})