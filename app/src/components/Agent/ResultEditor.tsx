import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import copy from 'copy-to-clipboard';
import { Icon } from '@/components/Common/Iconify/icons';

export type ResultType = 'note' | 'todo';

export interface ReviewProps {
  onSave: (id: number) => void;
  setDirty: (value: boolean) => void;
  setBusy: (value: boolean) => void;
}

export function CopyButton({ value, label, primary, disabled, beforeCopy }: {
  value: string;
  label: string;
  primary?: boolean;
  beforeCopy?: () => Promise<boolean>;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [notice, setNotice] = useState('');
  const [manual, setManual] = useState('');
  useEffect(() => { setManual(''); }, [value]);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const handleCopy = async () => {
    setManual('');
    if (beforeCopy && !(await beforeCopy())) {
      setNotice('');
      return;
    }
    const copied = copy(value, { message: t('agent-manual-copy') });
    if (!copied) setManual(value);
    setNotice(copied ? t('agent-copied') : t('agent-copy-error'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(''), 1800);
  };
  return (
    <>
      <button type="button" className={primary ? 'km-action km-primary' : 'km-action'}
        disabled={disabled || !value} onClick={handleCopy}>
        <Icon icon="tabler:copy" width={16} height={16} />
        <span aria-live="polite">{notice || label}</span>
      </button>
      {manual && manual === value && (
        <label className="km-hint w-full">
          {t('agent-manual-copy')}
          <textarea readOnly rows={3} value={manual} onFocus={event => event.target.select()} />
        </label>
      )}
    </>
  );
}

export function ResultEditor({ value, onChange, type, onType, saving, generating, disabled, onSave, onDismiss }: {
  value: string;
  onChange: (value: string) => void;
  type: ResultType;
  onType: (type: ResultType) => void;
  saving: boolean;
  generating?: boolean;
  disabled?: boolean;
  onSave: () => void;
  onDismiss?: () => void;
}) {
  const { t } = useTranslation();
  const fieldId = onDismiss ? 'agent-draft-result' : 'agent-result';
  return (
    <div className="km-block">
      <label htmlFor={fieldId}>{t('agent-result')}</label>
      <textarea id={fieldId} value={value} rows={onDismiss || value ? 7 : 4} readOnly={saving || generating}
        placeholder={t('agent-paste')} onChange={event => onChange(event.target.value)} />
      <div className="km-row">
        <select className="km-kind" aria-label={t('agent-save-kind')} value={type} disabled={saving || generating}
          onChange={event => onType(event.target.value as ResultType)}>
          <option value="note">{t('note')}</option>
          <option value="todo">{t('todo')}</option>
        </select>
        {onDismiss && (
          <button type="button" className="km-action" onClick={onDismiss} disabled={saving}>{t('agent-dismiss')}</button>
        )}
        <button type="button" className="km-action km-primary ml-auto" disabled={disabled || !value.trim() || saving || generating} onClick={onSave}>
          {saving ? t('in-progress') : t(type === 'todo' ? 'agent-save-todo' : 'agent-save-note')}
        </button>
      </div>
    </div>
  );
}
