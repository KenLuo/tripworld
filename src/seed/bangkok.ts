import type { WeatherSnapshot } from "@/db/json-types";

import { clock, slot, type TripSeed } from "./types";

// 曼谷四日行程（2026-10-11 至 10-15），轉錄自 docs/reference/bangkok-trip-data.js。
// 對應方式與無法表達的內容見 docs/seed-data.md。
//
// - 每個停靠點是一個項目；標題（n）、說明（d）照抄，重點（k）對應 isKey。
// - 交通標籤（b）對應項目的 arrival：有路線的標籤指向交通路線，「plain」標籤為步行。
// - 地圖搜尋字串（q）保留在地點的 query，不寫入資料庫，留給 T7 驗證地點。
// - 天氣於 10/10 取得；原檔沒有記錄時刻與資料來源。

// 10/10 00:00（曼谷時間）。原檔只有日期。
const WEATHER_FETCHED_AT = "2026-10-09T17:00:00Z";
const WEATHER_PROVIDER = "舊行程轉錄（原始來源未記錄）";

const weather = (highC: number, lowC: number, rainProbability: number, advice: string): WeatherSnapshot => ({
  highC,
  lowC,
  rainProbability,
  advice,
  provider: WEATHER_PROVIDER,
  fetchedAt: WEATHER_FETCHED_AT,
});

export const bangkok: TripSeed = {
  key: "bangkok",
  trip: {
    title: "曼谷四日行程",
    theme: "沿著 BTS 走",
    startDate: "2026-10-11",
    timezone: "Asia/Bangkok",
    status: "completed",
  },

  lines: {
    suk: { name: "BTS Sukhumvit 線", mode: "metro" },
    sil: { name: "BTS Silom 線", mode: "metro" },
    mrt: { name: "MRT 藍線", mode: "metro" },
    arl: { name: "機場快線 ARL", mode: "train" },
  },

  places: {
    bangkok: { kind: "city", name: "曼谷", localName: "กรุงเทพมหานคร", countryCode: "TH" },
    bkk: { kind: "airport", name: "素萬那普機場", countryCode: "TH", query: "Suvarnabhumi Airport" },
    hotel: {
      kind: "hotel",
      name: "Eastin Grand Hotel Phayathai",
      localName: "โรงแรมอีสติน แกรนด์ พญาไท",
      addressNote: "BTS／ARL Phaya Thai 站",
      countryCode: "TH",
      query: "Eastin Grand Hotel Phayathai",
    },
    boatNoodle: {
      kind: "restaurant",
      name: "勝利紀念碑船麵巷",
      localName: "อนุสาวรีย์ชัยสมรภูมิ",
      countryCode: "TH",
      query: "Victory Monument boat noodle alley Bangkok",
    },
    victoryMonument: { kind: "area", name: "勝利紀念碑", countryCode: "TH", query: "Victory Monument Bangkok food" },
    jimThompson: {
      kind: "sight",
      name: "金湯普森之家",
      localName: "บ้านจิม ทอมป์สัน",
      countryCode: "TH",
      query: "Jim Thompson House Bangkok",
    },
    siamParagon: { kind: "shop", name: "Siam Paragon", countryCode: "TH", query: "Siam Paragon" },
    erawanShrine: {
      kind: "sight",
      name: "四面佛",
      localName: "ศาลพระพรหมเอราวัณ",
      countryCode: "TH",
      query: "Erawan Shrine Bangkok",
    },
    joddFairs: { kind: "market", name: "喬德夜市 Jodd Fairs Ratchada", countryCode: "TH", query: "Jodd Fairs Ratchada" },
    orTorKor: {
      kind: "market",
      name: "Or Tor Kor 市場",
      localName: "ตลาด อ.ต.ก.",
      countryCode: "TH",
      query: "Or Tor Kor Market",
    },
    ari: { kind: "area", name: "Ari 咖啡街區", countryCode: "TH", query: "Ari Bangkok cafe" },
    benjakitti: { kind: "sight", name: "班哲希利公園", countryCode: "TH", query: "Benjakitti Forest Park" },
    thongLo: { kind: "area", name: "Thong Lo", countryCode: "TH", query: "Thong Lo Bangkok restaurants" },
    changErawanStation: {
      kind: "station",
      name: "BTS Chang Erawan 站",
      countryCode: "TH",
      query: "Chang Erawan BTS station",
    },
    erawanMuseum: {
      kind: "sight",
      name: "三頭象神博物館",
      localName: "พิพิธภัณฑ์ช้างเอราวัณ",
      countryCode: "TH",
      query: "Erawan Museum",
    },
    watMangkonStation: { kind: "station", name: "MRT Wat Mangkon 站", countryCode: "TH", query: "Wat Mangkon MRT" },
    songWat: {
      kind: "area",
      name: "嵩越路",
      localName: "ถนนทรงวาด",
      countryCode: "TH",
      query: "Song Wat Road Bangkok",
    },
    yaowarat: {
      kind: "area",
      name: "耶瓦拉",
      localName: "เยาวราช",
      countryCode: "TH",
      query: "Yaowarat Road street food",
    },
    phayaThai: { kind: "area", name: "Phaya Thai", countryCode: "TH", query: "Phaya Thai Bangkok" },
    bangPhoStation: { kind: "station", name: "MRT Bang Pho 站", countryCode: "TH", query: "Bang Pho MRT station" },
    woodStreet: {
      kind: "area",
      name: "Bang Pho 木頭街",
      localName: "ถนนสายไม้ บางโพ",
      countryCode: "TH",
      query: "Bang Pho Wood Street Pracha Naruemit",
    },
  },

  bookings: {
    outbound: {
      kind: "flight",
      status: "booked",
      arriveAirport: "bkk",
      arriveAt: "2026-10-11T16:40:00+07:00",
      note: "原檔未記錄航空公司與航班編號",
    },
    inbound: {
      kind: "flight",
      status: "booked",
      departAirport: "bkk",
      departAt: "2026-10-15T17:50:00+07:00",
      note: "原檔未記錄航空公司與航班編號",
    },
    hotel: { kind: "lodging", status: "booked", segment: 0, place: "hotel" },
  },

  segments: [
    {
      city: "bangkok",
      nights: 4,
      arrival: {
        legs: [
          { mode: "flight", to: "素萬那普機場" },
          { mode: "train", line: "arl", to: "Phaya Thai" },
        ],
      },
      days: [
        // 10/11（日）Day 1
        {
          weather: weather(28.8, 25.3, 75, "雨機率高，抵達時可能遇到陣雨"),
          primary: {
            title: "抵達，先吃一碗船麵",
            summary: "第一天只排晚餐。機場快線直達飯店樓下，進市區很快。",
            items: [
              {
                kind: "flight",
                time: clock("16:40"),
                title: "抵達素萬那普機場 BKK",
                description: "通關領行李後，到 B1 搭機場快線，坐到終點 Phaya Thai 站，約 30 分鐘。",
                place: "bkk",
                booking: "outbound",
                arrival: { legs: [{ mode: "train", line: "arl", to: "Phaya Thai" }] },
              },
              {
                kind: "lodging",
                time: clock("18:00"),
                title: "入住飯店",
                description: "飯店就在 Phaya Thai 站旁，放好行李再出門。",
                place: "hotel",
                booking: "hotel",
                lodgingAction: "check_in",
                arrival: { legs: [{ mode: "walk" }] },
              },
              {
                kind: "meal",
                time: slot("dinner"),
                isKey: true,
                title: "勝利紀念碑船麵巷",
                description: "BTS 往北一站。運河邊的小碗船麵一碗一兩口，一次點好幾碗是在地吃法。",
                place: "boatNoodle",
                arrival: { legs: [{ mode: "metro", line: "suk", to: "N3 Victory Monument" }] },
              },
            ],
          },
        },
        // 10/12（一）Day 2
        {
          weather: weather(32.9, 25.5, 25, "四天裡最晴的一天，戶外多走沒問題"),
          primary: {
            title: "Siam 購物圈＋喬德夜市",
            summary: "白天都在 Siam 一帶走路就到，晚上轉 MRT 去夜市。",
            items: [
              {
                kind: "sight",
                time: clock("10:00"),
                isKey: true,
                title: "金湯普森之家",
                description: "泰絲大王的柚木老宅與庭園，有導覽，上午人少。",
                place: "jimThompson",
                arrival: { legs: [{ mode: "metro", line: "sil", to: "W1 National Stadium" }] },
              },
              {
                kind: "shopping",
                time: clock("12:00"),
                title: "MBK、Siam Paragon",
                description: "MBK 買 3C 配件和伴手禮，Paragon 地下美食街吃午餐。",
                place: "siamParagon",
                // 原檔主要交通是步行，標籤是 Siam 站。
                arrival: { legs: [{ mode: "walk", line: "suk", to: "CEN Siam" }] },
              },
              {
                kind: "shopping",
                time: clock("15:00"),
                title: "Central World、四面佛",
                description: "沿空橋走到 Chit Lom，逛完商場順路拜四面佛。",
                place: "erawanShrine",
                arrival: { legs: [{ mode: "metro", line: "suk", to: "E1 Chit Lom" }] },
              },
              {
                kind: "meal",
                time: clock("18:30"),
                isKey: true,
                title: "喬德夜市 Jodd Fairs Ratchada",
                description:
                  "已從 Rama 9 搬到 Ratchada。BTS 到 Asok 轉 MRT 到泰國文化中心站，4 號出口步行約 3 分鐘；3 號出口是 Train Night Market，兩邊可一起逛。",
                place: "joddFairs",
                arrival: {
                  legs: [
                    { mode: "metro", line: "suk", to: "E4 Asok" },
                    { mode: "metro", line: "mrt", to: "Thailand Cultural Centre" },
                  ],
                },
              },
            ],
          },
        },
        // 10/13（二）Day 3，另有整天替換的備案
        {
          weather: weather(33.0, 24.8, 60, "最熱的一天，下午待在商場和按摩店"),
          primary: {
            title: "國定假日：市場、咖啡、Sukhumvit",
            summary: "連假最後一天，人潮多，排在地市場和 Sukhumvit 線。",
            items: [
              {
                kind: "meal",
                time: clock("09:00"),
                isKey: true,
                title: "Or Tor Kor 市場",
                description: "曼谷最乾淨的生鮮市場，熱帶水果、熟食、泰式甜點一次吃。BTS 到 Mo Chit 轉 MRT 坐一站。",
                place: "orTorKor",
                arrival: {
                  legs: [
                    { mode: "metro", line: "suk", to: "N8 Mo Chit" },
                    { mode: "metro", line: "mrt", to: "Kamphaeng Phet" },
                  ],
                },
              },
              {
                kind: "meal",
                time: clock("12:00"),
                title: "Ari 咖啡街區",
                description: "巷弄裡的獨立咖啡店與早午餐，午餐在這裡解決。",
                place: "ari",
                arrival: { legs: [{ mode: "metro", line: "suk", to: "N5 Ari" }] },
              },
              {
                kind: "activity",
                time: clock("14:30"),
                title: "EmQuartier、班哲希利公園、按摩",
                description: "商場吹冷氣，公園散步，最後做個泰式按摩。",
                place: "benjakitti",
                arrival: { legs: [{ mode: "metro", line: "suk", to: "E5 Phrom Phong" }] },
              },
              {
                kind: "meal",
                time: slot("dinner"),
                title: "Thong Lo",
                description: "餐廳選擇多，泰菜、日料、酒吧都有。",
                place: "thongLo",
                arrival: { legs: [{ mode: "metro", line: "suk", to: "E6 Thong Lo" }] },
              },
            ],
          },
          alternatives: [
            {
              label: "備案：Bang Pho 木頭街",
              title: "Bang Pho 木頭街",
              condition: "想換口味時",
              summary:
                "想換口味時用這版取代 Day 3。上午一樣去 Or Tor Kor，之後往北多坐三站到 Bang Pho，傍晚回程順路在 Ari 喝咖啡。當天是國定假日，部分木作工坊可能休息。",
              items: [
                {
                  kind: "meal",
                  time: clock("09:00"),
                  title: "Or Tor Kor 市場",
                  description: "和原行程相同，早上吃水果和熟食。",
                  place: "orTorKor",
                  arrival: {
                    legs: [
                      { mode: "metro", line: "suk", to: "N8 Mo Chit" },
                      { mode: "metro", line: "mrt", to: "Kamphaeng Phet" },
                    ],
                  },
                },
                {
                  kind: "transit",
                  time: clock("11:00"),
                  title: "MRT 往 Bang Pho",
                  description: "Kamphaeng Phet 站上車往北，經 Bang Sue、Tao Poon，第三站 Bang Pho 下車，走 2B 出口。",
                  place: "bangPhoStation",
                  arrival: { legs: [{ mode: "metro", line: "mrt", from: "Kamphaeng Phet", to: "Bang Pho" }] },
                },
                {
                  kind: "sight",
                  time: clock("11:15"),
                  isKey: true,
                  title: "Bang Pho 木頭街",
                  description:
                    "出站沿 Pracharat Sai 1 路走約 200 公尺進 24 巷。整條街是木材行和木作工坊，巷口巷尾有木雕拱門，常能看到師傅現場施工。店家大約 9:00–18:00 營業，各店不一。",
                  place: "woodStreet",
                  arrival: { legs: [{ mode: "walk" }], note: "步行 200 m" },
                },
                {
                  kind: "meal",
                  time: clock("13:00"),
                  title: "巷弄午餐",
                  description: "在社區小店吃泰式家常麵飯，下雨就在店裡多坐一會。",
                  arrival: { legs: [{ mode: "walk" }] },
                },
                {
                  kind: "meal",
                  time: clock("15:00"),
                  title: "回程，Ari 喝咖啡",
                  description: "MRT 回 Chatuchak Park 轉 BTS，回飯店前在 Ari 下車找家咖啡店。",
                  place: "ari",
                  arrival: {
                    legs: [
                      { mode: "metro", line: "mrt", to: "Chatuchak Park" },
                      { mode: "metro", line: "suk", to: "N5 Ari" },
                    ],
                  },
                },
                {
                  kind: "meal",
                  time: slot("dinner"),
                  title: "Victory Monument 或飯店周邊",
                  description: "離飯店一站，吃完早點休息，隔天還要往南看三頭象。",
                  place: "victoryMonument",
                  arrival: { legs: [{ mode: "metro", line: "suk", to: "N3 Victory Monument" }] },
                },
              ],
            },
          ],
        },
        // 10/14（三）Day 4
        {
          weather: weather(29.9, 24.9, 65, "可能下雨，三頭象館內和嵩越路咖啡店都能躲雨"),
          primary: {
            title: "三頭象神、嵩越路、耶瓦拉",
            summary: "上午往南看三頭象，下午老街散步，晚上中國城吃小吃。",
            items: [
              {
                kind: "transit",
                time: clock("09:00"),
                title: "出發",
                description: "Phaya Thai 搭 BTS 到 Siam，轉 Sukhumvit 線往南，約 50 分鐘。",
                place: "changErawanStation",
                arrival: { legs: [{ mode: "metro", line: "suk", from: "N2", to: "E17" }] },
              },
              {
                kind: "sight",
                time: clock("10:00"),
                isKey: true,
                title: "三頭象神博物館",
                description: "外面看巨大三頭象，館內看彩繪玻璃穹頂，有冷氣，約兩小時。",
                place: "erawanMuseum",
                arrival: { legs: [{ mode: "metro", line: "suk", to: "E17 Chang Erawan" }] },
              },
              {
                kind: "transit",
                time: clock("12:00"),
                title: "移動到中國城，吃午餐",
                description: "BTS 回 Asok，轉 MRT 到 Wat Mangkon 站。",
                place: "watMangkonStation",
                arrival: {
                  legs: [
                    { mode: "metro", line: "suk", to: "E4 Asok" },
                    { mode: "metro", line: "mrt", to: "Wat Mangkon" },
                  ],
                },
              },
              {
                kind: "sight",
                time: clock("13:30"),
                isKey: true,
                title: "嵩越路",
                description: "老街屋改成的咖啡店、選物店和藝廊，下雨就躲進咖啡店。不少小店傍晚就關門。",
                place: "songWat",
                arrival: { legs: [{ mode: "walk" }] },
              },
              {
                kind: "meal",
                time: clock("18:00"),
                isKey: true,
                title: "耶瓦拉夜市小吃",
                description: "天黑後路邊攤全開，最後搭 MRT 轉 BTS 回飯店。",
                place: "yaowarat",
                // 原檔第二個標籤「MRT 回程」是離開的方式，以備註保留。
                arrival: { legs: [{ mode: "walk" }], note: "MRT 回程" },
              },
            ],
          },
        },
        // 10/15（四）Day 5：離開當天
        {
          weather: weather(31.7, 25.3, 60, "午後可能有雨，提早出發去機場"),
          primary: {
            title: "返程",
            summary: "上午悠閒，14:00 前搭機場快線。",
            items: [
              {
                kind: "shopping",
                time: slot("morning"),
                title: "飯店周邊補買、按摩",
                description: "睡飽再出門，在 Phaya Thai、Victory Monument 一帶補買伴手禮。",
                place: "phayaThai",
                arrival: { legs: [{ mode: "walk" }] },
              },
              {
                kind: "transit",
                time: clock("14:00"),
                isKey: true,
                title: "機場快線往 BKK",
                description: "約 30 分鐘到機場，從容趕上 17:50 班機。",
                place: "bkk",
                arrival: { legs: [{ mode: "train", line: "arl", from: "Phaya Thai", to: "BKK" }] },
              },
            ],
          },
        },
      ],
    },
  ],

  tips: [
    {
      title: "出發前提醒",
      items: [
        { text: "10/10–10/13 泰國連假，10/13 為蒲美蓬國王紀念日國定假日，商場與市場人潮較多。" },
        { text: "10 月中仍是雨季尾聲，午後常有陣雨，戶外行程都排在上午，下午多半在室內。" },
        { text: "耶瓦拉不少路邊攤週一休息，所以排在週三。" },
        { text: "夜市與老街小店多半只收現金，準備好泰銖。" },
        { text: "三頭象神博物館的營業時間與票價，出發前再上官網確認。" },
        { text: "BTS 可辦 Rabbit Card，省去每次買單程票。" },
      ],
    },
  ],
};
