import { del, get, put } from "@vercel/blob";
import { getVercelOidcTokenSync } from "@vercel/oidc";
import { nanoid } from "nanoid";
import { isPrivatePhotoPathname, privatePhotoUrl } from "@/lib/private-photo-path";
import { conversationImagePath, isConversationImagePath } from "@/lib/conversations/attachments";

export {
  isPrivatePhotoOwnedBy,
  isPrivatePhotoPathname,
  privatePhotoPath,
  privatePhotoUrl,
} from "@/lib/private-photo-path";

const PRIVATE_PHOTO_ROOT = "homeowner-photos";

export function getPrivateBlobCredentials(): {
  storeId: string;
  oidcToken: string;
} {
  const storeId =
    process.env.VERCEL_ENV === "production"
      ? process.env.BLOB_STORE_ID
      : process.env.PRIVATE_BLOB_STORE_ID;

  if (!storeId?.trim()) {
    throw new Error("PRIVATE_IMAGE_STORAGE_NOT_CONFIGURED");
  }

  let oidcToken: string;
  try {
    oidcToken = getVercelOidcTokenSync().trim();
  } catch (error) {
    throw new Error("PRIVATE_IMAGE_STORAGE_NOT_CONFIGURED", { cause: error });
  }
  if (!oidcToken) {
    throw new Error("PRIVATE_IMAGE_STORAGE_NOT_CONFIGURED");
  }
  return { storeId: storeId.trim(), oidcToken };
}

export async function uploadPrivateImage(
  file: Buffer,
  userId: string,
  contentType: string,
): Promise<string> {
  const extensionByType: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const extension = extensionByType[contentType];
  if (!extension) {
    throw new Error("UNSUPPORTED_IMAGE_TYPE");
  }

  const blob = await put(
    `${PRIVATE_PHOTO_ROOT}/${userId}/${nanoid()}.${extension}`,
    file,
    {
      access: "private",
      ...getPrivateBlobCredentials(),
      contentType,
      cacheControlMaxAge: 60,
    },
  );

  return privatePhotoUrl(blob.pathname);
}

export async function getPrivateImage(pathname: string) {
  if (!isPrivatePhotoPathname(pathname)) {
    throw new Error("INVALID_PRIVATE_PHOTO_PATH");
  }
  return get(pathname, {
    access: "private",
    ...getPrivateBlobCredentials(),
    useCache: false,
  });
}

export async function deletePrivateImage(pathname: string): Promise<void> {
  if (!isPrivatePhotoPathname(pathname)) {
    throw new Error("INVALID_PRIVATE_PHOTO_PATH");
  }
  await del(pathname, {
    ...getPrivateBlobCredentials(),
  });
}

function homeownerDocumentPath(propertyId: string, documentId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(propertyId) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(documentId))
    throw new Error("INVALID_HOMEOWNER_DOCUMENT_PATH");
  return `homeowner-documents/${propertyId}/${documentId}`;
}

export async function uploadHomeownerDocument(file: Buffer, propertyId: string, documentId: string, contentType: string): Promise<void> {
  const pathname = homeownerDocumentPath(propertyId, documentId);
  const blob = await put(pathname, file, {
    access: "private", ...getPrivateBlobCredentials(), contentType, addRandomSuffix: false, cacheControlMaxAge: 60,
  });
  if (blob.pathname !== pathname) throw new Error("UNEXPECTED_HOMEOWNER_DOCUMENT_PATH");
}

export async function getHomeownerDocument(propertyId: string, documentId: string) {
  return get(homeownerDocumentPath(propertyId, documentId), { access: "private", ...getPrivateBlobCredentials(), useCache: false });
}

export async function deleteHomeownerDocument(propertyId: string, documentId: string): Promise<void> {
  await del(homeownerDocumentPath(propertyId, documentId), { ...getPrivateBlobCredentials() });
}

export async function uploadConversationImage(
  file: Buffer,
  conversationId: string,
  contentType: string,
  fingerprint: string,
): Promise<string> {
  const extensions: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const extension = extensions[contentType];
  if (!extension) throw new Error("UNSUPPORTED_IMAGE_TYPE");
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error("INVALID_IMAGE_FINGERPRINT");
  const pathname = conversationImagePath(conversationId, `${nanoid()}_${fingerprint}.${extension}`);
  const blob = await put(pathname, file, {
    access: "private",
    ...getPrivateBlobCredentials(),
    contentType,
    addRandomSuffix: false,
    cacheControlMaxAge: 60,
  });
  if (blob.pathname !== pathname) throw new Error("UNEXPECTED_CONVERSATION_IMAGE_PATH");
  return pathname;
}

export async function getConversationImage(pathname: string, conversationId: string) {
  if (!isConversationImagePath(pathname, conversationId)) throw new Error("INVALID_CONVERSATION_IMAGE_PATH");
  return get(pathname, { access: "private", ...getPrivateBlobCredentials(), useCache: false });
}

function isContractorReceiptPath(pathname: string, contractorId: string, entryId: string): boolean {
  if (!/^[A-Za-z0-9_-]+$/.test(contractorId) || !/^[A-Za-z0-9_-]+$/.test(entryId)) return false;
  const prefix = `contractor-receipts/${contractorId}/${entryId}/`;
  return pathname.startsWith(prefix) && /^[A-Za-z0-9_-]+\.(?:jpg|png|webp)$/.test(pathname.slice(prefix.length));
}

export function createContractorReceiptPath(contractorId: string, entryId: string, contentType: string): string {
  const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp" };
  const extension = extensions[contentType];
  if (!extension) throw new Error("UNSUPPORTED_RECEIPT_IMAGE_TYPE");
  const pathname = `contractor-receipts/${contractorId}/${entryId}/${nanoid()}.${extension}`;
  if (!isContractorReceiptPath(pathname, contractorId, entryId)) throw new Error("INVALID_RECEIPT_PATH");
  return pathname;
}

export async function uploadContractorReceipt(file: Buffer, contractorId: string, entryId: string, contentType: string, pathname: string): Promise<void> {
  if (!isContractorReceiptPath(pathname, contractorId, entryId)) throw new Error("INVALID_RECEIPT_PATH");
  const blob = await put(pathname, file, {
    access: "private", ...getPrivateBlobCredentials(), contentType, addRandomSuffix: false, cacheControlMaxAge: 60,
  });
  if (blob.pathname !== pathname) throw new Error("UNEXPECTED_RECEIPT_PATH");
}

export async function getContractorReceipt(pathname: string, contractorId: string, entryId: string) {
  if (!isContractorReceiptPath(pathname, contractorId, entryId)) throw new Error("INVALID_RECEIPT_PATH");
  return get(pathname, { access: "private", ...getPrivateBlobCredentials(), useCache: false });
}

export async function deleteContractorReceipt(pathname: string, contractorId: string, entryId: string): Promise<void> {
  if (!isContractorReceiptPath(pathname, contractorId, entryId)) throw new Error("INVALID_RECEIPT_PATH");
  await del(pathname, { ...getPrivateBlobCredentials() });
}

export async function uploadImage(
  file: Buffer,
  filename: string,
  contentType: string
): Promise<string> {
  // Check if Vercel Blob token is configured
  const publicToken = process.env.BLOB_READ_WRITE_TOKEN;
  
  if (!publicToken) {
    console.error('[UPLOAD] BLOB_READ_WRITE_TOKEN is not configured. Image upload is disabled.');
    throw new Error('IMAGE_UPLOAD_NOT_CONFIGURED');
  }

  try {
    // Upload to Vercel Blob
    const blob = await put(filename, file, {
      access: 'public',
      contentType: contentType,
      token: publicToken,
    });

    console.log('[UPLOAD] Successfully uploaded to Vercel Blob:', blob.url);
    return blob.url;
  } catch (error) {
    console.error('[UPLOAD] Vercel Blob upload failed:', error);
    throw new Error(`Failed to upload to storage: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

export async function uploadMultipleImages(
  files: Array<{ buffer: Buffer; filename: string; contentType: string }>
): Promise<string[]> {
  const uploadPromises = files.map(file =>
    uploadImage(file.buffer, file.filename, file.contentType)
  );
  
  return Promise.all(uploadPromises);
}
