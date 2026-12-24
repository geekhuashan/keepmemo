import type { BlinkoStore } from '@/store/blinkoStore';

const SEARCH_FILTER_QUERY_KEYS = ['searchText', 'tagId', 'withoutTag', 'withFile', 'withLink', 'hasTodo', 'isShare', 'from', 'to'] as const;

export const clearSearchState = (blinkoStore: BlinkoStore) => {
  blinkoStore.searchText = '';
  blinkoStore.globalSearchTerm = '';
  blinkoStore.noteListFilterConfig.tagId = null;
  blinkoStore.noteListFilterConfig.withoutTag = false;
  blinkoStore.noteListFilterConfig.withFile = false;
  blinkoStore.noteListFilterConfig.withLink = false;
  blinkoStore.noteListFilterConfig.hasTodo = false;
  blinkoStore.noteListFilterConfig.isShare = null;
  blinkoStore.noteListFilterConfig.startDate = null;
  blinkoStore.noteListFilterConfig.endDate = null;
};

export const getSearchWithClearedFilters = (searchParams: URLSearchParams) => {
  const nextSearchParams = new URLSearchParams(searchParams);

  SEARCH_FILTER_QUERY_KEYS.forEach((key) => {
    nextSearchParams.delete(key);
  });

  const search = nextSearchParams.toString();
  return search ? `?${search}` : '';
};
