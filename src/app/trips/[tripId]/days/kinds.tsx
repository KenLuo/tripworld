import {
  BagIcon,
  BedIcon,
  MealIcon,
  NoteIcon,
  PinIcon,
  PlaneIcon,
  SunIcon,
  TicketIcon,
  TrainIcon,
} from "../../../_ui/icons";

export const KIND_META = {
  sight: { label: "景點", Icon: PinIcon },
  meal: { label: "餐食", Icon: MealIcon },
  shopping: { label: "購物", Icon: BagIcon },
  activity: { label: "活動", Icon: TicketIcon },
  transit: { label: "交通", Icon: TrainIcon },
  lodging: { label: "住宿", Icon: BedIcon },
  flight: { label: "航班", Icon: PlaneIcon },
  free: { label: "自由活動", Icon: SunIcon },
  note: { label: "提醒", Icon: NoteIcon },
} as const;

export type ItemKind = keyof typeof KIND_META;
export const ITEM_KINDS = Object.keys(KIND_META) as ItemKind[];
