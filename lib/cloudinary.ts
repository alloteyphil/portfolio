import { v2 as cloudinary } from "cloudinary";
import { cache } from "react";
import { env } from "./env";

let configured = false;

function ensureCloudinaryConfigured(): void {
  if (configured) return;
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true
  });
  configured = true;
}

function assertValidCloudinaryCloudName(cloudName: string | undefined): void {
  if (!cloudName) return;
  if (cloudName.toLowerCase() === "portfolio") {
    throw new Error(
      "CLOUDINARY_CLOUD_NAME is set to \"portfolio\", but that is the folder prefix inside public IDs (portfolio/…), not your Cloudinary account cloud name. Copy the Cloud name from your Cloudinary dashboard (Settings) into CLOUDINARY_CLOUD_NAME."
    );
  }
}

function formatCloudinaryUploadError(error: unknown): Error {
  const base = error instanceof Error ? error : new Error(String(error));
  if (base.message.toLowerCase().includes("cloud_name")) {
    return new Error(
      `${base.message} — Check CLOUDINARY_CLOUD_NAME: it must be your account cloud name from the Cloudinary dashboard, not the "portfolio" folder used in image public IDs.`
    );
  }
  return base;
}

/**
 * Current version of each uploaded screenshot, keyed by public ID. Putting it in the delivery URL makes
 * a refreshed screenshot bypass CDN and image-optimizer caches. Empty when Cloudinary is unavailable,
 * in which case URLs are simply unversioned.
 */
export const getScreenshotVersions = cache(async (): Promise<ReadonlyMap<string, number>> => {
  const versions = new Map<string, number>();
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) return versions;

  try {
    ensureCloudinaryConfigured();
    const { resources } = (await cloudinary.api.resources({
      type: "upload",
      prefix: "portfolio/",
      max_results: 500,
      timeout: 10_000
    })) as { resources: Array<{ public_id: string; version: number }> };
    for (const resource of resources) versions.set(resource.public_id, resource.version);
  } catch (error) {
    console.error("Unable to read screenshot versions from Cloudinary:", error);
  }
  return versions;
});

export async function uploadScreenshotToCloudinary(
  imageBuffer: Buffer,
  publicId: string
): Promise<string> {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new Error("Cloudinary credentials are missing.");
  }
  assertValidCloudinaryCloudName(env.CLOUDINARY_CLOUD_NAME);
  ensureCloudinaryConfigured();

  const uploaded = await new Promise<{ secure_url: string }>((resolve, reject) => {
    const upload = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        overwrite: true,
        invalidate: true,
        resource_type: "image",
        format: "png"
      },
      (error, result) => {
        if (error || !result) {
          reject(formatCloudinaryUploadError(error ?? new Error("Cloudinary upload failed")));
          return;
        }
        resolve({ secure_url: result.secure_url });
      }
    );
    upload.end(imageBuffer);
  });
  return uploaded.secure_url;
}
