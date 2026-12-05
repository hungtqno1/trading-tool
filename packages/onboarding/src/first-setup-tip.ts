/**
 * V11-6 muc 1, Buoc 5: tooltip nhac lai lan dau thay thiet lap MUA/BAN
 * trong ngay + nhac nhe "Da doc ly do phan doi chua?" khi bam thiet lap
 * lan dau trong ngay. Moi thu chi hien 1 lan / ngay (theo ngay Viet Nam,
 * Asia/Ho_Chi_Minh). Ham thuan — app luu ngay da hien vao localStorage.
 */

const VIETNAM_TZ = "Asia/Ho_Chi_Minh";

/**
 * Ngay Viet Nam dang YYYY-MM-DD cho 1 moc thoi gian (ms epoch).
 * Dung Intl.DateTimeFormat (co san trong Node + trinh duyet, khong can
 * thu vien ngay thang).
 */
export function dayKeyInVietnam(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Co hien tooltip/nhac nhe hom nay khong (chua hien lan nao trong ngay). */
export function shouldShowDailyTip(lastShownDay: string | null, todayDay: string): boolean {
  return lastShownDay !== todayDay;
}

/**
 * Thoi diem reset gioi han lo ngay tiep theo (ky VN 00:00, ms epoch).
 * Gioi han lo ngay tinh theo ngay Viet Nam — reset luc 00:00 +07
 * (= 17:00 UTC ngay hom truoc).
 */
export function nextVietnamMidnightMs(nowMs: number): number {
  const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const vnNow = nowMs + VN_OFFSET_MS;
  const vnDayStart = Math.floor(vnNow / DAY_MS) * DAY_MS;
  return vnDayStart + DAY_MS - VN_OFFSET_MS;
}
