import {
  ArrowLeft as LucideArrowLeft,
  ArrowUp as LucideArrowUp,
  Check as LucideCheck,
  ChevronDown as LucideChevronDown,
  ChevronRight as LucideChevronRight,
  ChevronUp as LucideChevronUp,
  CircleAlert as LucideCircleAlert,
  Copy as LucideCopy,
  Ellipsis as LucideEllipsis,
  FileText as LucideFileText,
  Maximize2 as LucideMaximize2,
  Plus as LucidePlus,
  Square as LucideSquare,
  X as LucideX,
  type LucideIcon,
  type LucideProps
} from "lucide-react";
import { cn } from "../../lib/utils.js";

type IconProps = Omit<LucideProps, "ref"> & {
  className?: string;
};

type IconDefaults = Partial<Omit<IconProps, "className">>;

function createIcon(Component: LucideIcon, defaults: IconDefaults = {}) {
  return function Icon({ className, ...props }: IconProps) {
    return (
      <Component
        aria-hidden="true"
        size={15}
        strokeWidth={1.75}
        {...defaults}
        {...props}
        className={cn("size-[15px] shrink-0", className)}
      />
    );
  };
}

export const PlusIcon = createIcon(LucidePlus);

export const ChevronRightIcon = createIcon(LucideChevronRight);

export const ArrowLeftIcon = createIcon(LucideArrowLeft);

export const ChevronDownIcon = createIcon(LucideChevronDown);

export const ChevronUpIcon = createIcon(LucideChevronUp);

export const MoreHorizontalIcon = createIcon(LucideEllipsis, {
  strokeWidth: 1.25
});

export const SendUpIcon = createIcon(LucideArrowUp);

export const StopFilledIcon = createIcon(LucideSquare, {
  fill: "currentColor",
  stroke: "none"
});

export const AlertCircleIcon = createIcon(LucideCircleAlert);

export const CheckIcon = createIcon(LucideCheck);

export const CopyIcon = createIcon(LucideCopy);

export const FileTextIcon = createIcon(LucideFileText);

export const XIcon = createIcon(LucideX);

export const MaximizeIcon = createIcon(LucideMaximize2);
