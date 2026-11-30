/* 曼谷四日行程 — 行程資料
 *
 * 來源：https://claude.ai/artifact/6zE4WkkP32T3MSGtav3czD （需登入，以該頁為準）
 * 本檔由該頁內嵌的資料轉錄，供任務 T6 製作測試資料使用；轉錄可能有誤，有疑義時回頭核對原頁。
 *
 * 欄位：t 時間（鐘點或時段文字）、c 主要交通方式、k 是否為當日重點、n 名稱、th 泰文名稱、
 *       d 說明、b 交通標籤 [路線代號, 文字]、q 地圖搜尋字串
 * 交通代號：suk = BTS Sukhumvit 線、sil = BTS Silom 線、mrt = MRT 藍線、arl = 機場快線 ARL、
 *           walk = 步行／Grab、plain = 無路線顏色的一般標籤
 */

const META = {
  title: "曼谷四日行程",
  theme: "沿著 BTS 走",
  dateRange: "2026.10.11 – 10.15",
  lodging: {
    name: "Eastin Grand Hotel Phayathai",
    localName: "โรงแรมอีสติน แกรนด์ พญาไท",
    station: "BTS／ARL Phaya Thai 站",
  },
  outbound: "10/11（日）16:40 抵達 BKK",
  inbound: "10/15（四）17:50 起飛，14:00 前出發",
  weatherFetched: "10/10",
};

const TIPS = [
  "10/10–10/13 泰國連假，10/13 為蒲美蓬國王紀念日國定假日，商場與市場人潮較多。",
  "10 月中仍是雨季尾聲，午後常有陣雨，戶外行程都排在上午，下午多半在室內。",
  "耶瓦拉不少路邊攤週一休息，所以排在週三。",
  "夜市與老街小店多半只收現金，準備好泰銖。",
  "三頭象神博物館的營業時間與票價，出發前再上官網確認。",
  "BTS 可辦 Rabbit Card，省去每次買單程票。",
];

const DAYS = [
  { id: "d1", date: "10/11", dow: "日", title: "抵達，先吃一碗船麵", note: "第一天只排晚餐。機場快線直達飯店樓下，進市區很快。", stops: [
    { t: "16:40", c: "arl", n: "抵達素萬那普機場 BKK", d: "通關領行李後，到 B1 搭機場快線，坐到終點 Phaya Thai 站，約 30 分鐘。", b: [["arl", "ARL → Phaya Thai"]], q: "Suvarnabhumi Airport Rail Link" },
    { t: "18:00", c: "walk", n: "入住飯店", th: "พญาไท", d: "飯店就在 Phaya Thai 站旁，放好行李再出門。", b: [["plain", "步行"]], q: "Eastin Grand Hotel Phayathai" },
    { t: "晚餐", c: "suk", k: 1, n: "勝利紀念碑船麵巷", th: "อนุสาวรีย์ชัยสมรภูมิ", d: "BTS 往北一站。運河邊的小碗船麵一碗一兩口，一次點好幾碗是在地吃法。", b: [["suk", "N3 Victory Monument"]], q: "Victory Monument boat noodle alley Bangkok" },
  ] },
  { id: "d2", date: "10/12", dow: "一", title: "Siam 購物圈＋喬德夜市", note: "白天都在 Siam 一帶走路就到，晚上轉 MRT 去夜市。", stops: [
    { t: "10:00", c: "sil", k: 1, n: "金湯普森之家", th: "บ้านจิม ทอมป์สัน", d: "泰絲大王的柚木老宅與庭園，有導覽，上午人少。", b: [["sil", "W1 National Stadium"]], q: "Jim Thompson House Bangkok" },
    { t: "12:00", c: "walk", n: "MBK、Siam Paragon", d: "MBK 買 3C 配件和伴手禮，Paragon 地下美食街吃午餐。", b: [["suk", "CEN Siam"]], q: "Siam Paragon" },
    { t: "15:00", c: "suk", n: "Central World、四面佛", th: "ศาลพระพรหมเอราวัณ", d: "沿空橋走到 Chit Lom，逛完商場順路拜四面佛。", b: [["suk", "E1 Chit Lom"]], q: "Erawan Shrine Bangkok" },
    { t: "18:30", c: "mrt", k: 1, n: "喬德夜市 Jodd Fairs Ratchada", d: "已從 Rama 9 搬到 Ratchada。BTS 到 Asok 轉 MRT 到泰國文化中心站，4 號出口步行約 3 分鐘；3 號出口是 Train Night Market，兩邊可一起逛。", b: [["suk", "E4 Asok"], ["mrt", "Thailand Cultural Centre"]], q: "Jodd Fairs Ratchada" },
  ] },
  { id: "d3", date: "10/13", dow: "二", title: "國定假日：市場、咖啡、Sukhumvit", note: "連假最後一天，人潮多，排在地市場和 Sukhumvit 線。", stops: [
    { t: "09:00", c: "mrt", k: 1, n: "Or Tor Kor 市場", th: "ตลาด อ.ต.ก.", d: "曼谷最乾淨的生鮮市場，熱帶水果、熟食、泰式甜點一次吃。BTS 到 Mo Chit 轉 MRT 坐一站。", b: [["suk", "N8 Mo Chit"], ["mrt", "Kamphaeng Phet"]], q: "Or Tor Kor Market" },
    { t: "12:00", c: "suk", n: "Ari 咖啡街區", d: "巷弄裡的獨立咖啡店與早午餐，午餐在這裡解決。", b: [["suk", "N5 Ari"]], q: "Ari Bangkok cafe" },
    { t: "14:30", c: "suk", n: "EmQuartier、班哲希利公園、按摩", d: "商場吹冷氣，公園散步，最後做個泰式按摩。", b: [["suk", "E5 Phrom Phong"]], q: "Benjakitti Forest Park" },
    { t: "晚餐", c: "suk", n: "Thong Lo", d: "餐廳選擇多，泰菜、日料、酒吧都有。", b: [["suk", "E6 Thong Lo"]], q: "Thong Lo Bangkok restaurants" },
  ] },
  { id: "d4", date: "10/14", dow: "三", title: "三頭象神、嵩越路、耶瓦拉", note: "上午往南看三頭象，下午老街散步，晚上中國城吃小吃。", stops: [
    { t: "09:00", c: "suk", n: "出發", d: "Phaya Thai 搭 BTS 到 Siam，轉 Sukhumvit 線往南，約 50 分鐘。", b: [["suk", "N2 → E17"]], q: "Chang Erawan BTS station" },
    { t: "10:00", c: "suk", k: 1, n: "三頭象神博物館", th: "พิพิธภัณฑ์ช้างเอราวัณ", d: "外面看巨大三頭象，館內看彩繪玻璃穹頂，有冷氣，約兩小時。", b: [["suk", "E17 Chang Erawan"]], q: "Erawan Museum" },
    { t: "12:00", c: "mrt", n: "移動到中國城，吃午餐", d: "BTS 回 Asok，轉 MRT 到 Wat Mangkon 站。", b: [["suk", "E4 Asok"], ["mrt", "Wat Mangkon"]], q: "Wat Mangkon MRT" },
    { t: "13:30", c: "walk", k: 1, n: "嵩越路", th: "ถนนทรงวาด", d: "老街屋改成的咖啡店、選物店和藝廊，下雨就躲進咖啡店。不少小店傍晚就關門。", b: [["plain", "步行"]], q: "Song Wat Road Bangkok" },
    { t: "18:00", c: "walk", k: 1, n: "耶瓦拉夜市小吃", th: "เยาวราช", d: "天黑後路邊攤全開，最後搭 MRT 轉 BTS 回飯店。", b: [["plain", "步行"], ["mrt", "MRT 回程"]], q: "Yaowarat Road street food" },
  ] },
  { id: "d5", date: "10/15", dow: "四", title: "返程", note: "上午悠閒，14:00 前搭機場快線。", stops: [
    { t: "上午", c: "walk", n: "飯店周邊補買、按摩", d: "睡飽再出門，在 Phaya Thai、Victory Monument 一帶補買伴手禮。", b: [["plain", "步行"]], q: "Phaya Thai Bangkok" },
    { t: "14:00", c: "arl", k: 1, n: "機場快線往 BKK", d: "約 30 分鐘到機場，從容趕上 17:50 班機。", b: [["arl", "ARL Phaya Thai → BKK"]], q: "Suvarnabhumi Airport" },
  ] },
];

/* Day 3 的整天備案 */
const ALT = { id: "alt", replaces: "d3", date: "10/13", dow: "二", title: "Bang Pho 木頭街", note: "想換口味時用這版取代 Day 3。上午一樣去 Or Tor Kor，之後往北多坐三站到 Bang Pho，傍晚回程順路在 Ari 喝咖啡。當天是國定假日，部分木作工坊可能休息。", stops: [
  { t: "09:00", c: "mrt", n: "Or Tor Kor 市場", th: "ตลาด อ.ต.ก.", d: "和原行程相同，早上吃水果和熟食。", b: [["suk", "N8 Mo Chit"], ["mrt", "Kamphaeng Phet"]], q: "Or Tor Kor Market" },
  { t: "11:00", c: "mrt", n: "MRT 往 Bang Pho", d: "Kamphaeng Phet 站上車往北，經 Bang Sue、Tao Poon，第三站 Bang Pho 下車，走 2B 出口。", b: [["mrt", "Kamphaeng Phet → Bang Pho"]], q: "Bang Pho MRT station" },
  { t: "11:15", c: "walk", k: 1, n: "Bang Pho 木頭街", th: "ถนนสายไม้ บางโพ", d: "出站沿 Pracharat Sai 1 路走約 200 公尺進 24 巷。整條街是木材行和木作工坊，巷口巷尾有木雕拱門，常能看到師傅現場施工。店家大約 9:00–18:00 營業，各店不一。", b: [["plain", "步行 200 m"]], q: "Bang Pho Wood Street Pracha Naruemit" },
  { t: "13:00", c: "walk", n: "巷弄午餐", d: "在社區小店吃泰式家常麵飯，下雨就在店裡多坐一會。", b: [["plain", "步行"]], q: "Bang Pho restaurant" },
  { t: "15:00", c: "suk", n: "回程，Ari 喝咖啡", d: "MRT 回 Chatuchak Park 轉 BTS，回飯店前在 Ari 下車找家咖啡店。", b: [["mrt", "Chatuchak Park"], ["suk", "N5 Ari"]], q: "Ari Bangkok cafe" },
  { t: "晚餐", c: "suk", n: "Victory Monument 或飯店周邊", d: "離飯店一站，吃完早點休息，隔天還要往南看三頭象。", b: [["suk", "N3 Victory Monument"]], q: "Victory Monument Bangkok food" },
] };

/* 每日天氣：[高溫 °C, 低溫 °C, 降雨機率 %, 建議] */
const WX = {
  d1: [28.8, 25.3, 75, "雨機率高，抵達時可能遇到陣雨"],
  d2: [32.9, 25.5, 25, "四天裡最晴的一天，戶外多走沒問題"],
  d3: [33.0, 24.8, 60, "最熱的一天，下午待在商場和按摩店"],
  d4: [29.9, 24.9, 65, "可能下雨，三頭象館內和嵩越路咖啡店都能躲雨"],
  d5: [31.7, 25.3, 60, "午後可能有雨，提早出發去機場"],
};

export { ALT, DAYS, META, TIPS, WX };
