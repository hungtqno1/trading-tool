/**
 * Kieu du lieu chung cho boi canh thi truong (tin tuc + lich kinh te + vi mo).
 * Package chi doc va chuan hoa du lieu tu cac nguon, KHONG dat lenh giao dich,
 * KHONG tu sua EventBus (GĐ3 moi noi UI/EventBus) — xem ADR-0007.
 */

/** Muc do tac dong cua mot su kien kinh te len thi truong. */
export type ImpactLevel = "low" | "medium" | "high";

/** Thu tu tac dong, dung de loc `minImpact` (>= muc nay). */
export const IMPACT_RANK: Record<ImpactLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

/** Mot bai tin tuc tai chinh, da chuan hoa ve dang chung cua app. */
export interface NewsItem {
  /** Id cua provider (vi du uuid cua MarketAux); neu thieu thi dung url. */
  id: string;
  title: string;
  source: string;
  url: string;
  /** Epoch ms (UTC). */
  publishedAt: number;
  /** Cac symbol cua app ma bai viet lien quan (vi du ["XAUUSD"]). */
  symbols: string[];
  /**
   * Sentiment theo entity cua symbol duoc hoi (-1..1). Chi co khi provider
   * tra sentiment theo entity (MarketAux); undefined neu khong co.
   */
  sentiment?: number;
  /** Cac entity symbol goc tu provider (vi du ["GOLD", "BTC"]). */
  entities: string[];
  snippet?: string;
}

/** Mot su kien lich kinh te (da cong bo hoac sap dien ra). */
export interface EconomicEvent {
  /** Id on dinh cua provider (vi du calendar_event_id cua FXMacroData). */
  id: string;
  title: string;
  /** Ma quoc gia ISO, vi du "US". */
  country: string;
  /** Tien te lien quan, vi du "USD". */
  currency: string;
  /** Slug chi bao cua provider, vi du "non_farm_payrolls". */
  indicator: string;
  /** Thoi diem cong bo theo lich, epoch ms (UTC). */
  scheduledAt: number;
  /** Gia tri thuc te — chi co sau khi su kien da cong bo. */
  actual?: number;
  /**
   * Gia tri du bao (consensus). O tier free cua FXMacroData KHONG co
   * (can Individual API key) nen thuong la undefined — xem ADR-0007.
   */
  forecast?: number;
  /** Gia tri ky cong bo truoc. */
  previous?: number;
  impact: ImpactLevel;
  /** Cac symbol cua app chiu tac dong, suy ra tu bang quy tac mapping. */
  symbols: string[];
  /** Nha xuat ban goc, vi du "Bureau of Labor Statistics". */
  source?: string;
}

/**
 * Mot diem du lieu vi mo lich su (FRED). Day la du lieu DA cong bo,
 * KHONG phai lich su kien sap toi — chi dung lam boi canh.
 */
export interface MacroContextPoint {
  /** Ma series FRED, vi du "CPIAUCSL". */
  seriesId: string;
  /** Ngay quan sat "YYYY-MM-DD". */
  date: string;
  value: number;
  unit?: string;
}

/** Tham so lay tin theo symbol + khoang thoi gian. */
export interface NewsQuery {
  symbols: string[];
  /** Epoch ms; neu thieu thi lay tin moi nhat. */
  from?: number;
  /** Epoch ms; neu thieu thi toi hien tai. */
  to?: number;
  /** So bai toi da moi request (mac dinh 3 — gioi han goi free MarketAux). */
  limit?: number;
}

/** Tham so lay lich su kien theo symbol + khoang thoi gian + muc tac dong. */
export interface CalendarQuery {
  /** Neu thieu thi lay moi su kien (khong loc theo symbol). */
  symbols?: string[];
  /** Epoch ms; neu thieu thi tu hien tai. */
  from?: number;
  /** Epoch ms; neu thieu thi khong gioi han tren. */
  to?: number;
  /** Chi lay su kien co impact >= muc nay. */
  minImpact?: ImpactLevel;
}

/** Nguon tin tuc cam duoc — GĐ sau them nguon moi chi can implement interface nay. */
export interface INewsSource {
  id: string;
  fetchNews(query: NewsQuery): Promise<NewsItem[]>;
}

/** Nguon lich kinh te cam duoc. */
export interface ICalendarSource {
  id: string;
  fetchEvents(query: CalendarQuery): Promise<EconomicEvent[]>;
}

/** Nguon boi canh vi mo lich su (khong phai lich tuong lai). */
export interface IMacroContextSource {
  id: string;
  fetchSeries(seriesId: string, from?: string, to?: string): Promise<MacroContextPoint[]>;
}

/**
 * Mot quy tac map su kien -> symbol. Mot su kien khop quy tac khi dinh danh
 * khop (indicator slug HOAC tu khoa trong title — khi co ca hai, mot trong
 * hai khop la du) VA currency khop (neu co). Danh sach quy tac mo: nguoi
 * dung / GĐ sau them quy tac moi ma khong sua code cua module (xem mapping.ts).
 */
export interface SymbolEventRule {
  /** Slug chi bao cua provider, vi du ["non_farm_payrolls", "unemployment"]. */
  indicators?: string[];
  /** Tien te, vi du ["USD"]. */
  currencies?: string[];
  /** Tu khoa (khong phan biet hoa/thuong) xuat hien trong title su kien. */
  keywords?: string[];
  /** Cac symbol cua app chiu tac dong khi quy tac khop. */
  symbols: string[];
}
