import { useTranslation } from "react-i18next";
import { Button } from "@heroui/react";
import { Icon } from '@/components/Common/Iconify/icons';

interface Action {
  icon: string;
  text: string;
  isDeleteButton?: boolean;
  onClick: () => void;
}

interface MultiSelectToolbarProps {
  show: boolean;
  actions: Action[];
  onClose: () => void;
}

export const MultiSelectToolbar = ({ show, actions, onClose }: MultiSelectToolbarProps) => {
  const { t } = useTranslation();
  if (!show) return null;

  return (
    <div className="keepmemo-batch fixed left-1/2 -translate-x-1/2 z-50">
      <div className="bg-background rounded-2xl shadow-lg p-2 flex items-center md:gap-2 border border-border">
        {actions.map((action, index) => (
          <Button
            key={index}
            aria-label={action.text}
            className="max-md:flex-1 max-md:flex-col max-md:min-w-0 max-md:h-14 max-md:px-0 max-md:text-xs max-md:gap-1"
            size="md"
            color={action.isDeleteButton ? "danger" : "default"}
            variant="light"
            startContent={<Icon icon={action.icon} width={18} height={18} />}
            onPress={action.onClick}
          >
            {action.text}
          </Button>
        ))}
        <Button
          aria-label={t("close")} className="w-12 h-12 min-w-0"
          size="md"
          variant="light"
          isIconOnly
          startContent={<Icon icon="material-symbols:close" />}
          onPress={onClose}
        />
      </div>
    </div>
  );
};
