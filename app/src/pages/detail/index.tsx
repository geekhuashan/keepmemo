import { ScrollArea } from "@/components/Common/ScrollArea";
import { RootStore } from "@/store";
import { BlinkoStore } from "@/store/blinkoStore";
import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useLocation, useSearchParams } from 'react-router-dom';
import { BlinkoCard } from "@/components/BlinkoCard";
import { LoadingAndEmpty } from "@/components/Common/LoadingAndEmpty";

const Detail = observer(() => {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const blinko = RootStore.Get(BlinkoStore);
  const noteId = Number(searchParams.get('id'));
  const note = blinko.noteDetail.value?.id === noteId ? blinko.noteDetail.value : undefined;

  useEffect(() => {
    if (Number.isSafeInteger(noteId) && noteId > 0) {
      blinko.noteDetail.call({ id: noteId });
    }
  }, [location.pathname, noteId, blinko.updateTicker, blinko.forceQuery]);

  return (
    <ScrollArea fixMobileTopBar>
      <div className="max-w-[800px] mx-auto p-4">
        <LoadingAndEmpty
          isLoading={blinko.noteDetail.loading.value}
          isEmpty={!note}
        />

        {note && (
          <BlinkoCard
            blinkoItem={note}
            defaultExpanded={false}
            glassEffect={false}
          />
        )}
      </div>
    </ScrollArea>
  );
});

export default Detail;
