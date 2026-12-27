import { BlinkoStore } from '@/store/blinkoStore';
import { useTranslation } from 'react-i18next';
import { CommentCount } from './commentButton';
import { BlinkoItem } from '.';

interface CardFooterProps {
  blinkoItem: BlinkoItem;
  blinko: BlinkoStore;
  isShareMode?: boolean;
}

export const CardFooter = ({ blinkoItem }: CardFooterProps) => {
  const { t } = useTranslation();
  const hasComments = Boolean(blinkoItem.comments && blinkoItem.comments.length > 0);
  const isOffline = Boolean(blinkoItem.isOffline);
  if (!hasComments && !isOffline) return null;

  return (
    <div className="flex items-center keepmemo-card-footer">
      {isOffline && <div className="text-desc text-xs select-none">{t('offline')}</div>}
      <div className="ml-auto flex items-center gap-2">
        <CommentCount blinkoItem={blinkoItem} />
      </div>
    </div>
  );
};
