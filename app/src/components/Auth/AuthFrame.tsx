import { lazy, Suspense, type ReactNode } from 'react';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';

const CustomBackground = lazy(() => import('@/components/Common/GradientBackground')
  .then(module => ({ default: module.GradientBackground })));

export const AuthFrame = observer(({ children, signup }: { children: ReactNode; signup?: boolean }) => {
  const { t } = useTranslation();
  const config = RootStore.Get(BlinkoStore).config.value;
  const form = (
    <main className="keepmemo-auth">
      <section>
        <header>
          <div className="keepmemo-auth-mark" aria-hidden="true">
            <img src="/logo.svg" width={64} height={64} alt="" />
          </div>
          <h1>{signup ? t('create-keepmemo') : (config?.customTitle || t('blinko'))}</h1>
          {!signup && <p>{t('memo-tagline')}</p>}
        </header>
        {children}
      </section>
    </main>
  );
  return config?.customBackgroundUrl
    ? <Suspense fallback={form}><CustomBackground className="keepmemo-custom-bg">{form}</CustomBackground></Suspense>
    : form;
});
