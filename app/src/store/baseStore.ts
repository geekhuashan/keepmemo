import { Store } from './standard/base';
import { StorageState } from './standard/StorageState';
import { makeAutoObservable } from 'mobx';
import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { iosLanguage, isIOSApp } from '@/lib/iosLanguage';
export class BaseStore implements Store {
  sid = 'BaseStore';
  constructor() {
    makeAutoObservable(this);
  }
  routerList = [
    {
      title: 'all',
      href: '/',
      shallow: true,
      icon: 'ri:file-list-3-line',
    },
    {
      title: 'blinko',
      href: '/?path=blinko',
      shallow: true,
      icon: 'basil:lightning-outline',
    },
    {
      title: 'notes',
      shallow: true,
      href: '/?path=notes',
      icon: 'hugeicons:note',
    },
    {
      title: 'todo',
      shallow: true,
      href: '/?path=todo',
      icon: 'solar:bill-check-linear',
    },
    {
      title: 'analytics',
      href: '/analytics',
      hiddenMobile: true,
      icon: 'hugeicons:analytics-01',
    },
    {
      title: 'resources',
      href: '/resources',
      icon: 'solar:database-linear',
      hiddenMobile: true,
    },
    {
      title: 'archived',
      href: '/?path=archived',
      icon: 'solar:box-broken',
      hiddenMobile: true,
    },
    {
      title: 'trash',
      href: '/?path=trash',
      hiddenMobile: true,
      hiddenSidebar: true,
      icon: 'hugeicons:delete-02',
    },
    {
      title: 'plugin',
      href: '/plugin',
      hiddenSidebar: true,
      hiddenMobile: true,
      icon: 'hugeicons:plug-socket',
    },
    {
      title: 'settings',
      href: '/settings',
      hiddenSidebar: true,
      hiddenMobile: true,
      icon: 'hugeicons:settings-01',
    },
  ];
  currentRouter = this.routerList[0];
  currentQuery = {};
  currentTitle = '';
  documentHeight = 0;
  isSideBarActive(routerInfo: any, currentRouter: any) {
    const pathname = routerInfo.pathname;
    const path = routerInfo.searchParams?.get ? routerInfo.searchParams.get('path') : routerInfo.query?.path;

    if (pathname == currentRouter.href && !path) {
      return true;
    }
    if (path == currentRouter.title) {
      return true;
    }
    return false;
  }

  locale = new StorageState({ key: 'language', default: 'en' });
  locales = [
    { value: 'en', label: 'English' },
    { value: 'zh', label: '简体中文' },
    { value: 'zh-tw', label: '繁體中文' },
    { value: 'vi', label: 'Tiếng Việt' },
    { value: 'tr', label: 'Türkçe' },
    { value: 'ka', label: 'ქართული' },
    { value: 'de', label: 'Deutsch' },
    { value: 'es', label: 'Español' },
    { value: 'fr', label: 'Français' },
    { value: 'pt', label: 'Português' },
    { value: 'pl', label: 'Polish' },
    { value: 'ru', label: 'Русский' },
    { value: 'uk', label: 'Українська' },
    { value: 'ko', label: '한국어' },
    { value: 'ja', label: '日本語' },
    { value: 'nl', label: 'Nederlands' },
  ].filter(({ value }) => !isIOSApp || value === 'en' || value === 'zh');

  changeLanugage(i18n, locale: string) {
    const language = isIOSApp ? iosLanguage(locale) : locale;
    if (!language) return;
    if (i18n.language !== language) i18n.changeLanguage(language);
    this.locale.save(language);
  }

  isOnline: boolean = typeof window !== 'undefined' ? window.navigator.onLine : true;

  setOnlineStatus = (status: boolean) => {
    this.isOnline = status;
  };

  useInitApp() {
    const location = useLocation()
    const [searchParams] = useSearchParams()

    const viewport = window.visualViewport;
    const documentHeight = () => {
      const style = document.documentElement.style;
      this.documentHeight = window.innerHeight;
      style.setProperty('--doc-height', `${window.innerHeight}px`);
      // A keyboard can cover a fixed sheet while the page keeps its original height.
      const visible = viewport?.scale === 1 ? viewport : null;
      style.setProperty('--visible-height', `${visible?.height ?? window.innerHeight}px`);
      style.setProperty('--visible-top', `${visible?.offsetTop ?? 0}px`);
    };

    useEffect(() => {
      const handleOnline = () => this.setOnlineStatus(true);
      const handleOffline = () => this.setOnlineStatus(false);

      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      documentHeight();
      window.addEventListener('resize', documentHeight);
      viewport?.addEventListener('resize', documentHeight);
      viewport?.addEventListener('scroll', documentHeight);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('resize', documentHeight);
        viewport?.removeEventListener('resize', documentHeight);
        viewport?.removeEventListener('scroll', documentHeight);
      };
    }, []);

    useEffect(() => {
      const route = this.routerList.find(item => this.isSideBarActive({ pathname: location.pathname, searchParams }, item));
      this.currentRouter = route || this.routerList[0];
      const labels = { all: 'all-notes', blinko: 'quick-capture', notes: 'long-notes' };
      const pages = { '/review': 'daily-review', '/detail': 'detail', '/ai': 'agent-chat' };
      this.currentTitle = pages[location.pathname] || labels[this.currentRouter.title] || this.currentRouter.title;
    }, [location.pathname, searchParams, this.routerList.length]);

    useEffect(() => {
      this.currentQuery = searchParams;
    }, [searchParams]);
  }

  sidebarWidth = new StorageState<number>({
    key: 'sidebar-width',
    default: 250,
    validate: (value: number) => {
      if (value < 220) return 220;
      if (value > 400) return 400;
      return value;
    },
  });

  sidebarCollapsed = new StorageState<boolean>({
    key: 'sidebar-collapsed',
    default: false,
  });

  private resizeOffset = 0;
  isResizing = false;
  isDragging = false;

  get isSidebarCollapsed() {
    return this.sidebarCollapsed.value;
  }

  get sideBarWidth() {
    return this.isSidebarCollapsed ? 64 : this.sidebarWidth.value;
  }

  set sideBarWidth(value: number) {
    if (!this.isSidebarCollapsed) {
      this.sidebarWidth.save(value);
    }
  }

  startResizing = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    this.resizeOffset = e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
    this.isResizing = true;
    this.isDragging = true;
    document.addEventListener('mousemove', this.handleMouseMove);
    document.addEventListener('mouseup', this.stopResizing);
  };

  handleMouseMove = (e: MouseEvent) => {
    if (!this.isResizing || this.isSidebarCollapsed) return;

    e.preventDefault();
    const newWidth = Math.max(220, Math.min(400, e.clientX - this.resizeOffset));
    this.sidebarWidth.save(newWidth);
  };

  stopResizing = () => {
    this.isResizing = false;
    setTimeout(() => {
      this.isDragging = false;
    }, 50);
    document.removeEventListener('mousemove', this.handleMouseMove);
    document.removeEventListener('mouseup', this.stopResizing);
  };

  toggleSidebar = () => {
    const newCollapsed = !this.isSidebarCollapsed;
    this.sidebarCollapsed.save(newCollapsed);
  };

  collapseSidebar = () => {
    this.sidebarCollapsed.save(false);
  };
}
