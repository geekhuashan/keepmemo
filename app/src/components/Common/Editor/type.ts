import { NoteType } from "@shared/lib/types";
import { PromiseState } from "@/store/standard/PromiseState";

export type OnSendContentType = {
  content: string;
  files: (FileType & { uploadPath: string })[]
  noteType: NoteType;
  references: number[]
  referenceBaselineIds?: number[];
  metadata?: any;
}

export type FileType = {
  metadata?: { isUserVoiceRecording?: boolean; audioDuration?: string; audioDurationSeconds?: number };
  name: string
  size: number
  previewType: 'image' | 'audio' | 'video' | 'other'
  extension: string
  preview: any
  uploadPromise: PromiseState<any>
  type: string // audio/webm
}
