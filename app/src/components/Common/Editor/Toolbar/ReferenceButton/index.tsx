import { observer } from 'mobx-react-lite'
import { EditorStore } from '../../editorStore'
import { BlinkoSelectNote } from '@/components/Common/BlinkoSelectNote'

interface Props {
  store: EditorStore
}

export const ReferenceButton = observer(({ store }: Props) => {
  return (
    <BlinkoSelectNote
      onSelect={(item) => {
        if (store.references?.includes(item.id)) return;
        store.addReference(item.id);
      }}
      blackList={store.references}
    />
  )
})
