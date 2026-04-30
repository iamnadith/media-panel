import { auth } from '@/auth/server';
import { revalidateAdminPaths, revalidateMediaKey } from '@/media/cache';
import {
  ACCEPTED_MEDIA_FILE_TYPES,
  MAX_MEDIA_UPLOAD_SIZE_IN_BYTES,
} from '@/media';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import { isUploadPathnameValid } from '@/media/storage';

export async function POST(request: Request): Promise<NextResponse> {
  const body: HandleUploadBody = await request.json();

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const session = await auth();
        if (session?.user) {
          if (isUploadPathnameValid(pathname)) {
            return {
              maximumSizeInBytes: MAX_MEDIA_UPLOAD_SIZE_IN_BYTES,
              allowedContentTypes: ACCEPTED_MEDIA_FILE_TYPES,
              addRandomSuffix: false,
            };
          } else {
            throw new Error('Invalid upload');
          }
        } else {
          throw new Error('Unauthenticated upload');
        }
      },
      // This argument is required, but doesn't seem to fire
      onUploadCompleted: async () => {
        revalidateMediaKey();
        revalidateAdminPaths();
      },
    });
    revalidateMediaKey();
    revalidateAdminPaths();
    return NextResponse.json(jsonResponse);
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 400 },
    );
  }
}
