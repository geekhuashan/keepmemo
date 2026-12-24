import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { AiInput } from '@/components/BlinkoAi/aiInput';
import { BlinkoChatBox } from '@/components/BlinkoAi/aiChatBox';
import { Icon } from '@/components/Common/Iconify/icons';
import { useAgent } from '@/components/Agent/context';
import { RootStore } from '@/store';
import { AiStore } from '@/store/aiStore';
import { BlinkoStore } from '@/store/blinkoStore';

const AIPage = observer(() => {
  const { t, i18n } = useTranslation();
  const ai = RootStore.Get(AiStore);
  const config = RootStore.Get(BlinkoStore).config.value;
  const hasModel = !!(config?.mainModelId || config?.hasMainModel);
  const agent = useAgent();
  const roles = [
    { name: 'writing', icon: 'hugeicons:quill-write-02' },
    { name: 'coding', icon: 'solar:code-bold' },
    { name: 'translation', icon: 'hugeicons:message-translate' },
  ];

  return (
    <div className={`keepmemo-chat ${ai.isChatting ? 'is-chatting' : ''}`}>
      {ai.isChatting ? (
        <div className="flex-1 min-h-0">
          <BlinkoChatBox />
        </div>
      ) : (
        <div className="keepmemo-chat-intro">
          <h2>{t('chat-start')}</h2>
          {hasModel && (
            <div className="keepmemo-chat-roles">
              {roles.map(({ name, icon }) => (
                <button key={name} type="button" onClick={() => ai.newRoleChat(t('ai-prompt-' + name, { lang: i18n.language }))}>
                  <Icon icon={icon} width={17} height={17} />
                  {t(name)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <AiInput disabled={!hasModel} />
      {config && !hasModel && (
        <div className="keepmemo-chat-hint">
          <span>{t('chat-needs-model')}</span>
          <button type="button" onClick={() => agent.open('organize', ai.selectedSourceIds)}>
            {t('agent-hand-off')} →
          </button>
        </div>
      )}
      {hasModel && !ai.isChatting && ai.withTools.value && (
        <div className="keepmemo-chat-roles">
          {['summary', 'tasks', 'connections'].map(key => (
            <button key={key} type="button" onClick={() => { ai.input = t('agent-prompt-' + key); }}>
              {t('agent-action-' + key)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

export default AIPage;
