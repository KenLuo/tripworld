import { clock, slot, type TripSeed } from "./types";

// 廣島散步（2026-06-04 至 06-09），轉錄自 docs/reference/hiroshima-trip-data.js。
// 對應方式與無法表達的內容見 docs/seed-data.md。
//
// - 項目標題、說明、景點卡文字一律照抄原檔，不改寫。
// - 原檔有鐘點的項目用鐘點，其餘用所在的時段（上午、下午、傍晚、全天）。
// - 原檔沒有記錄門票與開放時間的取得日期，以出發日作為「不晚於」的日期。

const INFO_FETCHED_AT = "2026-06-04T00:00:00+09:00";

export const hiroshima: TripSeed = {
  key: "hiroshima",
  trip: {
    title: "廣島散步",
    subtitle: "ひろしま さんぽ",
    theme: "歷史 · 海景 · 小島 · 慢生活 — 瀨戶內海的六日小旅行",
    startDate: "2026-06-04",
    timezone: "Asia/Tokyo",
    status: "completed",
  },

  places: {
    // 城市段
    miyajima: { kind: "area", name: "宮島", localName: "宮島", countryCode: "JP" },
    hiroshima: { kind: "city", name: "廣島", localName: "広島", countryCode: "JP" },
    // 機場與飯店
    tpe: { kind: "airport", name: "桃園國際機場", countryCode: "TW" },
    hij: { kind: "airport", name: "廣島機場", localName: "広島空港", countryCode: "JP" },
    miyajimaHotel: { kind: "hotel", name: "宮島別莊飯店", countryCode: "JP" },
    cityHotel: { kind: "hotel", name: "廣場飯店廣島南口", countryCode: "JP" },
    // 景點（有介紹卡者與原檔 12 張卡一一對應）
    itsukushima: { kind: "sight", name: "嚴島神社", localName: "厳島神社", countryCode: "JP" },
    omotesando: { kind: "shop", name: "宮島表參道商店街", localName: "宮島表参道商店街", countryCode: "JP" },
    daishoin: { kind: "sight", name: "大聖院", localName: "大聖院", countryCode: "JP" },
    senjokaku: { kind: "sight", name: "千疊閣・多寶塔", localName: "千畳閣・多宝塔", countryCode: "JP" },
    peace: {
      kind: "sight",
      name: "和平紀念公園・原爆圓頂",
      localName: "平和記念公園・原爆ドーム",
      countryCode: "JP",
    },
    // 原檔「廣島城・縮景園」是一張卡；擇一項目另外需要兩個各自的地點。
    castleCard: { kind: "area", name: "廣島城・縮景園", localName: "広島城・縮景園", countryCode: "JP" },
    castle: { kind: "sight", name: "廣島城", localName: "広島城", countryCode: "JP" },
    shukkeien: { kind: "sight", name: "縮景園", localName: "縮景園", countryCode: "JP" },
    hondori: { kind: "shop", name: "本通商店街・八丁堀", localName: "本通商店街・八丁堀", countryCode: "JP" },
    yumetown: { kind: "shop", name: "夢之城廣島購物中心", countryCode: "JP" },
    senkoji: { kind: "sight", name: "千光寺・纜車", localName: "千光寺ロープウェイ", countryCode: "JP" },
    catAlley: { kind: "sight", name: "貓之細道", localName: "猫の細道", countryCode: "JP" },
    tenneiji: { kind: "sight", name: "天寧寺三重塔", localName: "天寧寺三重塔", countryCode: "JP" },
    ramen: { kind: "restaurant", name: "尾道拉麵", localName: "尾道ラーメン", countryCode: "JP" },
    okunoshima: { kind: "sight", name: "大久野島（兔子島）", localName: "大久野島", countryCode: "JP" },
  },

  bookings: {
    ci112: {
      kind: "flight",
      status: "booked",
      airline: "中華航空",
      flightNumber: "CI112",
      departAirport: "tpe",
      arriveAirport: "hij",
      departAt: "2026-06-04T07:15:00+08:00",
      arriveAt: "2026-06-04T10:35:00+09:00",
    },
    ci113: {
      kind: "flight",
      status: "booked",
      airline: "中華航空",
      flightNumber: "CI113",
      departAirport: "hij",
      arriveAirport: "tpe",
      departAt: "2026-06-09T11:35:00+09:00",
      arriveAt: "2026-06-09T13:15:00+08:00",
    },
    miyajimaHotel: { kind: "lodging", status: "booked", segment: 0, place: "miyajimaHotel" },
    cityHotel: { kind: "lodging", status: "booked", segment: 1, place: "cityHotel" },
  },

  segments: [
    {
      city: "miyajima",
      nights: 1,
      arrival: {
        legs: [
          { mode: "flight", from: "桃園機場", to: "廣島機場" },
          { mode: "bus", to: "廣島車站" },
          { mode: "train", from: "廣島", to: "宮島口" },
          { mode: "ferry", from: "宮島口", to: "宮島" },
        ],
      },
      days: [
        // 6/4（四）Day 1
        {
          primary: {
            title: "抵達日・宮島初體驗",
            localTitle: "宮島へ",
            summary: "從桃園飛抵廣島，一路搭到宮島住下，傍晚迎接嚴島神社的海上夕照。",
            items: [
              { kind: "flight", time: clock("07:15"), title: "搭乘 CI112 從桃園機場出發", booking: "ci112", place: "tpe" },
              { kind: "flight", time: clock("10:35"), title: "抵達廣島機場（HIJ）", booking: "ci112", place: "hij" },
              {
                kind: "transit",
                time: slot("morning"),
                title: "機場巴士至廣島車站，轉 JR 山陽本線至宮島口站（約 50 分）",
                arrival: { legs: [{ mode: "bus", to: "廣島車站" }, { mode: "train", from: "廣島", to: "宮島口" }] },
              },
              {
                kind: "transit",
                time: slot("morning"),
                title: "宮島口棧橋搭渡輪至宮島（約 10 分）",
                arrival: { legs: [{ mode: "ferry", from: "宮島口", to: "宮島" }] },
              },
              {
                kind: "lodging",
                time: slot("afternoon"),
                title: "Check-in 宮島別莊飯店",
                lodgingAction: "check_in",
                booking: "miyajimaHotel",
                place: "miyajimaHotel",
              },
              { kind: "meal", time: slot("afternoon"), title: "表參道商店街用午餐，品嚐在地牡蠣料理或廣島燒", place: "omotesando" },
              { kind: "shopping", time: slot("afternoon"), title: "漫步表參道商店街選購伴手禮", place: "omotesando" },
              { kind: "sight", time: clock("17:30"), title: "前往嚴島神社，觀賞海上鳥居夕照美景", place: "itsukushima" },
              { kind: "note", time: slot("evening"), title: "建議事先查宮島潮汐表，選滿潮或乾潮時段" },
            ],
          },
        },
      ],
    },
    {
      city: "hiroshima",
      nights: 4,
      arrival: {
        legs: [
          { mode: "ferry", from: "宮島", to: "宮島口" },
          { mode: "train", from: "宮島口", to: "廣島" },
        ],
      },
      days: [
        // 6/5（五）Day 2：移動日，歸屬抵達的廣島段
        {
          primary: {
            title: "宮島深度遊 → 廣島市區",
            localTitle: "宮島ふかぼり",
            summary: "清晨再訪寧靜的嚴島神社，走訪大聖院與千疊閣，午後移動回廣島市區。",
            items: [
              { kind: "sight", time: clock("06:30"), title: "早起再訪嚴島神社，體驗清晨寧靜氛圍（門票 ¥300）", place: "itsukushima" },
              { kind: "sight", time: slot("morning"), title: "參觀大聖院佛教寺廟", place: "daishoin" },
              { kind: "sight", time: slot("morning"), title: "前往千疊閣與多寶塔，俯瞰嚴島神社全景", place: "senjokaku" },
              {
                kind: "lodging",
                time: slot("afternoon"),
                title: "Check-out 後搭渡輪與 JR 返回廣島市區",
                lodgingAction: "check_out",
                booking: "miyajimaHotel",
                place: "miyajimaHotel",
                arrival: { legs: [{ mode: "ferry", to: "宮島口" }, { mode: "train", to: "廣島" }] },
              },
              {
                kind: "lodging",
                time: slot("afternoon"),
                title: "Check-in 廣場飯店廣島南口",
                lodgingAction: "check_in",
                booking: "cityHotel",
                place: "cityHotel",
              },
              { kind: "meal", time: slot("afternoon"), title: "於飯店附近用午餐" },
              { kind: "shopping", time: slot("evening"), title: "夢之城廣島購物中心（1–3 樓約 170 家店，營業至 21:00）", place: "yumetown" },
            ],
          },
        },
        // 6/6（六）Day 3
        {
          primary: {
            title: "和平歷史巡禮",
            localTitle: "平和への祈り",
            summary: "走訪原爆圓頂館與和平紀念資料館，在公園散步、登紙鶴塔，傍晚到本通吃廣島燒。",
            items: [
              {
                kind: "transit",
                time: slot("morning"),
                title: "搭廣島路面電車至「原爆ドーム前」站",
                arrival: { legs: [{ mode: "tram", to: "原爆ドーム前" }] },
              },
              { kind: "sight", time: slot("morning"), title: "參觀原爆圓頂館（UNESCO 世界遺產）", place: "peace" },
              { kind: "sight", time: slot("morning"), title: "廣島和平紀念資料館（建議 2–3 小時，門票 ¥200，7:30–19:00）", place: "peace" },
              { kind: "sight", time: slot("afternoon"), title: "和平紀念公園散步", place: "peace" },
              { kind: "sight", time: slot("afternoon"), title: "參觀紙鶴塔", place: "peace" },
              {
                kind: "sight",
                time: slot("afternoon"),
                title: "廣島城與縮景園二擇一",
                place: "castleCard",
                choices: ["castle", "shukkeien"],
              },
              { kind: "meal", time: slot("evening"), title: "至本通商店街用晚餐，體驗廣島燒", place: "hondori" },
            ],
          },
        },
        // 6/7（日）Day 4
        {
          primary: {
            title: "購物日",
            localTitle: "おかいもの",
            summary: "保留一整天，在本通商店街與八丁堀商圈盡情逛街——百貨、藥妝、電器一網打盡。",
            items: [
              { kind: "shopping", time: slot("all_day"), title: "本通商店街（東西長 577 公尺，超過 200 家店鋪）", place: "hondori" },
              { kind: "shopping", time: slot("all_day"), title: "八丁堀商圈：PARCO 廣島、廣島三越、福屋本店、SOGO 廣島", place: "hondori" },
              { kind: "note", time: slot("all_day"), title: "電器、藥妝、生活雜貨應有盡有" },
              { kind: "note", time: slot("all_day"), title: "交通：路面電車「八丁堀」「立町」「本通」站下車" },
              { kind: "note", time: slot("all_day"), title: "營業時間：多數店家 11:00–20:00 或 21:00" },
            ],
          },
        },
        // 6/8（一）Day 5，另有整天替換的備案
        {
          primary: {
            title: "尾道文青小旅行",
            localTitle: "尾道さんぽ",
            summary: "搭 JR 到尾道，纜車登千光寺看海，午後走貓之細道、拍三重塔、嚐尾道拉麵。",
            items: [
              {
                kind: "transit",
                time: slot("morning"),
                title: "廣島車站搭 JR 山陽本線至尾道站（約 1 小時）",
                arrival: { legs: [{ mode: "train", from: "廣島", to: "尾道" }] },
              },
              {
                kind: "transit",
                time: slot("morning"),
                title: "搭千光寺纜車至山頂",
                place: "senkoji",
                arrival: { legs: [{ mode: "ropeway" }] },
              },
              { kind: "sight", time: slot("morning"), title: "千光寺頂上展望台，俯瞰瀨戶內海美景", place: "senkoji" },
              { kind: "sight", time: slot("afternoon"), title: "千光寺參拜", place: "senkoji" },
              { kind: "sight", time: slot("afternoon"), title: "天寧寺三重塔拍照打卡", place: "tenneiji" },
              { kind: "sight", time: slot("afternoon"), title: "貓之細道散步（愛貓人必訪）", place: "catAlley" },
              { kind: "meal", time: slot("afternoon"), title: "尾道商店街午餐，品嚐尾道拉麵", place: "ramen" },
              { kind: "activity", time: slot("evening"), title: "尾道港口海岸散步" },
              {
                kind: "transit",
                time: slot("evening"),
                title: "返回廣島市區",
                arrival: { legs: [{ mode: "train", to: "廣島" }] },
              },
            ],
          },
          alternatives: [
            {
              label: "備案：兔子島",
              title: "大久野島（兔子島）",
              condition: "對尾道興趣不大時",
              summary: "若對尾道興趣不大，可改為前往兔子島大久野島（JR 至忠海站轉渡輪約 12 分）。",
              items: [],
            },
          ],
        },
        // 6/9（二）Day 6：離開當天
        {
          primary: {
            title: "賦歸",
            localTitle: "またね",
            summary: "飯店退房，搭機場巴士前往廣島機場，中午搭機返台。",
            items: [
              {
                kind: "lodging",
                time: slot("morning"),
                title: "飯店 Check-out",
                lodgingAction: "check_out",
                booking: "cityHotel",
                place: "cityHotel",
              },
              {
                kind: "transit",
                time: slot("morning"),
                title: "搭乘機場巴士至廣島機場",
                arrival: { legs: [{ mode: "bus", to: "廣島機場" }] },
              },
              { kind: "flight", time: clock("11:35"), title: "搭乘 CI113 返台", booking: "ci113", place: "hij" },
              { kind: "flight", time: clock("13:15"), title: "抵達桃園機場", booking: "ci113", place: "tpe" },
            ],
          },
        },
      ],
    },
  ],

  cards: [
    {
      place: "itsukushima",
      area: "宮島",
      isMustSee: true,
      blurb: "浮在海上的朱紅大鳥居，夕陽時分最動人。",
      sections: [
        {
          label: "介紹",
          body: [
            "世界文化遺產，建於海面上的朱紅社殿與大鳥居是日本最具代表性的景觀之一。",
            "漲潮時海水倒映，大鳥居彷彿飄浮在海面，宛如一幅水墨畫。",
            "退潮時則可走上沙灘，一路步行到鳥居腳下，仰望其巨大的朱紅柱身。",
            "行程安排了傍晚 17:30 的夕照時段，金橘色光線打在鳥居上是全程最美的一幕。",
            "清晨 6:30 再訪，人煙稀少，只有海風與鳥鳴，是截然不同的靜謐體驗。",
          ].join("\n\n"),
        },
        { label: "看點", body: "建於海上的朱紅社殿與大鳥居，是世界文化遺產，也是這趟旅程最期待的一幕。漲潮時鳥居彷彿浮於海面，退潮時則可步行走近鳥居腳下，兩種風情各有韻味。" },
        { label: "嚴島夕照", body: "6/4 傍晚 17:30–18:00 安排在此，看夕陽把海面與鳥居染成金橘色——這是全程的高光時刻。隔天清晨 6:30 再訪一次，體驗無人時的寧靜海風。" },
      ],
      tips: ["出發前查宮島潮汐表，挑滿潮或乾潮時段", "清晨開放 6:30 起，人最少", "夕照逆光，記得幫鳥居留一張剪影"],
      ticketInfo: "成人 ¥300",
      hoursInfo: "6:30 起開放",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "omotesando",
      area: "宮島",
      blurb: "燈籠下的牡蠣與廣島燒，伴手禮一條街。",
      sections: [
        { label: "看點", body: "通往嚴島神社的熱鬧老街，掛滿暖色燈籠。在地必嚐炭烤牡蠣、星鰻飯與宮島限定的廣島燒。" },
        { label: "伴手禮", body: "邊走邊吃的同時，挑選紅葉饅頭、宮島杓子與木工小物當伴手禮。" },
      ],
      tips: ["午餐就在這裡解決最方便", "現烤牡蠣建議趁熱吃", "店家多在傍晚陸續打烊"],
      ticketInfo: "免費",
      hoursInfo: "店家多 10:00–17:00",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "daishoin",
      area: "宮島",
      blurb: "宮島最古老的寺院，沿途轉經輪超療癒。",
      sections: [
        { label: "看點", body: "宮島歷史最悠久的佛教寺院，依山而建。沿著石階兩側轉動成排的摩尼車（轉經輪），據說能累積功德，是安靜的散步路線。" },
      ],
      tips: ["從嚴島神社步行約 10 分鐘", "石階稍多，穿好走的鞋"],
      ticketInfo: "免費",
      hoursInfo: "8:00–17:00",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "senjokaku",
      area: "宮島",
      blurb: "登高俯瞰嚴島神社與整片瀨戶內海。",
      sections: [
        { label: "看點", body: "千疊閣是一座開放通風的大型木造殿堂，赤腳踩在木地板上格外舒服；一旁的朱紅多寶塔則是俯瞰嚴島神社與海景的絕佳取景點。" },
      ],
      tips: ["木地板需脫鞋，穿方便的襪子", "和大聖院可安排在同一個上午"],
      ticketInfo: "千疊閣 ¥100",
      hoursInfo: "8:30–16:30",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "peace",
      area: "廣島市區",
      isMustSee: true,
      blurb: "UNESCO 世界遺產，靜靜訴說和平的祈願。",
      sections: [
        { label: "原爆圓頂館", body: "保留原貌的世界文化遺產，是廣島最具象徵性的建築。沿元安川岸散步，靜靜感受這座城市對和平的祈願。" },
        { label: "和平紀念資料館", body: "館內完整呈現歷史與重建歷程，建議停留 2–3 小時細看。" },
        { label: "紙鶴塔", body: "公園旁的紙鶴塔可登頂眺望整片市區與圓頂館，並親手摺一隻紙鶴投入玻璃幕牆。" },
      ],
      tips: ["搭路面電車到「原爆ドーム前」站最近", "資料館動線較長，預留充足時間", "傍晚的河岸光線很適合拍照"],
      ticketInfo: "資料館 成人 ¥200",
      hoursInfo: "7:30–19:00（6月）",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "castleCard",
      area: "廣島市區",
      blurb: "黑白天守閣與迴遊式日本庭園，二擇一。",
      sections: [
        { label: "看點", body: "黑色木造外觀的廣島城天守閣英姿挺拔；不遠處的縮景園則是優雅的迴遊式庭園，水池、小橋與茶亭錯落。時間有限可二擇一。" },
      ],
      tips: ["想看建築選廣島城，想散步賞景選縮景園", "和平公園行程後可順道前往"],
      ticketInfo: "各約 ¥370",
      hoursInfo: "9:00–18:00",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "hondori",
      area: "廣島市區",
      blurb: "577 公尺的有頂商店街，購物一整天。",
      sections: [
        { label: "看點", body: "東西長達 577 公尺、超過 200 家店鋪的有頂商店街，連著八丁堀商圈，電器、藥妝、生活雜貨應有盡有。" },
        { label: "百貨群", body: "PARCO 廣島、廣島三越、福屋八丁堀本店、SOGO 廣島店都集中在此，逛街一站到位。" },
      ],
      tips: ["路面電車「八丁堀」「立町」「本通」站下車", "多數店家 11:00–20:00 或 21:00", "晚餐就在本通吃廣島燒"],
      ticketInfo: "免費",
      hoursInfo: "多數 11:00–20:00",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "senkoji",
      area: "尾道",
      isMustSee: true,
      blurb: "搭纜車登山頂，俯瞰整片瀨戶內海。",
      sections: [
        {
          label: "介紹",
          body: [
            "搭乘千光寺纜車從山腳緩緩上升，眼前的尾道水道與點點小島逐漸在腳下展開。",
            "頂上展望台是瀨戶內海最經典的眺望點，晴天可見到對岸的向島與因島層疊山脈。",
            "下山沿著「文學小徑」慢慢步行，石板路旁鑲嵌著尾道出身文豪的詩句石碑。",
            "途中接連通往千光寺正殿與貓之細道，一路都有驚喜等著被發現。",
            "搭纜車上山、走山路下山，是感受尾道最完整的旅行方式。",
          ].join("\n\n"),
        },
        { label: "看點", body: "搭千光寺纜車輕鬆登上山頂，頂上展望台可一覽尾道水道與點點島嶼，是瀨戶內海最經典的眺望。" },
        { label: "千光寺", body: "下山途中參拜朱紅的千光寺，沿著山坡的文學小徑慢慢散步回到街區。" },
      ],
      tips: ["上山搭纜車、下山走文學小徑最順", "山頂風大，帶件薄外套", "從廣島車站搭 JR 約 1 小時到尾道"],
      ticketInfo: "纜車來回 約 ¥700",
      hoursInfo: "9:00–17:15",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "catAlley",
      area: "尾道",
      blurb: "藏著貓咪石與招財貓的文青小巷，愛貓人必訪。",
      sections: [
        { label: "看點", body: "千光寺山腰的一條蜿蜒石板小路，沿途散落著彩繪「貓石」與招財貓，常有真正的貓咪慵懶曬太陽。轉角的咖啡館與小店充滿尾道的文青氣息。" },
      ],
      tips: ["放慢腳步找藏在角落的貓石", "巷弄狹窄，禮讓在地住戶", "和千光寺下山路線相接"],
      ticketInfo: "免費",
      hoursInfo: "全日開放",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "tenneiji",
      area: "尾道",
      blurb: "三重塔配上海景，尾道最上鏡的一格。",
      sections: [
        { label: "看點", body: "從高處俯拍三重塔，後方是尾道水道與屋瓦層疊的街景，是尾道最具代表性的明信片畫面。" },
      ],
      tips: ["在貓之細道散步途中順遊", "順光時段拍塔最美"],
      ticketInfo: "免費",
      hoursInfo: "全日開放",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "ramen",
      area: "尾道",
      blurb: "醬油湯底配豬背脂，尾道商店街的午餐。",
      sections: [
        { label: "看點", body: "尾道名物拉麵以清爽的醬油湯底、上頭浮著的豬背脂與扁平麵聞名。逛完尾道商店街，找一家在地老店坐下來慢慢吃。" },
      ],
      tips: ["熱門店中午常排隊，可錯峰前往", "搭配在地小菜更滿足"],
      ticketInfo: "一碗約 ¥700",
      hoursInfo: "午餐時段",
      infoFetchedAt: INFO_FETCHED_AT,
    },
    {
      place: "okunoshima",
      area: "替代行程",
      isOptional: true,
      blurb: "成群野生兔子奔來的療癒小島，6/8 替代方案。",
      sections: [
        { label: "看點", body: "島上住著數百隻野生兔子，一下船就會有兔子蹦蹦跳跳圍過來，是超療癒的體驗。若對尾道興趣不大，6/8 可改來這裡。" },
        { label: "怎麼去", body: "從廣島搭 JR 至忠海站，再轉渡輪約 12 分鐘即可抵達。" },
      ],
      tips: ["可在忠海站附近買兔子飼料帶上島", "不要抱兔子，蹲低讓牠們靠近就好", "與尾道行程二擇一"],
      ticketInfo: "渡輪來回 約 ¥720",
      hoursInfo: "依渡輪船班",
      infoFetchedAt: INFO_FETCHED_AT,
    },
  ],

  tips: [
    {
      title: "嚴島神社・潮汐",
      localTitle: "潮の満ち引き",
      lead: "嚴島神社的海上鳥居在不同潮位有完全不同的風情，出發前務必查詢宮島潮汐表。",
      items: [
        { label: "滿潮", text: "海水漲滿，朱紅大鳥居彷彿浮在海面上，是最經典的明信片畫面。" },
        { label: "乾潮", text: "海水退去，可以走在沙灘上一路靠近鳥居腳下，近距離仰望它的巨大。" },
        { text: "本行程在 6/4 傍晚與 6/5 清晨各安排一次嚴島神社，挑選最佳觀賞時段。" },
      ],
    },
    {
      title: "交通建議",
      localTitle: "こうつう",
      items: [
        { text: "考慮購買「廣島周遊券」或使用 IC 卡搭乘路面電車。" },
        { text: "廣島市內主要靠路面電車（廣電）移動，班次密集。" },
        { text: "往宮島、尾道等市外景點使用 JR 最方便。" },
        { text: "前往宮島、大久野島需在棧橋轉搭渡輪。" },
      ],
    },
    {
      title: "小提醒",
      localTitle: "メモ",
      items: [
        { text: "嚴島神社請先查潮汐表，選擇滿潮或乾潮的最佳觀賞時間。" },
        { text: "已保留 6/7 一整天作為購物日，行李袋預留空間。" },
        { text: "若對尾道興趣不大，6/8 可改為兔子島大久野島。" },
        { text: "宮島、尾道多石階與山路，建議穿好走的鞋。" },
      ],
    },
  ],
};
