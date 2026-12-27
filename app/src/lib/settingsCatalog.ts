// Search shares the setting labels and keywords without loading the settings UI.
const allSettings = [
  {
    key: 'basic',
    title: 'basic-information',
    icon: 'tabler:tool',
    requireAdmin: false,
    keywords: ['basic', 'information', '基本信息', '基础设置'],
  },
  {
    key: 'prefer',
    title: 'preference',
    icon: 'tabler:settings-2',
    requireAdmin: false,
    keywords: ['preference', 'theme', 'language', '偏好设置', '主题', '语言'],
  },
  {
    key: 'hotkey',
    title: 'hotkeys',
    icon: 'material-symbols:keyboard',
    requireAdmin: false,
    keywords: ['hotkey', 'shortcut', 'keyboard', 'desktop', '快捷键', '热键', '桌面'],
  },
  {
    key: 'user',
    title: 'user-list',
    icon: 'tabler:users',
    requireAdmin: true,
    keywords: ['user', 'users', '用户', '用户列表'],
  },
  {
    key: 'ai',
    title: 'AI',
    icon: 'hugeicons:ai-beautify',
    requireAdmin: true,
    keywords: ['ai', 'artificial intelligence', '人工智能'],
  },
  {
    key: 'httpproxy',
    title: 'http-proxy',
    icon: 'tabler:cloud-network',
    requireAdmin: true,
    keywords: ['proxy', 'http', 'connection', '代理', 'HTTP代理'],
  },
  {
    key: 'task',
    title: 'schedule-task',
    icon: 'tabler:list-check',
    requireAdmin: true,
    keywords: ['task', 'schedule', '任务', '定时任务'],
  },
  {
    key: 'storage',
    title: 'storage',
    icon: 'tabler:database',
    requireAdmin: true,
    keywords: ['storage', 'database', '存储', '数据库'],
  },
  {
    key: 'music',
    title: 'music-settings',
    icon: 'tabler:music',
    requireAdmin: true,
    keywords: ['music', '音乐设置'],
  },
  {
    key: 'import',
    title: 'import',
    icon: 'tabler:file-import',
    requireAdmin: true,
    keywords: ['import', 'data', '导入', '数据导入'],
  },
  {
    key: 'sso',
    title: 'sso-settings',
    icon: 'tabler:key',
    requireAdmin: true,
    keywords: ['sso', 'single sign on', '单点登录'],
  },
  {
    key: 'export',
    title: 'export',
    icon: 'tabler:file-export',
    requireAdmin: false,
    keywords: ['export', 'data', '导出', '数据导出'],
  },
  {
    key: 'plugin',
    title: 'plugin-settings',
    icon: 'hugeicons:plug-socket',
    requireAdmin: true,
    keywords: ['plugin', 'plugins', '插件', '插件设置'],
  },
  {
    key: 'about',
    title: 'about',
    icon: 'tabler:info-circle',
    requireAdmin: false,
    keywords: ['about', 'information', '关于', '信息'],
  },
] as const;

export type SettingItem = typeof allSettings[number];

export function availableSettings(admin: boolean, desktop: boolean) {
  return allSettings.filter(item => (!item.requireAdmin || admin) && (item.key !== 'hotkey' || desktop));
}
