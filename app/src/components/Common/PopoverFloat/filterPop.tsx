import { Icon } from '@/components/Common/Iconify/icons';
import { Popover, PopoverContent, PopoverTrigger, Select, SelectItem, Button, Radio, RadioGroup } from "@heroui/react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { getSearchWithClearedFilters } from "@/lib/searchFilters";
import { useEffect, useState } from "react";
import { RangeCalendar } from "@heroui/react";
import { today, getLocalTimeZone, parseDate } from "@internationalized/date";
import dayjs from "@/lib/dayjs";
import TagSelector from "@/components/Common/TagSelector";

export default function FilterPop({ label }: { label?: string }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();

  const [isOpen, setIsOpen] = useState(false);
  const [dateRange, setDateRange] = useState<{
    start: any;
    end: any;
  }>({
    start: null,
    end: null
  });
  const [focusedValue, setFocusedValue] = useState(today(getLocalTimeZone()));
  const [tagStatus, setTagStatus] = useState<string>("all");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedCondition, setSelectedCondition] = useState<string | null>(null);

  const conditions = [
    { label: t('has-link'), value: 'hasLink' },
    { label: t('has-file'), value: 'hasFile' },
    { label: t('public'), value: 'isShare' },
    { label: t('has-todo'), value: 'hasTodo' },
  ];

  useEffect(() => {
    if (!isOpen) return;
    const start = params.get('from');
    const end = params.get('to') || start;
    const valid = start && end && [start, end].every(date => dayjs(date).isValid() && dayjs(date).format('YYYY-MM-DD') === date);
    setDateRange(valid ? { start: parseDate(start), end: parseDate(end) } : { start: null, end: null });
    setTagStatus(params.has('withoutTag') ? 'without' : params.has('tagId') ? 'with' : 'all');
    setSelectedTag(params.get('tagId'));
    setSelectedCondition(params.has('withLink') ? 'hasLink' : params.has('withFile') ? 'hasFile'
      : params.has('isShare') ? 'isShare' : params.has('hasTodo') ? 'hasTodo' : null);
  }, [isOpen, params]);

  const handleApplyFilter = () => {
    const next = new URLSearchParams(getSearchWithClearedFilters(params));
    if (params.has('searchText')) next.set('searchText', params.get('searchText')!);
    if (dateRange.start && dateRange.end) {
      next.set('from', dateRange.start.toString());
      next.set('to', dateRange.end.toString());
    }
    if (tagStatus === 'with' && selectedTag) next.set('tagId', selectedTag);
    if (tagStatus === 'without') next.set('withoutTag', '1');
    if (selectedCondition) {
      const key = selectedCondition === 'hasFile' ? 'withFile' : selectedCondition === 'hasLink' ? 'withLink' : selectedCondition;
      next.set(key, '1');
    }
    setParams(next);
    setIsOpen(false);
  };

  const handleReset = () => {
    setParams(getSearchWithClearedFilters(params));
    setIsOpen(false);
  };

  return (
    <Popover placement={label ? "bottom" : "bottom-end"} isOpen={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger>
        <Button isIconOnly={!label} size="sm" variant="light" className={label ? 'keepmemo-title-filter' : 'keepmemo-icon keepmemo-filter'} aria-label={[label, t('filter-notes')].filter(Boolean).join(' ')} title={t('filter-notes')}>
          {label ? <>
            <span className="truncate">{label}</span>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="m3.5 6 4.5 4.5L12.5 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </> : <Icon icon="tabler:adjustments-horizontal" width="19" height="19" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <div className="p-3 flex flex-col gap-4 w-[min(310px,86vw)] max-h-[75dvh] overflow-y-auto">
          <div className="flex flex-col gap-2">
            <div className="text-sm font-medium flex items-center gap-2">
              <Icon icon="solar:sort-by-time-broken" width="24" height="24" />
              {t('time-range')}
            </div>
            <Popover placement="bottom" classNames={{
              content: [
                "p-0 bg-transparent border-none shadow-none",
              ],
            }}>
              <PopoverTrigger>
                <div className="flex items-center gap-2 bg-default-100 rounded-lg p-3">
                  <Icon icon="solar:calendar-bold" className="text-default-500" width="20" height="20" />
                  <div className="flex items-center gap-2">
                    <span className="text-sm">
                      {dateRange.start ? dateRange.start.toString() : t('start-date')}
                    </span>
                    <span className="text-default-500">{t('to')}</span>
                    <span className="text-sm">
                      {dateRange.end ? dateRange.end.toString() : t('end-date')}
                    </span>
                  </div>
                </div>
              </PopoverTrigger>
              <PopoverContent>
                <div className="flex flex-col gap-2">
                  <RangeCalendar
                    className="bg-background"
                    value={dateRange.start && dateRange.end ? dateRange : undefined}
                    onChange={setDateRange}
                    focusedValue={focusedValue}
                    onFocusChange={setFocusedValue}
                  />
                </div>
              </PopoverContent>
            </Popover>
          </div>

          <div className="flex flex-col gap-2">
            <div className="text-sm font-medium flex items-center gap-2">
              <Icon icon="fluent:tag-search-24-regular" width="20" height="20" />
              {t('tag-status')}
            </div>
            <Select
              selectedKeys={[tagStatus]}
              onChange={(e) => setTagStatus(e.target.value)}
              className="w-full"
              classNames={{
                trigger: "h-12",
              }}
              labelPlacement="outside"
              placeholder={t('select-tag-status')}
              renderValue={(items) => {
                const item = items[0];
                const getIcon = (value: string) => {
                  switch (value) {
                    case 'all':
                      return <Icon icon="solar:notes-bold" width="20" height="20" />;
                    case 'with':
                      return <Icon icon="lucide:tags" width="20" height="20" />;
                    case 'without':
                      return <Icon icon="majesticons:tag-off-line" width="20" height="20" />;
                    default:
                      return null;
                  }
                };
                return (
                  <div className="flex items-center gap-2">
                    {getIcon(item?.key as string)}
                    <span>{item?.textValue}</span>
                  </div>
                );
              }}
            >
              {[
                { key: 'all', label: t('all'), icon: <Icon icon="solar:notes-bold" width="20" height="20" /> },
                { key: 'with', label: t('with-tags'), icon: <Icon icon="lucide:tags" width="20" height="20" /> },
                { key: 'without', label: t('without-tags'), icon: <Icon icon="majesticons:tag-off-line" width="20" height="20" /> }
              ].map((item) => (
                <SelectItem key={item.key} textValue={item.label}>
                  <div className="flex gap-2 items-center">
                    {item.icon}
                    <span className="text-small">{item.label}</span>
                  </div>
                </SelectItem>
              ))}
            </Select>
          </div>

          {tagStatus === "with" && (
            <div className="flex flex-col gap-2">
              <div className="text-sm font-medium flex items-center gap-2">
                <Icon icon="solar:tags-bold" width="20" height="20" />
                {t('select-tags')}
              </div>
              
              <TagSelector
                selectedTag={selectedTag}
                onSelectionChange={(key) => setSelectedTag(key)}
              />
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="text-sm font-medium flex items-center gap-2">
              <Icon icon="material-symbols:conditions" width="20" height="20" />
              {t('additional-conditions')}
            </div>
            <RadioGroup
              value={selectedCondition || ""}
              onValueChange={setSelectedCondition}
            >
              <Radio value="">{t('no-condition')}</Radio>
              {conditions.map(condition => (
                <Radio key={condition.value} value={condition.value}>
                  {condition.label}
                </Radio>
              ))}
            </RadioGroup>
          </div>

          <div className="flex gap-2">
            <Button
              color="primary"
              onClick={handleApplyFilter}
              className="flex-1"
              startContent={<Icon icon="tabler:filter-bolt" width="20" height="20" />}
            >
              {t('apply-filter')}
            </Button>
            <Button
              variant="flat"
              onClick={handleReset}
              className="flex-1"
              startContent={<Icon icon="fluent:arrow-reset-20-filled" width="20" height="20" />}
            >
              {t('reset')}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
