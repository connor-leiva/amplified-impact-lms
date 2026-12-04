// What may be uploaded to the bucket (phase 08 § 8.2, D-188): each allowed media type, the file
// extensions that name it, and its size cap. Pure. The API's `storage.ts` enforces it on
// `POST /api/files/upload-url`; the Console's Vault and the Week Builder read it to pick a file's type
// from its name and to say what a picker accepts.
//
// THE TYPE COMES FROM THE NAME, NOT FROM `File.type`. Browsers disagree about what to call a file:
// a `.md` is often `''`, a `.csv` on Windows is `application/vnd.ms-excel` and a `.zip` there is
// `application/x-zip-compressed`. The presigned PUT signs one exact `content-type` (storage.ts,
// decision 3), so the client sends the canonical type for the file's extension and the API checks the
// two agree.

/** § 8.2's cap for every type but video: 25 decimal MB (storage.ts says why decimal). */
export const MAX_FILE_BYTES = 25 * 1000 * 1000;

/**
 * D-188: an mp4's cap, video only. D-277: 2 decimal GB (was 500 MB), so a whole live session's recording can be
 * uploaded as its replay. Every other type keeps `MAX_FILE_BYTES`.
 */
export const MAX_VIDEO_BYTES = 2 * 1000 * 1000 * 1000;

export const VIDEO_MP4 = 'video/mp4';

/** Each allowed type, in order: § 8.2's four, then D-188's video, spreadsheet and CSV, then D-191's poster and transcript. */
export const UPLOAD_POLICY = {
  'application/json': { ext: ['json'], max: MAX_FILE_BYTES },
  'application/pdf': { ext: ['pdf'], max: MAX_FILE_BYTES },
  'text/markdown': { ext: ['md', 'markdown'], max: MAX_FILE_BYTES },
  'application/zip': { ext: ['zip'], max: MAX_FILE_BYTES },
  'video/mp4': { ext: ['mp4'], max: MAX_VIDEO_BYTES },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: ['xlsx'], max: MAX_FILE_BYTES },
  'text/csv': { ext: ['csv'], max: MAX_FILE_BYTES },
  'image/jpeg': { ext: ['jpg', 'jpeg'], max: MAX_FILE_BYTES },
  'text/vtt': { ext: ['vtt'], max: MAX_FILE_BYTES },
} as const satisfies Record<string, { ext: readonly string[]; max: number }>;

export type UploadType = keyof typeof UPLOAD_POLICY;

export const UPLOAD_TYPES = Object.keys(UPLOAD_POLICY) as UploadType[];

export const isUploadType = (v: unknown): v is UploadType => typeof v === 'string' && Object.prototype.hasOwnProperty.call(UPLOAD_POLICY, v);

/** A file name's extension, lower case, without the dot; '' when it has none. */
export function extensionOf(name: string): string {
  const at = name.lastIndexOf('.');
  return at > 0 && at < name.length - 1 ? name.slice(at + 1).toLowerCase() : '';
}

/** The allowed type a file name's extension names, or null for one that isn't allowed. */
export function uploadTypeFor(name: string): UploadType | null {
  const ext = extensionOf(name);
  return UPLOAD_TYPES.find((t) => (UPLOAD_POLICY[t].ext as readonly string[]).includes(ext)) ?? null;
}

/** Whether a file name's extension is one that names `type`. */
export const nameMatchesType = (name: string, type: UploadType): boolean => (UPLOAD_POLICY[type].ext as readonly string[]).includes(extensionOf(name));

/** A file picker's `accept`: every allowed extension, or only mp4 for a video. */
export const uploadAccept = (videoOnly = false): string =>
  (videoOnly ? [VIDEO_MP4 as UploadType] : UPLOAD_TYPES).flatMap((t) => UPLOAD_POLICY[t].ext.map((e) => `.${e}`)).join(',');

/**
 * The shape of a key `POST /api/files/upload-url` mints (`storage.ts` › `uploadKey`):
 * `uploads/<YYYY>/<MM>/<token>.<ext>`. An action that saves a key checks it has this shape, so a row or
 * a block can only ever name an object the upload route wrote.
 */
export const UPLOAD_KEY = /^uploads\/\d{4}\/\d{2}\/[A-Za-z0-9][A-Za-z0-9-]{7,63}\.[a-z0-9]{2,8}$/;

export const isUploadKey = (key: unknown): key is string => typeof key === 'string' && UPLOAD_KEY.test(key);

/** D-188: where an uploaded course file is served, same-origin: `/api/files/course/<key>`. */
export const COURSE_FILE_PATH = '/api/files/course/';

/**
 * D-277: the upload key a session's replay link names, when the link is an uploaded mp4 served by the course files route
 * (`/api/files/course/uploads/<YYYY>/<MM>/<token>.mp4`), else null. Attach Replay's Upload video fills the link with
 * this app's own address for the file, so the link may be absolute (any http or https host: the object is in this
 * deployment's private bucket whatever host it was typed with, a custom domain or Railway's) or root-relative. The API
 * reads it to know which session's replay a key is (`GET /api/files/course/<key>`), the learner portal to play it from
 * this origin. Pure.
 */
export function courseUploadKeyOf(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || !url.trim() || url.length > 2048) return null;
  let u: URL;
  try {
    u = new URL(url.trim(), 'https://same-origin.invalid');
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!u.pathname.startsWith(COURSE_FILE_PATH)) return null;
  let key: string;
  try {
    key = u.pathname.slice(COURSE_FILE_PATH.length).split('/').map(decodeURIComponent).join('/');
  } catch {
    return null;
  }
  return isUploadKey(key) && extensionOf(key) === 'mp4' ? key : null;
}

/**
 * A file's size as the Vault's Size column shows it, in the seed's own style ("12 KB", "1.1 MB"):
 * decimal units, as the caps are; at least 1 KB; one decimal place for MB, dropped when it is 0.
 */
export function fileSizeLabel(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  return `${(bytes / 1_000_000).toFixed(1).replace(/\.0$/, '')} MB`;
}

/**
 * D-274: the vault Type a file name defaults to. The extension decides, the same way an upload's
 * media type does. A name with no default (an mp4, a jpg, a vtt) leaves the Type the form already has.
 */
export function vaultTypeForName(name: string): string | null {
  switch (extensionOf(name)) {
    case 'zip':
      return 'Skill file (zip)';
    case 'xlsx':
    case 'xls':
      return 'Spreadsheet';
    case 'csv':
      return 'CSV';
    case 'pdf':
      return 'PDF guide';
    case 'json':
      return 'Workflow JSON';
    case 'md':
    case 'markdown':
      return 'Prompt pack';
    default:
      return null;
  }
}
