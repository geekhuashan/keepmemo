import { IconButton } from '../IconButton';
import { useTranslation } from 'react-i18next';
import { NoteType } from '@shared/lib/types';

export const NoteTypeButton = ({ noteType, setNoteType }: {
  noteType: NoteType;
  setNoteType: (noteType: NoteType) => void;
}) => {
  const { t } = useTranslation();
  const choices = {
    [NoteType.BLINKO]: { label: 'quick-capture', icon: 'basil:lightning-outline', next: NoteType.NOTE },
    [NoteType.NOTE]: { label: 'long-notes', icon: 'hugeicons:note', next: NoteType.TODO },
    [NoteType.TODO]: { label: 'todo', icon: 'tabler:list-check', next: NoteType.BLINKO },
  };
  const current = choices[noteType] ?? choices[NoteType.BLINKO];
  return <IconButton icon={current.icon} tooltip={t(current.label)}
    classNames={{ icon: 'text-primary' }} onClick={() => setNoteType(current.next)} />;
};
