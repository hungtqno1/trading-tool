/**
 * So sanh phien ban semver — GĐ6, nhom B (FR-21).
 *
 * Dung de kiem tra phong thu ket qua tra ve cua plugin updater Tauri:
 * plugin chi nen tra Update khi ban tren server moi hon ban dang chay,
 * nhung adapter o apps/desktop van tu kiem tra lai bang ham nay truoc
 * khi hien "Co ban moi" — manifest bi gia mao hoac loi khong duoc phep
 * kich hoat luong cai dat. Chi ho tro dang `MAJOR.MINOR.PATCH` voi
 * hau to pre-release tuy chon (`-alpha`, `-rc.1`...); build metadata
 * (`+...`) duoc bo qua theo semver.
 */

export interface Semver {
  major: number;
  minor: number;
  patch: number;
  /** Cac nhan pre-release, vd. ["alpha"] hay ["rc", "1"]; rong = ban on dinh. */
  pre: string[];
}

/** Tach "1.2.3-rc.1+build" thanh cac thanh phan; tra null khi sai dinh dang. */
export function parseSemver(version: string): Semver | null {
  const trimmed = version.trim();
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(trimmed);
  if (match === null) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  const pre = match[4] === undefined || match[4] === "" ? [] : match[4].split(".");
  return { major, minor, patch, pre };
}

/**
 * So sanh hai pre-release theo semver §11: ban on dinh > pre-release;
 * so sanh tung nhan, so hon chu, nhan so ngan hon < nhan so dai hon
 * khi tien to giong nhau.
 */
function comparePre(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1; // on dinh > pre-release
  if (b.length === 0) return -1;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const x = a[i] as string;
    const y = b[i] as string;
    if (x === y) continue;
    const xn = /^\d+$/.test(x) ? Number(x) : null;
    const yn = /^\d+$/.test(y) ? Number(y) : null;
    if (xn !== null && yn !== null) return xn < yn ? -1 : 1;
    if (xn !== null) return -1; // so < chu
    if (yn !== null) return 1;
    return x < y ? -1 : 1;
  }
  if (a.length === b.length) return 0;
  return a.length < b.length ? -1 : 1;
}

/** -1 khi a < b, 0 khi bang nhau, 1 khi a > b; null khi mot trong hai sai dinh dang. */
export function compareSemver(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa === null || pb === null) return null;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  const pre = comparePre(pa.pre, pb.pre);
  return pre < 0 ? -1 : pre > 0 ? 1 : 0;
}

/**
 * `latest` co moi hon `current` khong? Tra null khi khong so sanh duoc
 * (mot trong hai sai dinh dang) — nguoi goi phai coi nhu "khong biet",
 * khong duoc coi la co ban moi.
 */
export function isNewerVersion(latest: string, current: string): boolean | null {
  const cmp = compareSemver(latest, current);
  if (cmp === null) return null;
  return cmp === 1;
}
