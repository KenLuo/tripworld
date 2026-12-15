import Link from "next/link";

import { airportLabel } from "@/places/airports";
import { tripTravelDates } from "@/trip/travel";

import { CalendarIcon, MoonIcon } from "../_ui/icons";
import { seasonClass, seasonName, seasonOf } from "../_ui/season";
import { segmentDates, shortDate } from "./format";

// 行程頁上方的封面：依各城市段的季節做漸層，下方是分頁（城市與天數、每日行程）。

type HeroProps = {
  trip: {
    id: string;
    title: string;
    subtitle: string | null;
    theme: string | null;
    startDate: string;
    timezone: string;
    originAirport: string | null;
    arriveOffsetDays: number;
    homeOffsetDays: number;
  };
  segments: { nights: number; city: { name: string } }[];
  active: "segments" | "days" | "places" | "tips" | "proposals" | "usage" | "preflight";
};

export function TripHero({ trip, segments, active }: HeroProps) {
  const dates = segmentDates(trip.startDate, segments.map((s) => s.nights));
  const seasons = dates.map((d) => seasonOf(d.checkIn, trip.timezone));
  const first = seasons[0] ?? seasonOf(trip.startDate, trip.timezone);
  const totalNights = segments.reduce((sum, s) => sum + s.nights, 0);
  const travel = tripTravelDates({ ...trip, totalNights });

  return (
    <>
      <section>
        <div className={`${seasonClass(first)} bg-[linear-gradient(160deg,var(--s-soft)_0%,var(--s-bg)_45%,var(--paper)_100%)]`}>
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 pt-8 pb-6 sm:px-6 lg:px-8 lg:pt-12">
            <Link href="/trips" className="text-sm text-muted hover:text-ink">
              ← 我的行程
            </Link>
            <h1 className="font-display text-3xl leading-tight sm:text-4xl lg:text-5xl">{trip.title}</h1>
            {trip.subtitle && <p className="font-display text-lg text-muted">{trip.subtitle}</p>}
            {trip.theme && <p className="max-w-2xl text-ink/80">{trip.theme}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink/80">
              <span className="flex items-center gap-1.5" data-testid="hero-dates">
                <CalendarIcon size={16} />
                {shortDate(travel.departDate)}
                {trip.originAirport && ` 從${airportLabel(trip.originAirport)}`}出發 – {shortDate(travel.homeDate)} 回到家
              </span>
              <span className="flex items-center gap-1.5">
                <MoonIcon size={16} />在當地 {totalNights} 晚
              </span>
              <Link href={`/trips/${trip.id}/view`} className="rounded-full border border-season-accent bg-card/70 px-3 py-1 text-season-deep hover:bg-card">
                帶出門看 →
              </Link>
            </div>
            {/* 季節色帶：每段依晚數佔比，顏色是入住當時的季節 */}
            <div className="mt-3 flex flex-col gap-1.5" aria-label="各城市段的季節">
              <div className="flex h-2 overflow-hidden rounded-full">
                {segments.map((segment, index) => (
                  <span
                    key={index}
                    className={`${seasonClass(seasons[index])} bg-season-accent`}
                    style={{ flexGrow: segment.nights, flexBasis: 0 }}
                  />
                ))}
              </div>
              <div className="flex text-xs text-muted">
                {segments.map((segment, index) => (
                  <span key={index} className="min-w-0 truncate pr-1" style={{ flexGrow: segment.nights, flexBasis: 0 }}>
                    {segment.city.name}・{seasonName(seasons[index])}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* 分頁列捲動時固定在頂端列下方（#122）。高度固定 2.75rem，頁面內其他 sticky 元素的 top 要加上這 2.75rem。 */}
      <div className="sticky top-14 z-20 border-b border-line/70 bg-paper/95 backdrop-blur">
        <nav className="mx-auto flex h-11 max-w-6xl gap-1 overflow-x-auto px-4 whitespace-nowrap sm:px-6 lg:px-8" aria-label="行程分頁">
          <Tab href={`/trips/${trip.id}`} current={active === "segments"}>
            城市與天數
          </Tab>
          <Tab href={`/trips/${trip.id}/days`} current={active === "days"}>
            每日行程
          </Tab>
          <Tab href={`/trips/${trip.id}/places`} current={active === "places"}>
            景點與住宿
          </Tab>
          <Tab href={`/trips/${trip.id}/tips`} current={active === "tips"}>
            行程資訊
          </Tab>
          <Tab href={`/trips/${trip.id}/proposals`} current={active === "proposals"}>
            AI 提案
          </Tab>
          <Tab href={`/trips/${trip.id}/ai-usage`} current={active === "usage"}>
            AI 用量
          </Tab>
        </nav>
      </div>
    </>
  );
}

function Tab({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`-mb-px flex items-center border-b-2 px-3 text-sm ${current ? "border-brand font-semibold text-ink" : "border-transparent text-muted hover:text-ink"}`}
    >
      {children}
    </Link>
  );
}
