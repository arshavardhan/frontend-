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
 * Opens a résumé for the applicant or an authorised reviewer. The server first
 * checks the caller against the application and records the access in the
 * sensitive-access log (authorize_resume_access), then Storage RLS lets the
 * caller sign the path for a few minutes. Call this only when the person
 * actually chooses to view the file.
 */
export async function getSecureResumeViewUrl(applicationId: string, expiresInSeconds = 120): Promise<string> {
  const client = requireSupabase();
  const { data: grant, error: grantError } = await client.rpc('authorize_resume_access', { p_application_id: applicationId });
  if (grantError) throw new Error(grantError.message || 'You are not allowed to open this résumé.');
  const path = (grant as { path: string }).path;
  const { data, error } = await client.storage.from(RESUME_BUCKET).createSignedUrl(path, expiresInSeconds);
  if (error || !data?.signedUrl) {
    throw new Error(`Could not open resume: ${error?.message ?? 'no URL returned'}`);
  }
  return data.signedUrl;
}
