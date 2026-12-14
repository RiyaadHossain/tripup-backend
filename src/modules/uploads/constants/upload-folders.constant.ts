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

/** Longest edge, in pixels, an uploaded image of each kind is stored at. */
export const UPLOAD_MAX_DIMENSION: Record<UploadKind, number> = {
  profiles: 512,
  team: 800,
  'travel-insights': 2000,
  content: 1600,
  designs: 2400,
  tasks: 1920,
  expenses: 1920,
};

/**
 * Cloudinary incoming transformation for images: shrink to the kind's
 * longest edge (never enlarge) and re-encode at good automatic quality, so
 * the stored original is already compressed.
 */
export const imageTransformationFor = (kind: UploadKind) => {
  const max = UPLOAD_MAX_DIMENSION[kind];
  return `c_limit,h_${max},w_${max}/q_auto:good`;
};
