CREATE TABLE "inspiration_post_images" (
  "id" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "imagePath" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "reviewedBy" TEXT,
  CONSTRAINT "inspiration_post_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inspiration_post_images_postId_fkey" FOREIGN KEY ("postId") REFERENCES "inspiration_posts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inspiration_post_images_position_check" CHECK ("position" BETWEEN 1 AND 4),
  CONSTRAINT "inspiration_post_images_review_check" CHECK (("reviewedAt" IS NULL) = ("reviewedBy" IS NULL))
);
CREATE UNIQUE INDEX "inspiration_post_images_imagePath_key" ON "inspiration_post_images"("imagePath");
CREATE UNIQUE INDEX "inspiration_post_images_postId_position_key" ON "inspiration_post_images"("postId", "position");

CREATE TABLE "inspiration_collections" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inspiration_collections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inspiration_collections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "inspiration_collections_id_userId_key" ON "inspiration_collections"("id", "userId");
CREATE UNIQUE INDEX "inspiration_collections_userId_name_key" ON "inspiration_collections"("userId", "name");

CREATE TABLE "inspiration_collection_items" (
  "collectionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inspiration_collection_items_pkey" PRIMARY KEY ("collectionId", "postId"),
  CONSTRAINT "inspiration_collection_items_collection_fkey" FOREIGN KEY ("collectionId", "userId") REFERENCES "inspiration_collections"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "inspiration_collection_items_save_fkey" FOREIGN KEY ("postId", "userId") REFERENCES "inspiration_post_saves"("postId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "inspiration_collection_items_postId_userId_idx" ON "inspiration_collection_items"("postId", "userId");
