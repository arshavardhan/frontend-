import { getCurrentUser, requireSupabase } from './supabase';

export const RESUME_BUCKET = 'club-resumes';
export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface UploadResult {
  fileName: string;
  fileSize: number;
  storagePath: string;
}

export function validateResumeFile(file: File): { valid: boolean; error?: string } {
  if (!file) {
    return { valid: false, error: 'No file selected.' };
  }

  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    return { valid: false, error: 'Invalid file format. Please upload your resume in PDF format only.' };
  }

  if (file.size > MAX_RESUME_SIZE_BYTES) {
    const sizeInMb = (file.size / (1024 * 1024)).toFixed(1);
    return { valid: false, error: `File size (${sizeInMb}MB) exceeds the maximum limit of 5MB.` };
  }

  return { valid: true };
}

/**
 * Uploads a resume to the private `club-resumes` bucket under the signed-in
 * applicant's own folder: applicants/{auth user id}/{timestamp}_{name}.pdf.
 * Throws (never silently falls back) when the upload does not persist.
 */
export async function uploadResume(
  file: File,
  _legacyApplicationId: string,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  const validation = validateResumeFile(file);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  const client = requireSupabase();
  const user = await getCurrentUser();
  if (!user) {
    throw new Error('Sign in before uploading your resume.');
  }

  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  const storagePath = `applicants/${user.id}/${Date.now()}_${cleanName}`;
  onProgress?.(30);

  const { error } = await client.storage.from(RESUME_BUCKET).upload(storagePath, file, {
    contentType: 'application/pdf',
    upsert: false,
  });
  if (error) {
    throw new Error(`Resume upload failed: ${error.message}`);
  }
  onProgress?.(100);
  return { fileName: file.name, fileSize: file.size, storagePath };
}

/**
 * Creates a short-lived signed URL for an authorized reviewer. Storage RLS
 * decides whether the caller may sign this path.
 */
export async function getSecureResumeViewUrl(
  storagePath?: string,
  _legacyBase64?: string,
  expiresInSeconds = 300,
): Promise<string | null> {
  if (!storagePath) return null;
  const client = requireSupabase();
  const { data, error } = await client.storage.from(RESUME_BUCKET).createSignedUrl(storagePath, expiresInSeconds);
  if (error) {
    throw new Error(`Could not open resume: ${error.message}`);
  }
  return data?.signedUrl ?? null;
}
