/**
 * 台灣 22 個直轄市與縣市，座標取各縣市政府所在地（經度東正、緯度北正，十進位度）。
 * 用途：真太陽時的經度修正（每度 4 分鐘），所以縣市層級的精度足夠；鄉鎮層級尚未建。
 *
 * 來源：中文維基百科各「○○市政府／○○縣政府」條目的資訊框座標，2026-11-23 實際讀取（頁面內容 CC BY-SA 4.0；
 * 座標本身是事實資料）。曾先找政府開放資料（data.gov.tw 搜尋「縣市政府」），搜尋結果由前端動態產生、讀不到資料集，
 * 因此改用維基百科；日後找到內政部或政府開放資料的座標時，逐筆替換並更新 source。
 * 已知精度差異：澎湖縣政府的資訊框座標只到秒（23°34′12″N 119°33′59″E），其餘到小數點後 4–7 位。
 * 臺中、臺南、高雄有兩處市政中心，取資訊框標示的主要那一處（臺灣大道、永華、四維）。
 */
export interface TaiwanCity {
  readonly id: string;
  readonly name: string;
  readonly longitude: number;
  readonly latitude: number;
  /** 座標出處（實際讀到數字的網址）與它指的是什麼 */
  readonly source: { readonly url: string; readonly note: string };
}

const wiki = (title: string, note: string): TaiwanCity["source"] => ({ url: `https://zh.wikipedia.org/wiki/${title}`, note });

export const TAIWAN_CITIES = [
  { id: "taipei", name: "臺北市", latitude: 25.037525, longitude: 121.563782, source: wiki("臺北市政府", "臺北市政府，信義區市府路1號") },
  { id: "new-taipei", name: "新北市", latitude: 25.0122349, longitude: 121.465541, source: wiki("新北市政府", "新北市政府，板橋區中山路一段161號") },
  { id: "taoyuan", name: "桃園市", latitude: 24.993416, longitude: 121.301025, source: wiki("桃園市政府", "桃園市政府，桃園區縣府路1號") },
  { id: "taichung", name: "臺中市", latitude: 24.1616791, longitude: 120.6469534, source: wiki("臺中市政府", "臺灣大道市政大樓，西屯區臺灣大道三段99號") },
  { id: "tainan", name: "臺南市", latitude: 22.9917228, longitude: 120.1849971, source: wiki("臺南市政府", "永華市政中心，安平區永華路二段6號") },
  { id: "kaohsiung", name: "高雄市", latitude: 22.6208359, longitude: 120.3120159, source: wiki("高雄市政府", "四維行政中心，苓雅區四維三路2號") },
  { id: "keelung", name: "基隆市", latitude: 25.131645, longitude: 121.744553, source: wiki("基隆市政府", "基隆市政府，中正區義一路1號") },
  { id: "hsinchu-city", name: "新竹市", latitude: 24.8067131, longitude: 120.9688414, source: wiki("新竹市政府", "新竹市政府，北區中正路120號") },
  { id: "chiayi-city", name: "嘉義市", latitude: 23.4810349, longitude: 120.4535984, source: wiki("嘉義市政府", "嘉義市政府，東區中山路199號") },
  { id: "hsinchu-county", name: "新竹縣", latitude: 24.826921, longitude: 121.012895, source: wiki("新竹縣政府", "新竹縣政府，竹北市光明六路10號") },
  { id: "miaoli", name: "苗栗縣", latitude: 24.564855, longitude: 120.820739, source: wiki("苗栗縣政府", "苗栗縣政府，苗栗市縣府路100號") },
  { id: "changhua", name: "彰化縣", latitude: 24.0755509, longitude: 120.544263, source: wiki("彰化縣政府", "彰化縣政府，彰化市中山路二段416號") },
  { id: "nantou", name: "南投縣", latitude: 23.9025996, longitude: 120.6904995, source: wiki("南投縣政府", "南投縣政府，南投市中興路660號") },
  { id: "yunlin", name: "雲林縣", latitude: 23.699157, longitude: 120.526328, source: wiki("雲林縣政府", "雲林縣政府，斗六市雲林路二段515號") },
  { id: "chiayi-county", name: "嘉義縣", latitude: 23.4590299, longitude: 120.2934932, source: wiki("嘉義縣政府", "嘉義縣政府，太保市祥和一路東段1號") },
  { id: "pingtung", name: "屏東縣", latitude: 22.683283, longitude: 120.487943, source: wiki("屏東縣政府", "屏東縣政府，屏東市自由路527號") },
  { id: "yilan", name: "宜蘭縣", latitude: 24.7309182, longitude: 121.7632217, source: wiki("宜蘭縣政府", "宜蘭縣政府，宜蘭市縣政北路1號") },
  { id: "hualien", name: "花蓮縣", latitude: 23.991331, longitude: 121.619816, source: wiki("花蓮縣政府", "花蓮縣政府，花蓮市府前路17號") },
  { id: "taitung", name: "臺東縣", latitude: 22.755471, longitude: 121.150639, source: wiki("臺東縣政府", "臺東縣政府，臺東市中山路276號") },
  { id: "penghu", name: "澎湖縣", latitude: 23.57, longitude: 119.566472, source: wiki("澎湖縣政府", "澎湖縣政府，馬公市治平路32號（資訊框座標只到秒）") },
  { id: "kinmen", name: "金門縣", latitude: 24.436788, longitude: 118.318633, source: wiki("金門縣政府", "金門縣政府，金城鎮民生路60號") },
  { id: "lienchiang", name: "連江縣", latitude: 26.1579046, longitude: 119.9518455, source: wiki("連江縣政府", "連江縣政府，南竿鄉介壽村76號") },
] as const satisfies readonly TaiwanCity[];

export type TaiwanCityId = (typeof TAIWAN_CITIES)[number]["id"];

const CITY_BY_ID: ReadonlyMap<string, TaiwanCity> = new Map(TAIWAN_CITIES.map((c) => [c.id, c]));

/** 依 id 查城市；查不到回 undefined（呼叫端要把它當成「輸入要改」，不可補預設城市）。 */
export function taiwanCityById(id: string): TaiwanCity | undefined {
  return CITY_BY_ID.get(id);
}
