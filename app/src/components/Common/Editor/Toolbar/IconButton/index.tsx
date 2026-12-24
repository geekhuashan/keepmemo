import { Icon } from '@/components/Common/Iconify/icons';
import { Tooltip } from "@heroui/react";
import { motion } from "motion/react";
import { observer } from "mobx-react-lite";
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from 'usehooks-ts';

export const IconButton = observer(({ tooltip, icon, onClick, classNames, children, size = 20, containerSize }: {
  tooltip: string | React.ReactNode,
  icon: string | any,
  onClick?: (e) => void,
  classNames?: {
    base?: string,
    icon?: string,
  },
  children?: any,
  size?: number,
  containerSize?: number
}) => {
  const { t } = useTranslation()
  const canHover = useMediaQuery('(hover: hover) and (pointer: fine)');
  return (
    <Tooltip content={typeof tooltip == 'string' ? t(tooltip) : tooltip} isDisabled={!canHover} placement="bottom" delay={300}>
      <motion.div
        role="button" tabIndex={0} aria-label={typeof tooltip === 'string' ? t(tooltip) : undefined}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
        whileTap={{ y: 1 }}
        className={`keepmemo-tool hover:bg-hover !transition-all duration-200 cursor-pointer rounded-md flex items-center justify-center ${classNames?.base}`}
        style={containerSize ? { width: containerSize, height: containerSize } : undefined}
        onClick={e => {
          onClick?.(e)
        }}
      >
        {typeof icon === 'string' && icon.includes('svg') ? (
          <div dangerouslySetInnerHTML={{ __html: icon }} className={`w-[${size}px] h-[${size}px] flex items-center justify-center ${classNames?.icon}`} />
        ) : (
          <Icon icon={icon} className={classNames?.icon} width={size} height={size} />
        )}
        {children}
      </motion.div>
    </Tooltip>
  )
})
