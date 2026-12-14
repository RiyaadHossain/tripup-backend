/**
 * Cloudinary folders the admin may upload into. The client names a kind;
 * the server maps it to a folder and signs that folder, so a browser can
 * never pick an arbitrary path in the account.
 */
export const UPLOAD_ROOT_FOLDER = 'tripup';

export const UPLOAD_FOLDERS = {
  profiles: 'profiles',
  team: 'team-members',
  'travel-insights': 'travel-insights',
  content: 'content',
  designs: 'designs',
  tasks: 'tasks',
  expenses: 'expenses',
} as const;

export type UploadKind = keyof typeof UPLOAD_FOLDERS;

export const UPLOAD_KINDS = Object.keys(UPLOAD_FOLDERS) as UploadKind[];

export const uploadFolderFor = (kind: UploadKind) =>
  `${UPLOAD_ROOT_FOLDER}/${UPLOAD_FOLDERS[kind]}`;
