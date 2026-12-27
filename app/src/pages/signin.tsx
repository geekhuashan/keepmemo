import React, { useEffect, useState } from "react";
import { Button, Input, Checkbox, Divider } from "@heroui/react";
import { Icon } from '@/components/Common/Iconify/icons';
import { RootStore } from "@/store";
import { ToastPlugin } from "@/store/module/Toast/Toast";
import { useTranslation } from "react-i18next";
import { StorageState } from "@/store/standard/StorageState";
import { UserStore } from "@/store/user";
import { PromiseState } from "@/store/standard/PromiseState";
import { api, reinitializeTrpcApi } from "@/lib/trpc";
import { AuthFrame } from "@/components/Auth/AuthFrame";
import { signIn } from "@/components/Auth/auth-client";
import { useNavigate } from "react-router-dom";
import { Link } from 'react-router-dom';
import { saveBlinkoEndpoint, getSavedEndpoint, getBlinkoEndpoint, isTauriAndEndpointUndefined } from "@/lib/blinkoEndpoint";
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import { BlinkoStore } from "@/store/blinkoStore";

type OAuthProvider = {
  id: string;
  name: string;
  icon?: string;
};

function normalizeEndpoint(value: string) {
  return value.trim().replace(/"/g, '').replace(/：/g, ':').replace(/／/g, '/').replace(/[。．]/g, '.');
}

function validEndpoint(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export default function Component() {
  const [isVisible, setIsVisible] = React.useState(false);
  const [user, setUser] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [endpoint, setEndpoint] = React.useState("");
  const [canRegister, setCanRegister] = useState(false);
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const [loadingProvider, setLoadingProvider] = useState<string>('');
  const [isTauriEnv, setIsTauriEnv] = useState(false);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const blinko = RootStore.Get(BlinkoStore);

  useEffect(() => {
    const checkTauriEnv = async () => {
      try {
        const isTauri = !!(window as any).__TAURI__;
        setIsTauriEnv(isTauri);
      } catch (error) {
        setIsTauriEnv(false);
      }
    };

    checkTauriEnv();
  }, []);

  useEffect(() => {
    if (isTauriAndEndpointUndefined()) return;
    api.public.oauthProviders.query().then(setProviders).catch(() => setProviders([]));
  }, []);

  const SignIn = new PromiseState({
    function: async () => {
      try {
        const res = await signIn('credentials', {
          username: user ?? userStorage.value,
          password,
          callbackUrl: '/',
          redirect: false,
        });

        if (res?.requiresTwoFactor) {
          return res;
        }

        if (res?.ok) {
          navigate('/');
        }

        if (res?.error) {
          RootStore.Get(ToastPlugin).error(res.error);
        }

        return res;
      } catch (error) {
        console.error('SignIn error:', error);
        return { ok: false, error: 'Login failed' };
      }
    }
  });

  const userStorage = new StorageState({ key: 'username' });

  useEffect(() => {
    try {
      RootStore.Get(UserStore).canRegister.call().then(v => {
        setCanRegister(v ?? false);
      });
      if (userStorage.value) {
        setUser(userStorage.value);
      }
      localStorage.removeItem('password');
      if (getSavedEndpoint()) {
        setEndpoint(normalizeEndpoint(getSavedEndpoint()));
      }
    } catch (error) {
      console.error('Storage error:', error);
    }
  }, []);

  const selectServer = () => {
    if (!isTauriEnv) return true;
    const address = normalizeEndpoint(endpoint);
    if (!validEndpoint(address)) {
      RootStore.Get(ToastPlugin).error(t('invalid-memo-endpoint'));
      return false;
    }
    saveBlinkoEndpoint(address);
    reinitializeTrpcApi();
    return true;
  };

  const login = async () => {
    try {
      if (!selectServer()) return;
      await SignIn.call();
      userStorage.setValue(user);
    } catch (error) {
      console.error('Login error:', error);
      RootStore.Get(ToastPlugin).error(t('login-failed'));
    }
  };

  return (
    <AuthFrame>
      {providers.length > 0 && (
        <>
          <div className="flex flex-col gap-4">
            {providers.map((provider) => (
              <Button
                key={provider.id}
                className="w-full text-primary"
                color="primary"
                variant="bordered"
                startContent={provider.icon && <Icon icon={provider.icon} className="text-xl" />}
                isLoading={loadingProvider === provider.id}
                onPress={() => {
                  if (!selectServer()) return;
                  setLoadingProvider(provider.id);
                  window.location.href = getBlinkoEndpoint(`/api/auth/${provider.id}`);
                }}
              >
                {t('sign-in-with-provider', { provider: provider.name })}
              </Button>
            ))}
          </div>

          <div className="flex items-center gap-2 my-2">
            <Divider className="flex-1" />
            <span className="text-sm text-default-400">{t('or')}</span>
            <Divider className="flex-1" />
          </div>
        </>
      )}

      <form className="flex flex-col gap-3" onSubmit={(e) => e.preventDefault()}>
        {isTauriEnv && (
          <Input
            label={t('blinko-endpoint')}
            name="endpoint"
            inputMode="url"
            spellCheck="false"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder={t('enter-blinko-endpoint')}
            type="url"
            variant="bordered"
            value={endpoint}
            onChange={e => setEndpoint(e.target.value)}
            onBlur={e => setEndpoint(normalizeEndpoint(e.target.value))}
          />
        )}
        <Input
          label={t('username')}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          placeholder={t('enter-your-username')}
          type="text"
          variant="bordered"
          value={user}
          onChange={e => setUser(e.target.value?.trim())}
        />
        <Input
          endContent={
            <button type="button" aria-label={t('password')} aria-pressed={isVisible} onClick={() => setIsVisible(!isVisible)}>
              {isVisible ? (
                <Icon
                  className="pointer-events-none text-2xl text-default-400"
                  icon="solar:eye-closed-linear"
                />
              ) : (
                <Icon
                  className="pointer-events-none text-2xl text-default-400"
                  icon="solar:eye-bold"
                />
              )}
            </button>
          }
          label={t('password')}
          name="password"
          autoComplete="current-password"
          placeholder={t('enter-your-password')}
          type={isVisible ? "text" : "password"}
          variant="bordered"
          value={password}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              login();
            }
          }}
          onChange={e => setPassword(e.target.value?.trim())}
        />
        <div className="flex items-center justify-between px-1 pl-2 pr-2">
          <Checkbox defaultSelected name="remember" size="sm">
            {t('keep-sign-in')}
          </Checkbox>
        </div>
        <Button
          color="primary"
          isLoading={SignIn.loading.value}
          onPress={login}
        >
          {t('sign-in')}
        </Button>
      </form>
      {canRegister && (
        <p className="text-center text-small">
          {t('need-to-create-an-account')}&nbsp;
          <Link to="/signup" onClick={event => { if (!selectServer()) event.preventDefault(); }}>
            {t('sign-up')}
          </Link>
        </p>
      )}
      {blinko.config.value?.signinFooterEnabled &&
       blinko.config.value?.signinFooterText?.trim() && (
        <div className="mt-2 text-center max-w-full">
          <div className="text-xs text-default-400 break-words px-4">
            <ReactMarkdown
              rehypePlugins={[rehypeRaw]}
              components={{
                p: ({node, ...props}) => <span {...props} />,
                a: ({node, ...props}) => (
                  <a
                    {...props}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-default-400 hover:text-default-600 underline"
                  />
                ),
                strong: ({node, ...props}) => <strong {...props} />,
                em: ({node, ...props}) => <em {...props} />,
                br: ({node, ...props}) => <br {...props} />
              }}
            >
              {blinko.config.value.signinFooterText}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </AuthFrame>
  );
}
