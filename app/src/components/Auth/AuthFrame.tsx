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
        <h1>
          <img src="/logo.svg" width={44} height={44} alt="" />
          {signup ? t('create-keepmemo') : (config?.customTitle || 'KeepMemo')}
        </h1>
        {children}
      </section>
    </main>
  );
  return config?.customBackgroundUrl
    ? <Suspense fallback={form}><CustomBackground className="keepmemo-custom-bg">{form}</CustomBackground></Suspense>
    : form;
});
