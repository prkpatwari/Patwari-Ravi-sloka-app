import type { DriveFolderFile, DriveLibraryManifest } from '../types/sloka';

export const APP_DRIVE_FOLDER_NAME = 'Patwari Ravi Sloka Player';
export const MANIFEST_FILE_NAME = 'sloka-library-manifest.json';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    let detail = `Google Drive request failed (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) detail = json.error.message;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }
  return res;
}

export async function getOrCreateAppFolder(
  accessToken: string
): Promise<{ id: string; name: string; created: boolean }> {
  const escaped = escapeDriveQueryValue(APP_DRIVE_FOLDER_NAME);
  const q = `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id, name)',
    pageSize: '10',
  });

  const searchRes = await driveFetch(`${DRIVE_FILES_API}?${params.toString()}`, accessToken);
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return { id: searchData.files[0].id, name: searchData.files[0].name, created: false };
  }

  const createRes = await driveFetch(DRIVE_FILES_API, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: APP_DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: {
        app: 'patwari-ravi-sloka-player',
        kind: 'root-folder',
      },
    }),
  });
  const folder = (await createRes.json()) as { id: string; name: string };
  return { id: folder.id, name: folder.name, created: true };
}

export async function listAppFolderFiles(
  accessToken: string,
  folderId: string
): Promise<DriveFolderFile[]> {
  const escapedFolder = escapeDriveQueryValue(folderId);
  const q = `'${escapedFolder}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id, name, mimeType, size, modifiedTime, appProperties)',
    orderBy: 'modifiedTime desc',
    pageSize: '200',
  });

  const res = await driveFetch(`${DRIVE_FILES_API}?${params.toString()}`, accessToken);
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
      appProperties?: Record<string, string>;
    }>;
  };

  return (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    size: Number(f.size ?? 0),
    modifiedTime: f.modifiedTime,
    appProperties: f.appProperties,
  }));
}

export async function uploadFileToDriveFolder(
  accessToken: string,
  options: {
    folderId: string;
    blob: Blob;
    fileName: string;
    mimeType: string;
    existingFileId?: string;
    appProperties?: Record<string, string>;
  }
): Promise<DriveFolderFile> {
  const boundary = `prsp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const metadata: Record<string, unknown> = {
    name: options.fileName,
    mimeType: options.mimeType,
  };
  if (!options.existingFileId) {
    metadata.parents = [options.folderId];
  }
  if (options.appProperties) {
    metadata.appProperties = options.appProperties;
  }

  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${options.mimeType}\r\n\r\n`
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--`);
  const body = new Blob([preamble, options.blob, epilogue], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const url = options.existingFileId
    ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(options.existingFileId)}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,appProperties`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,appProperties`;

  const res = await driveFetch(url, accessToken, {
    method: options.existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  const f = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    modifiedTime?: string;
    appProperties?: Record<string, string>;
  };

  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    size: Number(f.size ?? options.blob.size),
    modifiedTime: f.modifiedTime,
    appProperties: f.appProperties,
  };
}

export async function saveLibraryManifestToDrive(
  accessToken: string,
  folderId: string,
  manifest: DriveLibraryManifest,
  existingManifestFileId?: string
): Promise<DriveFolderFile> {
  const blob = new Blob([JSON.stringify(manifest, null, 2)], {
    type: 'application/json',
  });
  return uploadFileToDriveFolder(accessToken, {
    folderId,
    blob,
    fileName: MANIFEST_FILE_NAME,
    mimeType: 'application/json',
    existingFileId: existingManifestFileId,
    appProperties: {
      app: 'patwari-ravi-sloka-player',
      kind: 'manifest',
    },
  });
}

export async function loadLibraryManifestFromDrive(
  accessToken: string,
  manifestFileId: string
): Promise<DriveLibraryManifest | null> {
  const res = await driveFetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(manifestFileId)}?alt=media`,
    accessToken
  );
  const parsed = (await res.json()) as DriveLibraryManifest;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.slokas)) {
    return null;
  }
  return parsed;
}

export async function downloadDriveFileBlob(
  accessToken: string,
  fileId: string
): Promise<Blob> {
  const res = await driveFetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  return res.blob();
}

export async function deleteDriveFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  await driveFetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}
