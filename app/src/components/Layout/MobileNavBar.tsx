import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { observer } from 'mobx-react-lite';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { Icon } from '@/components/Common/Iconify/icons';
import { BlinkoAddButton } from '../BlinkoAddButton';
import { useAgent } from '../Agent/context';

export const MobileNavBar = observer(() => {
  const { t } = useTranslation();
  const blinko = RootStore.Get(BlinkoStore);
  const { pathname, search } = useLocation();
  const agent = useAgent();
  const review = !blinko.config.value?.isCloseDailyReview;
  const secondaryActive = review ? pathname === '/review' : pathname === '/' && new URLSearchParams(search).get('path') === 'todo';
  if (blinko.config.value?.isHiddenMobileBar || blinko.isMultiSelectMode) return null;

  return (
    <nav className="blinko-bottom-bar keepmemo-mobile-nav keepmemo-mobile-nav-4">
      <Link to="/" aria-current={pathname === '/' && !secondaryActive ? 'page' : undefined}>
        <Icon icon="ri:file-list-3-line" width={21} height={21} />
        <span>{t('memo-count')}</span>
      </Link>
      <Link to={review ? '/review' : '/?path=todo'} aria-current={secondaryActive ? 'page' : undefined}>
        <Icon icon={review ? 'tabler:cards' : 'tabler:list-check'} width={21} height={21} />
        <span>{review ? t('review-short') : t('todo')}</span>
      </Link>
      <BlinkoAddButton compact />
      <button type="button" onClick={() => agent.open()} aria-label={t('agent-title')}>
        <Icon icon="tabler:stars" width={21} height={21} />
        <span>{t('agent-short', '助手')}</span>
        {agent.pending > 0 && <span className="keepmemo-counter">{agent.pending}</span>}
      </button>
    </nav>
  );
});
