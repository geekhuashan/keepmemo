import { observer } from 'mobx-react-lite';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { getSearchWithClearedFilters } from '@/lib/searchFilters';
import { useAgent } from '../Agent/context';
import { Icon } from '../Common/Iconify/icons';
import { useCaptureStats } from './CaptureStats';

export const FeedShortcuts = observer(() => {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const blinko = RootStore.Get(BlinkoStore);
  const agent = useAgent();
  const { today, stats } = useCaptureStats();
  if (blinko.isMultiSelectMode || ![null, 'all'].includes(params.get('path')) ||
      getSearchWithClearedFilters(params) !== (params.size ? '?' + params : '')) return null;

  const month = new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short' }).format(new Date(today + 'T12:00:00'));
  const count = stats?.recent.reduce((sum, day) => day.date.startsWith(today.slice(0, 7)) ? sum + day.count : sum, 0);
  return (
    <div className="keepmemo-shortcuts">
      <div className="keepmemo-shortcut-row">
        <button type="button" onClick={() => agent.open()}>
          <Icon icon="tabler:circle-dot" width={18} />
          {t('memo-assistant')}
          {agent.pending > 0 && <span className="keepmemo-pending" aria-label={String(agent.pending)} />}
        </button>
        {!blinko.config.value?.isCloseDailyReview && <>
          <Link to="/review"><Icon icon="tabler:sparkles" width={18} />{t('daily-review')}</Link>
          <Link to="/review?mode=random"><Icon icon="ri:footprint-fill" width={18} />{t('random-mode')}</Link>
        </>}
      </div>
      <Link to="/analytics" className="keepmemo-month-link">
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="6" width="4" height="9" rx="1" fill="#36c982" />
          <rect x="6" y="1" width="4" height="14" rx="1" fill="currentColor" />
          <rect x="11" y="4" width="4" height="11" rx="1" fill="#ff9671" />
        </svg>
        {t('memo-month', { month })}{count != null && ' (' + count + ')'}
      </Link>
    </div>
  );
});
